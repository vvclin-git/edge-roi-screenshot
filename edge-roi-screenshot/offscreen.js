(() => {
  "use strict";

  const objectUrls = new Set();

  async function createBlobUrl(message) {
    if (typeof message.dataUrl !== "string" || message.dataUrl.length === 0) {
      throw new Error("Captured screenshot data is empty.");
    }

    const response = await fetch(message.dataUrl);
    if (!response.ok) {
      throw new Error("Could not read captured screenshot data.");
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    objectUrls.add(objectUrl);
    return { ok: true, objectUrl };
  }

  function revokeBlobUrl(objectUrl) {
    if (typeof objectUrl !== "string" || !objectUrls.has(objectUrl)) {
      return { ok: true };
    }
    objectUrls.delete(objectUrl);
    URL.revokeObjectURL(objectUrl);
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "offscreenCreateBlobUrl") {
      createBlobUrl(message)
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true;
    }

    if (message?.type === "offscreenRevokeBlobUrl") {
      sendResponse(revokeBlobUrl(message.objectUrl));
      return false;
    }

    return false;
  });
})();
