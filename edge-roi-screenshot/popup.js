(() => {
  "use strict";

  const badge = document.querySelector("#roi-badge");
  const pageStatus = document.querySelector("#page-status");
  const roiStatus = document.querySelector("#roi-status");
  const actionStatus = document.querySelector("#action-status");
  const selectButton = document.querySelector("#select-button");
  const captureButton = document.querySelector("#capture-button");
  const refreshButton = document.querySelector("#refresh-button");
  const shortcuts = document.querySelector("#shortcuts");

  function setBadge(text, className) {
    badge.textContent = text;
    badge.className = `badge ${className}`;
  }

  function setActionStatus(text, className = "") {
    actionStatus.textContent = text;
    actionStatus.className = `action-status ${className}`;
  }

  function setBusy(busy) {
    selectButton.disabled = busy;
    captureButton.disabled = busy;
    refreshButton.disabled = busy;
  }

  async function send(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  }

  async function refreshStatus() {
    setBadge("檢查中", "pending");
    pageStatus.textContent = "正在檢查目前分頁…";
    roiStatus.textContent = "—";

    const result = await send({ type: "popupGetStatus" });
    if (!result?.ok || !result.supported) {
      setBadge("不支援", "error");
      pageStatus.textContent = result?.error || "目前分頁無法使用截圖工具。";
      roiStatus.textContent = "請先按 Ctrl+R 重新整理目前分頁。";
      return;
    }

    if (result.hasRoi) {
      setBadge("已設定", "ready");
      pageStatus.textContent = "目前分頁可以截圖。";
      roiStatus.textContent = "ROI 已設定，可以直接擷取。";
    } else {
      setBadge("未設定", "empty");
      pageStatus.textContent = "目前分頁可以截圖。";
      roiStatus.textContent = "尚未設定 ROI，請先選取範圍。";
    }
  }

  async function refreshShortcuts() {
    if (!chrome.commands?.getAll) {
      shortcuts.textContent = "快速鍵：無法讀取";
      return;
    }

    try {
      const commands = await chrome.commands.getAll();
      const shortcutByCommand = new Map(commands.map((command) => [command.name, command.shortcut || "未設定"]));
      shortcuts.textContent = [
        `選取：${shortcutByCommand.get("select-region") || "未設定"}`,
        `擷取：${shortcutByCommand.get("capture-region") || "未設定"}`
      ].join("\n");
    } catch (error) {
      console.error("Could not read extension shortcuts:", error);
      shortcuts.textContent = "快速鍵：無法讀取";
    }
  }

  async function selectRegion() {
    setBusy(true);
    setActionStatus("正在啟動選取模式…");
    const result = await send({ type: "popupSelectRegion" });
    setBusy(false);
    if (!result?.ok) {
      setActionStatus(result?.error || "無法啟動選取模式。", "error");
      await refreshStatus();
      return;
    }
    setActionStatus("已啟動，請回到頁面拖曳選取範圍。", "success");
    setTimeout(() => window.close(), 250);
  }

  async function captureRegion() {
    setBusy(true);
    setActionStatus("準備畫面並下載中…");
    const result = await send({ type: "popupCaptureRegion" });
    setBusy(false);
    if (!result?.ok) {
      setActionStatus(result?.error || "截圖失敗，請查看頁面提示。", "error");
      await refreshStatus();
      return;
    }
    setActionStatus(`已儲存：${result.filename || "ROI-Screenshots/capture_....png"}`, "success");
    await refreshStatus();
  }

  selectButton.addEventListener("click", selectRegion);
  captureButton.addEventListener("click", captureRegion);
  refreshButton.addEventListener("click", refreshStatus);
  void refreshStatus();
  void refreshShortcuts();
})();
