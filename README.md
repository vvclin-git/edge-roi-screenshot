# ROI Screenshot for Microsoft Edge

ROI Screenshot is a Manifest V3 Microsoft Edge extension that lets you select a region of the currently visible web viewport, crop it, and save the result as a PNG.

Current version: `0.1.2`

## Features

- Popup menu with page support status and the current ROI status.
- Popup buttons for selecting an ROI and capturing a screenshot without using a keyboard shortcut.
- Shortcuts are read from Edge with `chrome.commands.getAll()` so the popup shows the shortcuts actually configured in Edge.
  - `Alt+Shift+C`: select an ROI.
  - `Alt+Shift+S`: capture a screenshot.
- ROI storage using normalized viewport coordinates: `xRatio`, `yRatio`, `widthRatio`, and `heightRatio`.
- Capture of the currently visible viewport only; the extension does not scroll and stitch a full page.
- PNG output under `Downloads/ROI-Screenshots/` with names in this format:

  `ROI-Screenshots/capture_YYYYMMDD_HHMMSS_mmm.png`

- Capture preparation that removes extension overlays and toasts, waits for two `requestAnimationFrame` cycles, and then calls `captureVisibleTab()`.
- Extension-origin Blob URL downloads to avoid Edge treating a screenshot Data URL as a download that requires manual **Keep** confirmation.
- A single capture lock that prevents overlapping captures and is released after both success and failure.

## Install in Microsoft Edge

1. Open `edge://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the `edge-roi-screenshot` folder, the folder containing `manifest.json`.
5. Pin **ROI Screenshot** to the toolbar if desired.

After changing the extension files, click **Reload** on `edge://extensions/`. Refresh web pages that were already open so the updated content script is injected.

## Usage

1. Open a normal web page.
2. Click the ROI Screenshot icon and confirm that the popup reports that the page is supported.
3. Click **Select ROI**, return to the page, and drag across the area to capture.
4. Open the popup again and click **Capture screenshot**.
5. Check `Downloads/ROI-Screenshots/` for the PNG file.

If Edge has no shortcut assigned, open `edge://extensions/shortcuts` and assign one. The popup displays the current Edge shortcut values.

## Capture model

The production capture pipeline is always:

```text
prepareCapture
  -> captureVisibleTab
  -> normalized ROI crop
  -> extension-origin Blob URL
  -> chrome.downloads.download
```

The extension does not query or control `<video>` elements, player widgets, playback time, page titles, or media metadata.

## Permissions and security boundary

The production manifest uses `activeTab`, `storage`, `downloads`, `downloads.ui`, and `offscreen`. The content script is declared for `<all_urls>` so it can support ordinary websites, but the extension does not request a broad `host_permissions` entry.

The extension does not support browser-internal pages such as `edge://...`, does not bypass DRM, and does not use an existing Edge profile in automated tests.

## Limitations

- Only the active tab and currently visible viewport are captured.
- All tabs share one normalized ROI. Each tab does not have an independent saved ROI.
- Scrolling, browser zoom, F11, player full-screen mode, display scaling, or switching monitors may require selecting the ROI again.
- Protected pixels may appear black when a site or DRM system prevents browser screenshots. The extension does not bypass DRM.
- Coursera login, protected-course playback, shortcut conflicts, and Windows Downloads behavior remain manual Microsoft Edge acceptance checks.

## Tests

Run unit and static checks:

```powershell
node --test tests/*.test.js
```

Run the isolated real-Edge E2E test with the bundled runtime:

```powershell
C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe tests\edge-e2e.cjs
```

The E2E test uses a temporary Edge profile, local fixture page, temporary downloads directory, and `output/playwright/` diagnostics. It does not use an existing Edge profile or account credentials.

The automated tests cover manifest and UTF-8 validation, ROI validation and boundaries, reverse dragging, minimum-size selections, Escape, shortcut text, the capture lock, PNG dimensions and pixels, completed downloads, scrolling, viewport resizing, and popup loading.

## Documentation

- [Maintenance manual](docs/MAINTENANCE.md)
- [Extension usage guide](edge-roi-screenshot/README.md)

## Project structure

```text
edge-roi-screenshot/
  manifest.json       Manifest V3, permissions, commands, and popup
  background.js       Active-tab capture pipeline, download, and lock
  content.js          ROI selection, preparation, crop, and page messages
  shared.js           ROI validation, coordinate mapping, and filename helpers
  popup.html/css/js   Status menu, actions, and configured shortcuts
  offscreen.html/js   Extension-origin Blob URL helper
tests/
  roi.test.js         Pure ROI helper tests
  static.test.js      Manifest, documentation, UTF-8, and static checks
  edge-e2e.cjs        Real Edge plus bundled Playwright E2E
docs/
  MAINTENANCE.md      Maintenance, troubleshooting, testing, and release checklist
```
