# ROI Screenshot 維護手冊

本文件是 GitHub repository 的維護與交接文件，對應目前 extension version `0.1.2`。

## 1. 產品定位

ROI Screenshot 是一個 Microsoft Edge Manifest V3 extension，固定採用：

```text
目前可見分頁
  -> captureVisibleTab()
  -> normalized ROI crop
  -> extension-origin Blob URL
  -> chrome.downloads.download()
```

它是通用網頁 viewport 截圖工具，不是影片擷取器，也不依賴特定網站或播放器。

## 2. 使用者可見功能

### Popup

點擊工具列圖示會開啟 Popup，提供：

- 目前分頁是否可用。
- ROI 是否已設定。
- 選取 ROI。
- 擷取截圖。
- 重新整理狀態。
- Edge 實際註冊的兩組快速鍵。

### 快速鍵

Manifest 預設值：

| Command | 預設快速鍵 | 行為 |
|---|---|---|
| `select-region` | `Alt+Shift+C` | 在目前分頁進入 ROI 選取模式 |
| `capture-region` | `Alt+Shift+S` | 準備頁面、擷取、裁切並下載 |

使用者可以在 `edge://extensions/shortcuts` 改變設定；Popup 使用 `chrome.commands.getAll()` 顯示目前實際值，不應在 UI 寫死快速鍵文字。

### 輸出

輸出位置：

```text
Downloads/ROI-Screenshots/
```

檔名格式：

```text
capture_YYYYMMDD_HHMMSS_mmm.png
```

檔名不包含頁面標題、播放時間或影片資訊。

## 3. 權限與安全邊界

`manifest.json` 目前使用：

| Permission | 用途 |
|---|---|
| `activeTab` | 使用者透過 Popup/action/command 後操作目前分頁 |
| `storage` | 儲存 normalized ROI |
| `downloads` | 將裁切後 PNG 儲存到 Downloads |
| `downloads.ui` | 隱藏 Edge download bubble/shelf，避免干擾影片觀看 |
| `offscreen` | 建立 extension-origin Blob URL，避免 Data URL 的 Keep 確認 |

Content script 的 match 是 `<all_urls>`，但 production manifest 沒有額外 `host_permissions`。`edge://` 等瀏覽器內部頁面仍不支援一般 content script。

注意：`downloads.ui` 會影響目前 Edge profile 的下載 UI。它只隱藏下載介面，不是安全性繞過；SmartScreen、企業 DownloadRestrictions 或使用者明確的安全警告仍由 Edge 控制。

## 4. ROI 狀態模型

目前 ROI 儲存在 `chrome.storage.local` 的單一 key：

```js
{
  roiScreenshotRegion: {
    xRatio: 0.1,
    yRatio: 0.2,
    widthRatio: 0.4,
    heightRatio: 0.3
  }
}
```

所有值必須是有限數字、介於 `0` 和 `1`；寬高必須大於零。映射到實際 PNG 時會裁切到圖片邊界，支援不同 viewport、DPR 與截圖尺寸。

目前設計是全 extension 共用一組 ROI，不是 per-tab ROI。截圖只針對目前 active tab，而且有單一 background capture lock，因此多分頁只能依序操作。

## 5. 訊息介面

### Background 與 content script

| Message | 方向 | 回應/用途 |
|---|---|---|
| `selectRegion` | background -> content | 建立 ROI 選取 overlay |
| `prepareCapture` | background -> content | 驗證 ROI、移除 extension UI、等待兩次 RAF；回 `{ready, error?}` |
| `cropCapture` | background -> content | 傳入目前 viewport PNG；回 `{ok, downloadId?, filename?, error?}` |
| `saveCapture` | content -> background | 將裁切後 PNG 交給 Blob/download pipeline |
| `showToast` | background -> content | 顯示錯誤或結果提示 |
| `getRoiStatus` | background -> content | 回報 `{ok, hasRoi, error?}` |

### Popup 與 background

| Message | 用途 |
|---|---|
| `popupGetStatus` | 取得目前分頁與 ROI 狀態 |
| `popupSelectRegion` | 從 Popup 啟動 ROI 選取 |
| `popupCaptureRegion` | 從 Popup 啟動完整擷取流程 |

### Offscreen Blob helper

| Message | 用途 |
|---|---|
| `offscreenCreateBlobUrl` | 將裁切 PNG Data URL 轉成 extension-origin Blob URL |
| `offscreenRevokeBlobUrl` | 回收 Blob URL |

所有非同步訊息都應回傳明確結果；新增 listener 時不可留下無回應的 rejection。

## 6. 程式檔案責任

| 檔案 | 責任 |
|---|---|
| `edge-roi-screenshot/manifest.json` | Manifest、permissions、commands、popup、content script |
| `background.js` | active tab、capture lock、prepare/capture/crop 協調、download UI、Blob pipeline |
| `content.js` | overlay、拖曳、Escape、ROI storage、prepare、decode、canvas crop、toast |
| `shared.js` | ROI 驗證、拖曳座標、圖片座標映射、timestamp filename；可由 Node require |
| `popup.html/css/js` | 狀態選單、按鈕、快速鍵實際值顯示 |
| `offscreen.html/js` | 建立及回收 Blob URL；不直接呼叫 downloads API |
| `tests/roi.test.js` | 純函式單元測試 |
| `tests/static.test.js` | manifest、引用檔案、權限、文字與 production 禁止依賴檢查 |
| `tests/edge-e2e.cjs` | 真 Edge executable、隔離 profile、popup、ROI、PNG、下載與 viewport E2E |

