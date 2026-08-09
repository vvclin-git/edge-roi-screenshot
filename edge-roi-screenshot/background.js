importScripts("shared.js");

(() => {
  "use strict";

  let captureInProgress = false;
  let badgeTimer = null;
  let offscreenDocumentPromise = null;

  async function suppressDownloadUi() {
    if (typeof chrome.downloads.setUiOptions !== "function") {
      return;
    }
    try {
      await chrome.downloads.setUiOptions({ enabled: false });
    } catch (error) {
      console.warn("Could not hide the Edge download UI:", error);
    }
  }

  void suppressDownloadUi();

  async function ensureOffscreenDocument() {
    if (!chrome.offscreen?.createDocument) {
      throw new Error("This Edge version does not support the screenshot download helper.");
    }

    const documentUrl = chrome.runtime.getURL("offscreen.html");
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"],
        documentUrls: [documentUrl]
      });
      if (contexts.length > 0) {
        return;
      }
    }

    if (!offscreenDocumentPromise) {
      offscreenDocumentPromise = chrome.offscreen.createDocument({
        url: "offscreen.html",
        reasons: ["BLOBS"],
        justification: "Create an extension-origin Blob URL for direct screenshot downloads."
      }).finally(() => {
        offscreenDocumentPromise = null;
      });
    }
    await offscreenDocumentPromise;
  }

  async function getActiveTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0];
  }

  async function sendToTab(tab, message) {
    if (!tab || typeof tab.id !== "number") {
      throw new Error("No active tab found.");
    }
    return chrome.tabs.sendMessage(tab.id, message);
  }

  async function setFailureBadge(tabId) {
    if (typeof tabId !== "number") {
      await Promise.resolve(chrome.action.setBadgeText({ text: "!" }));
    } else {
      await Promise.resolve(chrome.action.setBadgeText({ tabId, text: "!" }));
      await Promise.resolve(chrome.action.setBadgeBackgroundColor({ tabId, color: "#b42318" }));
    }

    if (badgeTimer !== null) {
      clearTimeout(badgeTimer);
    }
    badgeTimer = setTimeout(() => {
      const details = typeof tabId === "number" ? { tabId, text: "" } : { text: "" };
      Promise.resolve(chrome.action.setBadgeText(details)).catch((error) => console.debug("Badge cleanup failed:", error));
      badgeTimer = null;
    }, 2200);
  }

  async function showFailure(tab, message) {
    const text = message || "Screenshot failed.";
    try {
      await sendToTab(tab, { type: "showToast", text });
    } catch (error) {
      console.error("Could not show screenshot error in tab:", error);
      try {
        await setFailureBadge(tab?.id);
      } catch (badgeError) {
        console.error("Could not show screenshot error badge:", badgeError);
      }
    }
  }

  async function captureSelectedRegion() {
    if (captureInProgress) {
      const tab = await getActiveTab().catch(() => undefined);
      await showFailure(tab, "Screenshot already in progress.");
      return { ok: false, error: "Screenshot already in progress." };
    }

    captureInProgress = true;
    let tab;
    try {
      tab = await getActiveTab();
      if (!tab || typeof tab.id !== "number" || typeof tab.windowId !== "number") {
        throw new Error("No active tab found.");
      }

      const prepared = await sendToTab(tab, { type: "prepareCapture" });
      if (!prepared?.ready) {
        throw new Error(prepared?.error || "Screenshot is not ready.");
      }

      const activeTabAfterPrepare = await getActiveTab();
      if (!activeTabAfterPrepare || activeTabAfterPrepare.id !== tab.id) {
        throw new Error("The active tab changed before capture.");
      }

      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      const cropped = await sendToTab(tab, { type: "cropCapture", dataUrl });
      if (!cropped?.ok) {
        throw new Error(cropped?.error || "Screenshot crop failed.");
      }

      return cropped;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("ROI Screenshot:", error);
      await showFailure(tab, message);
      return { ok: false, error: message };
    } finally {
      captureInProgress = false;
    }
  }

  async function selectRegionFromPopup() {
    let tab;
    try {
      tab = await getActiveTab();
      const result = await sendToTab(tab, { type: "selectRegion" });
      if (!result?.ok) {
        throw new Error(result?.error || "Could not start ROI selection.");
      }
      return { ok: true };
    } catch (error) {
      const message = "找不到目前分頁的擴充功能腳本。請先按 Ctrl+R 重新整理；edge:// 系統頁不支援。";
      console.error("Could not start screenshot selection:", error);
      await showFailure(tab, message);
      return { ok: false, error: message };
    }
  }

  async function getPopupStatus() {
    let tab;
    try {
      tab = await getActiveTab();
      const status = await sendToTab(tab, { type: "getRoiStatus" });
      return {
        ok: true,
        supported: true,
        hasRoi: Boolean(status?.hasRoi),
        error: status?.error
      };
    } catch (error) {
      console.error("Could not read ROI status:", error);
      return {
        ok: false,
        supported: false,
        hasRoi: false,
        error: "找不到目前分頁的擴充功能腳本。請先按 Ctrl+R 重新整理；edge:// 系統頁不支援。"
      };
    }
  }

  chrome.action.onClicked.addListener(() => {
    getActiveTab()
      .then((tab) => sendToTab(tab, { type: "selectRegion" }))
      .catch((error) => {
        console.error("Could not start screenshot selection:", error);
        void showFailure(undefined, "This page does not support screenshot selection.");
      });
  });

  chrome.commands.onCommand.addListener((command) => {
    if (command === "select-region") {
      getActiveTab()
        .then((tab) => sendToTab(tab, { type: "selectRegion" }))
        .catch((error) => {
          console.error("Could not start screenshot selection:", error);
          void showFailure(undefined, "This page does not support screenshot selection.");
        });
      return;
    }

    if (command === "capture-region") {
      void captureSelectedRegion();
    }
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "popupSelectRegion") {
      selectRegionFromPopup().then(sendResponse).catch((error) => {
        sendResponse({ ok: false, error: String(error) });
      });
      return true;
    }

    if (message?.type === "popupCaptureRegion") {
      captureSelectedRegion().then(sendResponse).catch((error) => {
        sendResponse({ ok: false, error: String(error) });
      });
      return true;
    }

    if (message?.type === "popupGetStatus") {
      getPopupStatus().then(sendResponse).catch((error) => {
        sendResponse({ ok: false, supported: false, hasRoi: false, error: String(error) });
      });
      return true;
    }

    if (message?.type !== "saveCapture") {
      return false;
    }

    if (typeof message.dataUrl !== "string" || message.dataUrl.length === 0) {
      sendResponse({ ok: false, error: "Captured screenshot data is empty." });
      return false;
    }

    const filename = globalThis.RoiScreenshotUtils.buildCaptureFilename();
    ensureOffscreenDocument()
      .then(() => chrome.runtime.sendMessage({
        type: "offscreenCreateBlobUrl",
        dataUrl: message.dataUrl,
      }))
      .then(async (result) => {
        if (!result?.ok || typeof result.objectUrl !== "string") {
          throw new Error(result?.error || "Could not save screenshot.");
        }

        try {
          const downloadId = await chrome.downloads.download({
            url: result.objectUrl,
            filename,
            saveAs: false,
            conflictAction: "uniquify"
          });
          setTimeout(() => {
            chrome.runtime.sendMessage({
              type: "offscreenRevokeBlobUrl",
              objectUrl: result.objectUrl
            }).catch(() => undefined);
          }, 120000);
          sendResponse({ ok: true, downloadId, filename });
        } catch (error) {
          await chrome.runtime.sendMessage({
            type: "offscreenRevokeBlobUrl",
            objectUrl: result.objectUrl
          }).catch(() => undefined);
          throw error;
        }
      })
      .catch((error) => {
        console.error("Download failed:", error);
        sendResponse({ ok: false, error: String(error) });
      });

    return true;
  });

  globalThis.roiScreenshotTestCapture = captureSelectedRegion;
})();
