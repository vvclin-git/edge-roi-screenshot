# ROI Screenshot for Microsoft Edge

一個 Manifest V3 Microsoft Edge 擴充功能：讓使用者框選目前可見網頁 viewport 的 ROI，然後擷取、裁切並直接儲存 PNG。

目前版本：`0.1.2`

## 功能摘要

- Popup 顯示目前分頁支援狀態與 ROI 是否已設定。
- Popup 提供「選取 ROI」與「擷取截圖」按鈕，不依賴快捷鍵也能操作。
- 快速鍵會讀取 Edge 實際設定值並顯示在 Popup：
  - `Alt+Shift+C`：選取 ROI
  - `Alt+Shift+S`：擷取截圖
- ROI 以 normalized viewport 座標儲存：`xRatio`、`yRatio`、`widthRatio`、`heightRatio`。
- 擷取範圍只限目前可見 viewport，不做完整頁面捲動拼接。
- PNG 儲存至 `Downloads/ROI-Screenshots/`，檔名格式為：

  `ROI-Screenshots/capture_YYYYMMDD_HHMMSS_mmm.png`

- 擷取前會移除 extension overlay/toast，等待兩次 `requestAnimationFrame`，再呼叫 `captureVisibleTab()`。
- 使用 extension-origin Blob URL，避免 Edge 將 Data URL 下載停在 `.crdownload` 等待「保留」。

## 安裝

1. 開啟 Microsoft Edge 的 `edge://extensions/`。
2. 開啟右上角 **Developer mode**。
3. 點擊 **Load unpacked**。
4. 選擇 `edge-roi-screenshot` 資料夾，也就是包含 `manifest.json` 的資料夾。
5. 將 ROI Screenshot 固定到工具列。

程式更新後，請在 `edge://extensions/` 點擊 **Reload**，再重新整理已經開啟的網頁分頁，讓 content script 重新注入。

## 使用

1. 開啟一般網頁。
2. 點擊 ROI Screenshot 圖示，確認 Popup 顯示「可以截圖」。
3. 點擊「選取 ROI」，回到網頁拖曳範圍。
4. 再次開啟 Popup，點擊「擷取截圖」。
5. 到 `Downloads/ROI-Screenshots/` 確認 PNG。

如果 Edge 沒有註冊預設快速鍵，可到 `edge://extensions/shortcuts` 設定；Popup 會顯示 Edge 當下的實際快速鍵。

## 重要限制

- 只擷取目前 active tab 的可見 viewport。
- 所有分頁共用一組 ROI；不同分頁不會各自保存不同 ROI。
- 截圖工作有單一 lock，連續觸發時會拒絕並行擷取，但完成或失敗後會解除 lock。
- 不查詢、不控制 `<video>`、播放器 widget、播放時間、影片標題或媒體 metadata。
- 不繞過 DRM；受保護畫面可能仍是黑畫面。
- `edge://` 等瀏覽器內部頁面不支援一般 content script。
- 捲動、瀏覽器 zoom、F11、播放器全螢幕、顯示縮放或切換螢幕後，可能需要重新框選 ROI。

## 測試

純函式與靜態測試：

```powershell
node --test tests/*.test.js
```

真 Microsoft Edge E2E：

```powershell
C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe tests\edge-e2e.cjs
```

E2E 使用獨立 Edge profile、本機 fixture、暫存下載目錄與 `output/playwright/` artifact，不使用既有 Edge profile 或帳號資料。

目前測試涵蓋：manifest/UTF-8、ROI 驗證與邊界、反向拖曳、最小選區、Escape、快速鍵文字、單一截圖 lock、PNG 尺寸與像素、下載完成、scroll、viewport resize 與 popup 載入。

## 文件

- [維護手冊](docs/MAINTENANCE.md)
- [Extension 使用說明](edge-roi-screenshot/README.md)

## 專案結構

```text
edge-roi-screenshot/
  manifest.json       Manifest V3、permissions、commands、popup
  background.js       active tab、capture pipeline、download、lock
  content.js          ROI 選取、準備協定、crop、頁面提示
  shared.js           ROI 純函式、座標映射、檔名生成
  popup.html/css/js   操作選單與狀態顯示
  offscreen.html/js   建立 extension-origin Blob URL
tests/
  roi.test.js         ROI 純函式測試
  static.test.js      manifest、文件、UTF-8、production 靜態檢查
  edge-e2e.cjs        真 Edge + bundled Playwright E2E
docs/
  MAINTENANCE.md      維護、排錯、測試與 release checklist
```