## 7. 本機測試

### 純函式與靜態測試

```powershell
node --test tests/*.test.js
```

應包含：

- 正向/反向拖曳。
- 最小選區與既有 ROI 保留。
- NaN、Infinity、負值、超界、零尺寸。
- 不同圖片尺寸、DPR/zoom 比例與邊界裁切。
- 毫秒檔名格式。
- manifest permissions、popup/offscreen 引用、UTF-8 與禁止的 video/currentTime 依賴。

### JavaScript 語法

```powershell
node --check edge-roi-screenshot\background.js
node --check edge-roi-screenshot\content.js
node --check edge-roi-screenshot\popup.js
node --check edge-roi-screenshot\offscreen.js
node --check tests\edge-e2e.cjs
```

### 真 Edge E2E

```powershell
C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe tests\edge-e2e.cjs
```

E2E 預設使用：

- Node：`C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe`
- Playwright package：`C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules\playwright`
- Edge：`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`

可用環境變數覆蓋：`EDGE_PATH`、`PLAYWRIGHT_PACKAGE`。

E2E 使用臨時 profile、localhost fixture、臨時 downloads 目錄與 `output/playwright/`。為了在沒有 browser-level user gesture 的自動化中測試 `captureVisibleTab`，harness 會建立 artifact extension copy 並額外加入 `<all_urls>` host permission；production `manifest.json` 不包含這個 host permission。不要將既有 Edge profile、登入狀態、帳號資料或影片內容納入測試。

## 8. Edge 排錯流程

### Popup 顯示找不到 extension script

1. 到 `edge://extensions/` 按 extension **Reload**。
2. 回到目標網頁按 `Ctrl+R`。
3. 確認不是 `edge://`、`chrome://`、PDF viewer 或其他瀏覽器內部頁面。
4. 重新打開 Popup 檢查狀態。

Extension reload 不會自動把 content script 注入已經開啟的既有分頁。

### 快速鍵不一致或無反應

1. 開啟 `edge://extensions/shortcuts`。
2. 確認 `select-region` 與 `capture-region` 已有按鍵。
3. 回到 Popup 確認顯示值與 Edge 設定頁一致。
4. 檢查是否與作業系統、輸入法或其他 extension 衝突。

自動 E2E 驗證 popup 顯示命令文字；Edge 實際快捷鍵是否被系統接受仍是人工驗收項目。

### 下載仍是 `.crdownload` 或要求 Keep

1. 確認 `edge://extensions/` 顯示 version `0.1.2`，並重新 Reload。
2. 重新整理目標網頁。
3. 確認 `manifest.json` 包含 `downloads.ui` 與 `offscreen`。
4. 確認 `offscreen.html`、`offscreen.js` 與最新 background/content 檔案都在同一個 unpacked folder。
5. 到 `edge://settings/downloads` 關閉「每次下載前詢問儲存位置」；此設定處理另存對話框，不是 SmartScreen。
6. 到 `edge://policy` 檢查 `DownloadRestrictions`、`ExemptFileTypeDownloadWarnings`、`DownloadDirectory`。
7. 若下載項目顯示 SmartScreen、dangerous、blocked 或 uncommon，保留該下載項目的詳細錯誤；不要用關閉防毒或安全政策作為一般修復。

PNG/JPG/WebP 副檔名不是主要因素；目前實作已避免把 Data URL 直接交給 Edge，而是先建立 extension-origin Blob URL。

### ROI 位置不對

- 重新框選 ROI。
- 檢查頁面 zoom、F11、播放器全螢幕、顯示縮放與多螢幕切換。
- 這個 extension 不會捲動拼接完整頁面。

### Coursera/DRM 畫面黑色

這不是 ROI crop 的錯誤。Edge 截圖只能取得瀏覽器允許的可見像素；extension 不讀取或控制 video widget，也不繞過 DRM。需要人工在實際 Coursera 登入頁面驗收。

## 9. Release checklist

- [ ] 更新 `edge-roi-screenshot/manifest.json` version。
- [ ] 確認 README、popup 文案與快速鍵描述一致。
- [ ] 執行 `node --test tests/*.test.js`。
- [ ] 執行所有 `node --check`。
- [ ] 用真正 Edge executable 執行 `tests/edge-e2e.cjs`。
- [ ] 確認 PNG 進入 `complete`，不是只看到 `.crdownload`。
- [ ] 在 Edge 手動驗證 popup、快捷鍵、一般網頁、Coursera/DRM、Downloads、F11、全螢幕與顯示縮放。
- [ ] 不提交 `output/playwright/` artifact、profile、登入資料、帳號、密碼、token 或影片內容。
- [ ] `git status --short` 確認只包含預期程式與文件。

## 10. 目前未支援的方向

- 每個 tab 獨立 ROI。
- 多個背景分頁同時截圖。
- 完整頁面 scroll stitching。
- 讀取或控制播放器時間、影片標題或 widget DOM。
- DRM 保護畫面繞過。
- 自動化使用者既有 Edge profile、Coursera 登入狀態或 ChatGPT/Codex Chrome extension。
