# ROI Screenshot for Microsoft Edge

A small Manifest V3 extension for selecting a normalized region of the currently visible web viewport and saving cropped PNG screenshots.

## Features

- Click the extension icon to open a menu showing page support and ROI status.
- Use the menu buttons to select an ROI or capture a screenshot without using a shortcut.
- The menu reads and displays the shortcuts currently configured in Edge.
- Click the extension icon or press `Alt+Shift+C` to select a region.
- Press `Alt+Shift+S` to capture the current visible tab and crop the saved region.
- Saves files under `Downloads/ROI-Screenshots/` with names such as:

  `ROI-Screenshots/capture_20260808_122300_057.png`

  The format is `capture_YYYYMMDD_HHMMSS_mmm.png`.

- Stores the region as `xRatio`, `yRatio`, `widthRatio`, and `heightRatio`, so the same viewport-relative selection can be reused.
- Removes the extension selection UI before capture and waits for two animation frames before calling `captureVisibleTab`.
- Hides the Edge download UI while the extension is loaded so automatic captures do not interrupt the page; files are still saved normally.
- Uses an extension-origin Blob URL for downloads to avoid Edge treating a `data:` URL screenshot as a download that needs manual **Keep** confirmation.

## Capture model

The extension always uses this pipeline:

`captureVisibleTab -> normalized ROI crop -> downloads.download`

It does not query or control video elements, player widgets, playback time, page titles, or media metadata. It captures only the currently visible viewport; it does not scroll and stitch a full page.

## Install in Microsoft Edge

1. Extract this folder to a permanent location.
2. Open `edge://extensions/`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the `edge-roi-screenshot` folder.
6. Pin the extension if desired.

## Usage

1. Open any supported web page.
2. Click the extension icon and check the status menu.
3. Click **選取 ROI** / **Select ROI**, then drag a rectangle over the visible area.
4. Open the extension menu again and click **擷取截圖** / **Capture screenshot**.
5. The menu and page toast report whether the image was saved or why it failed.

The keyboard shortcuts remain available:

- `Alt+Shift+C` - select ROI
- `Alt+Shift+S` - capture screenshot

If the selection is too small, the active page is unsupported, no valid ROI exists, or capture/crop/download fails, the extension shows an error and releases its capture lock.

If the menu says that it cannot find the extension script, press `Ctrl+R` to refresh the current web page. This is required for tabs that were already open when the unpacked extension was reloaded. Browser-internal pages such as `edge://...` remain unsupported.

## Shortcut conflicts

If Edge does not accept one of the shortcuts, open `edge://extensions/shortcuts` and assign another shortcut. Shortcut registration remains an Edge manual acceptance check.

## Limitations

- Browser-internal pages such as `edge://...` do not allow normal content scripts.
- A site or DRM system may render protected pixels as black in browser screenshots. The extension does not bypass DRM.
- The ROI is tied to the visible viewport layout. Scrolling, browser zoom changes, full-screen changes, display scaling, or switching monitors may require reselecting it.
- Coursera login, protected-course playback, and Windows Downloads behavior are manual Microsoft Edge acceptance checks; no account data is used by the automated tests.

## Files

- `manifest.json` - extension manifest and commands
- `shared.js` - pure ROI validation, coordinate mapping, and filename helpers
- `background.js` - preparation handshake, visible-tab capture, and download
- `content.js` - ROI selection, UI cleanup, image crop, and status messages
- `popup.html`, `popup.css`, `popup.js` - status menu, actions, and configured shortcuts
- `offscreen.html`, `offscreen.js` - extension-origin Blob URL download helper

## Tests

Run pure-function and static checks with:

```text
node --test tests/*.test.js
```

Run the isolated real-Edge smoke test with the bundled runtime paths described in `tests/edge-e2e.cjs`:

```text
C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe tests/edge-e2e.cjs
```

The E2E script uses a temporary Edge profile, local fixture page, temporary downloads directory, and `output/playwright/` diagnostics. To make the capture API testable without a browser-level user gesture, it loads a temporary artifact copy with an additional `<all_urls>` host permission; the production manifest uses `activeTab`, `storage`, `downloads`, `downloads.ui`, and `offscreen`, but no `host_permissions`. The script does not use an existing Edge profile or external-site credentials.

For repository maintenance, release checks, troubleshooting, and message contracts, see [the maintenance manual](../docs/MAINTENANCE.md).
