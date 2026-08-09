(() => {
  "use strict";

  const STORAGE_KEY = "roiScreenshotRegion";
  const MIN_SELECTION_SIZE = 10;
  let selectionSession = null;
  let toast = null;
  let toastTimer = null;

  function utils() {
    return globalThis.RoiScreenshotUtils;
  }

  function clearToast() {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (toast) {
      toast.remove();
      toast = null;
    }
  }

  function showToast(message, duration = 1400) {
    clearToast();

    toast = document.createElement("div");
    toast.textContent = message;
    Object.assign(toast.style, {
      position: "fixed",
      right: "18px",
      bottom: "18px",
      zIndex: "2147483647",
      padding: "9px 12px",
      borderRadius: "7px",
      background: "rgba(0, 0, 0, 0.82)",
      color: "white",
      font: "13px system-ui, sans-serif",
      pointerEvents: "none"
    });
    document.documentElement.appendChild(toast);
    toastTimer = setTimeout(clearToast, duration);
  }

  function removeSelectionSession(session = selectionSession) {
    if (!session) {
      return;
    }

    session.overlay.removeEventListener("mousedown", session.onMouseDown, true);
    session.overlay.removeEventListener("mousemove", session.onMouseMove, true);
    session.overlay.removeEventListener("mouseup", session.onMouseUp, true);
    window.removeEventListener("keydown", session.onKeyDown, true);
    session.overlay.remove();

    if (selectionSession === session) {
      selectionSession = null;
    }
  }

  function updateSelection(session, x1, y1, x2, y2) {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);

    Object.assign(session.selection.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`
    });
  }

  function createOverlay() {
    removeSelectionSession();
    clearToast();

    const overlay = document.createElement("div");
    Object.assign(overlay.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483647",
      cursor: "crosshair",
      background: "rgba(0, 0, 0, 0.12)",
      userSelect: "none"
    });

    const selection = document.createElement("div");
    Object.assign(selection.style, {
      position: "fixed",
      border: "2px solid #00a8ff",
      background: "rgba(0, 168, 255, 0.12)",
      boxSizing: "border-box",
      display: "none",
      pointerEvents: "none"
    });

    const label = document.createElement("div");
    label.textContent = "Drag to select a screenshot region. Press Esc to cancel.";
    Object.assign(label.style, {
      position: "fixed",
      top: "12px",
      left: "50%",
      transform: "translateX(-50%)",
      padding: "8px 12px",
      borderRadius: "6px",
      background: "rgba(0, 0, 0, 0.78)",
      color: "white",
      font: "13px system-ui, sans-serif",
      pointerEvents: "none"
    });

    overlay.append(selection, label);
    document.documentElement.appendChild(overlay);

    const session = {
      overlay,
      selection,
      startX: 0,
      startY: 0,
      onMouseDown: null,
      onMouseMove: null,
      onMouseUp: null,
      onKeyDown: null
    };

    session.onKeyDown = (event) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      removeSelectionSession(session);
      showToast("Screenshot selection cancelled");
    };

    session.onMouseDown = (event) => {
      event.preventDefault();
      session.startX = event.clientX;
      session.startY = event.clientY;
      session.selection.style.display = "block";
      updateSelection(session, session.startX, session.startY, session.startX, session.startY);
    };

    session.onMouseMove = (event) => {
      if (session.selection.style.display !== "block") {
        return;
      }
      updateSelection(session, session.startX, session.startY, event.clientX, event.clientY);
    };

    session.onMouseUp = async (event) => {
      if (session.selection.style.display !== "block") {
        return;
      }

      event.preventDefault();
      const result = utils().normalizedRoiFromPoints(
        session.startX,
        session.startY,
        event.clientX,
        event.clientY,
        window.innerWidth,
        window.innerHeight,
        MIN_SELECTION_SIZE
      );

      removeSelectionSession(session);
      if (!result.ok) {
        showToast(result.error);
        return;
      }

      try {
        await chrome.storage.local.set({ [STORAGE_KEY]: result.region });
        if (!selectionSession) {
          showToast("Screenshot region saved");
        }
      } catch (error) {
        console.error("ROI storage failed:", error);
        if (!selectionSession) {
          showToast("Could not save screenshot region");
        }
      }
    };

    overlay.addEventListener("mousedown", session.onMouseDown, true);
    overlay.addEventListener("mousemove", session.onMouseMove, true);
    overlay.addEventListener("mouseup", session.onMouseUp, true);
    window.addEventListener("keydown", session.onKeyDown, true);
    selectionSession = session;
  }

  async function getStoredRegion() {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    return result[STORAGE_KEY];
  }

  function waitForTwoAnimationFrames() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }

  async function prepareCapture() {
    const region = await getStoredRegion();
    const validation = utils().validateNormalizedRoi(region);
    if (!validation.ok) {
      showToast("Select a valid screenshot region first");
      return { ready: false, error: validation.error };
    }

    if (!Number.isFinite(window.innerWidth) || !Number.isFinite(window.innerHeight) ||
        window.innerWidth <= 0 || window.innerHeight <= 0) {
      showToast("This page has no capturable viewport");
      return { ready: false, error: "This page has no capturable viewport." };
    }

    removeSelectionSession();
    clearToast();
    await waitForTwoAnimationFrames();
    return { ready: true };
  }

  function decodeImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not decode captured screenshot."));
      image.src = dataUrl;
    });
  }

  async function cropCapture(dataUrl) {
    if (typeof dataUrl !== "string" || dataUrl.length === 0) {
      throw new Error("Captured screenshot data is empty.");
    }

    const region = await getStoredRegion();
    const image = await decodeImage(dataUrl);
    const mapped = utils().mapNormalizedRoiToImage(region, image.width, image.height);
    if (!mapped.ok) {
      throw new Error(mapped.error);
    }

    const { sx, sy, sw, sh } = mapped.rect;
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;

    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Could not create screenshot canvas.");
    }

    context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
    const croppedDataUrl = canvas.toDataURL("image/png");
    const response = await chrome.runtime.sendMessage({
      type: "saveCapture",
      dataUrl: croppedDataUrl
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Could not save screenshot.");
    }

    showToast("Screenshot saved");
    return { ok: true, downloadId: response.downloadId, filename: response.filename };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "selectRegion") {
      createOverlay();
      sendResponse({ ok: true });
      return false;
    }

    if (message?.type === "prepareCapture") {
      prepareCapture()
        .then(sendResponse)
        .catch((error) => {
          console.error("Capture preparation failed:", error);
          showToast("Screenshot preparation failed");
          sendResponse({ ready: false, error: String(error) });
        });
      return true;
    }

    if (message?.type === "cropCapture") {
      cropCapture(message.dataUrl)
        .then(sendResponse)
        .catch((error) => {
          console.error("Screenshot crop failed:", error);
          showToast("Screenshot failed");
          sendResponse({ ok: false, error: String(error) });
        });
      return true;
    }

    if (message?.type === "showToast") {
      showToast(message.text || "ROI Screenshot failed");
      sendResponse({ ok: true });
      return false;
    }

    if (message?.type === "getRoiStatus") {
      getStoredRegion()
        .then((region) => {
          const validation = utils().validateNormalizedRoi(region);
          sendResponse({ ok: true, hasRoi: validation.ok, error: validation.ok ? undefined : validation.error });
        })
        .catch((error) => {
          sendResponse({ ok: false, hasRoi: false, error: String(error) });
        });
      return true;
    }

    return false;
  });
})();
