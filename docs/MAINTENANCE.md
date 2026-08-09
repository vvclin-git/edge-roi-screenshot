# ROI Screenshot Maintenance Manual

This manual is the engineering reference for the Microsoft Edge ROI Screenshot extension. It describes the current architecture, runtime contracts, permissions, tests, troubleshooting steps, and release checks.

Current extension version: `0.1.2`

## 1. Product scope and capture pipeline

The extension captures the currently visible viewport of the active tab and crops it using a normalized ROI. It does not read or control video elements, player widgets, playback time, page titles, or media metadata.

The production pipeline is:

```text
User action or keyboard command
  -> prepareCapture in the content script
  -> remove extension UI and wait for two animation frames
  -> chrome.tabs.captureVisibleTab()
  -> crop PNG using the stored normalized ROI
  -> create an extension-origin Blob URL in the offscreen document
  -> chrome.downloads.download()
  -> revoke the temporary Blob URL
```

The capture scope is the visible viewport only. Full-page scrolling and stitching are intentionally out of scope.

## 2. User-facing behavior

### Popup

The popup is the primary user-facing control surface. It reports:

- Whether the current page supports the extension.
- Whether a valid ROI is stored.
- The currently configured Edge shortcuts.
- The result of the most recent action.

The popup provides buttons to select an ROI, capture a screenshot, and refresh the displayed status. It is intentionally usable even when keyboard shortcuts are unavailable or conflict with another application.

### Keyboard commands

The command names are defined in `edge-roi-screenshot/manifest.json`:

| Command | Default shortcut | Action |
|---|---|---|
| `select-region` | `Alt+Shift+C` | Enter ROI selection mode in the active tab. |
| `capture-region` | `Alt+Shift+S` | Capture and save the current ROI. |

The default shortcut is not the source of truth after installation. Edge may change or clear it. The popup calls `chrome.commands.getAll()` and displays the values currently registered by Edge.

Users can configure shortcuts at `edge://extensions/shortcuts`.

### Output

Files are saved under:

```text
Downloads/ROI-Screenshots/
```

The filename format is:

```text
capture_YYYYMMDD_HHMMSS_mmm.png
```

Filenames do not include the page title, video title, playback position, or other media information.

## 3. Permissions and security boundary

The production manifest currently declares:

| Permission | Purpose |
|---|---|
| `activeTab` | Grants temporary access to the active page after a user action, popup action, or command. |
| `storage` | Stores the normalized ROI in `chrome.storage.local`. |
| `downloads` | Saves the cropped PNG to the Downloads directory. |
| `downloads.ui` | Hides Edge's download bubble or shelf while the extension is loaded so a capture does not interrupt page viewing. |
| `offscreen` | Creates an extension-origin Blob URL for the PNG before it is passed to the downloads API. |

The content script uses `<all_urls>` matches so the extension can support ordinary websites. The production manifest does not declare broad `host_permissions`.

The extension does not:

- Access an existing Edge profile in automated tests.
- Read account credentials or save captured course footage as test fixtures.
- Bypass DRM or browser security restrictions.
- Support browser-internal pages such as `edge://...` or other protected browser UI.

The E2E harness makes a temporary copy of the extension and adds a test-only `<all_urls>` host permission so the capture API can be exercised consistently. That permission is not present in the production manifest.

## 4. ROI data model and validation

The shared ROI is stored in `chrome.storage.local` under one key:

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

Each ratio must be a finite number between `0` and `1`. The selection code normalizes forward and reverse drags to the same rectangle. A selection smaller than the minimum size is rejected without replacing an existing ROI.

Before cropping, the normalized rectangle is mapped to the actual PNG dimensions and clipped to the image boundary. This protects the crop operation from browser zoom, device pixel ratio, viewport resizing, and rounding differences.

The stored ROI is global to the extension, not per tab. A new selection replaces the shared ROI. Scrolling, zoom changes, full-screen mode, display scaling, or switching monitors can change the visible layout and may require selecting the ROI again.

## 5. Message contracts

All asynchronous message handlers return an explicit result. Callers must handle both success and error responses; a rejected or missing response is treated as a failure and must release the capture lock.

### Background and content script

| Message | Direction | Contract |
|---|---|---|
| `selectRegion` | background -> content | Starts ROI selection mode and displays the selection overlay. |
| `prepareCapture` | background -> content | Validates the page and ROI, removes extension UI, waits for two `requestAnimationFrame` cycles, and returns `{ ready: true }` or `{ ready: false, error }`. |
| `cropCapture` | background -> content | Sends the visible-tab PNG for decoding and ROI cropping; returns `{ ok, error? }`. |
| `saveCapture` | content -> background | Sends the cropped PNG into the Blob URL and downloads pipeline. |
| `showToast` | background -> content | Displays a short success or error message in the page. |
| `getRoiStatus` | background -> content | Returns `{ ok, hasRoi, error? }`. |

### Popup and background

| Message | Contract |
|---|---|
| `popupGetStatus` | Returns current page support, ROI, and shortcut status. |
| `popupSelectRegion` | Starts ROI selection in the active tab. |
| `popupCaptureRegion` | Starts the capture pipeline for the active tab. |

### Offscreen Blob helper

| Message | Contract |
|---|---|
| `offscreenCreateBlobUrl` | Converts a PNG Data URL into an extension-origin Blob URL and returns the URL. |
| `offscreenRevokeBlobUrl` | Revokes a previously created Blob URL. |

The offscreen document is created on demand by the background service worker. Blob URLs are revoked after the download starts, with a delayed fallback cleanup for slow downloads.

## 6. File responsibilities

| File | Responsibility |
|---|---|
| `edge-roi-screenshot/manifest.json` | Manifest V3 metadata, permissions, commands, popup, content script, and offscreen document. |
| `edge-roi-screenshot/background.js` | Active-tab access, capture lock, preparation handshake, visible-tab capture, download UI, and Blob URL pipeline. |
| `edge-roi-screenshot/content.js` | ROI overlay, drag and Escape handling, ROI storage, preparation, PNG decoding, canvas crop, and page toasts. |
| `edge-roi-screenshot/shared.js` | Pure ROI validation, normalization, coordinate mapping, clipping, and timestamp filename helpers. It can be loaded by Node tests. |
| `edge-roi-screenshot/popup.html` | Popup structure and status/action elements. |
| `edge-roi-screenshot/popup.css` | Popup layout, status cards, buttons, and visual states. |
| `edge-roi-screenshot/popup.js` | Popup status loading, action messages, shortcut display, and error handling. |
| `edge-roi-screenshot/offscreen.html` | Minimal document used by the offscreen API. |
| `edge-roi-screenshot/offscreen.js` | Creates and revokes extension-origin Blob URLs. |
| `tests/roi.test.js` | Pure ROI and filename helper tests. |
| `tests/static.test.js` | Manifest references, permissions, documentation, UTF-8, and production static checks. |
| `tests/edge-e2e.cjs` | Real Microsoft Edge executable, isolated profile, popup, ROI, capture, download, and viewport E2E checks. |
| `README.md` | Public GitHub overview and installation guide. |
| `docs/MAINTENANCE.md` | This engineering reference. |

## 7. Local verification

### Unit and static tests

Run from the repository root:

```powershell
node --test tests/*.test.js
```

The current suite covers:

- Forward and reverse drags.
- Minimum-size selection rejection.
- Valid normalized ROI mapping at multiple image sizes.
- NaN, Infinity, negative, greater-than-one, zero-size, and out-of-bounds values.
- Timestamp filename format and millisecond uniqueness.
- Manifest JSON, file references, permissions, commands, and UTF-8 text.
- Absence of video-widget, playback-time, and player-specific production logic.

### JavaScript syntax checks

```powershell
node --check edge-roi-screenshot\background.js
node --check edge-roi-screenshot\content.js
node --check edge-roi-screenshot\popup.js
node --check edge-roi-screenshot\offscreen.js
node --check tests\edge-e2e.cjs
```

### Real Microsoft Edge E2E

Use the bundled Node runtime and Playwright package rather than `npx`:

```powershell
C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe tests\edge-e2e.cjs
```

The harness uses:

- Node: `C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe`
- Playwright: `C:\Users\debug\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules\playwright`
- Edge: `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`

The E2E test creates a temporary persistent Edge profile, local fixture page, temporary downloads directory, and `output/playwright/` diagnostics. On failure, retain the screenshot, console output, and trace for diagnosis. Do not use the user's existing Edge profile or account credentials.

The automated E2E flow covers extension loading, popup status, shortcut text, ROI selection, normalized ROI storage, PNG dimensions and known pixels, overlay cleanup, completed downloads, scrolling, viewport changes, repeated capture, capture failures, and lock recovery.

### Manual Microsoft Edge gates

Automation does not replace these checks:

- Edge shortcut registration and conflicts at `edge://extensions/shortcuts`.
- Coursera login, protected playback, and DRM behavior.
- Windows Downloads location and the final opened image.
- Display scaling, F11, player full-screen mode, and multiple-monitor behavior.

## 8. Troubleshooting

### Popup says that the page is unsupported

Check that the current tab is a normal web page rather than `edge://...`, `chrome://...`, an extension page, or another browser-internal view. Switch to an ordinary website and refresh the tab.

### Popup cannot find the extension script

After reloading an unpacked extension, already-open tabs still contain the old content-script state. Click **Reload** at `edge://extensions/`, then press `Ctrl+R` in the target web page and reopen the popup.

### Keyboard shortcut does nothing

1. Open `edge://extensions/shortcuts`.
2. Check whether `select-region` and `capture-region` have assigned shortcuts.
3. Resolve conflicts by assigning different shortcuts.
4. Reopen the popup and confirm that it displays the values currently registered by Edge.
5. Use the popup buttons as a fallback.

### Download remains `.crdownload` or asks for Keep

1. Confirm that the extension was reloaded after updating to version `0.1.2`.
2. Confirm that `manifest.json` still includes `downloads.ui` and `offscreen`.
3. Confirm that `offscreen.html` and `offscreen.js` are present in the unpacked extension folder.
4. In `edge://settings/downloads`, disable **Ask where to save each file before downloading** if direct saving is desired.
5. Check `edge://policy` for `DownloadRestrictions`, `ExemptFileTypeDownloadWarnings`, or `DownloadDirectory` policies.
6. If Edge or SmartScreen classifies the file as dangerous, uncommon, or blocked, browser policy can still require manual confirmation. The extension cannot override that policy.

The implementation uses an extension-origin Blob URL instead of passing the screenshot Data URL directly to `downloads.download`.

### ROI is shifted or has transparent edges

- Select the ROI again after changing browser zoom, F11, player full-screen mode, display scaling, or monitor.
- Confirm that the selected rectangle is not too close to the page boundary.
- Check the downloaded PNG dimensions and the crop rectangle in the E2E artifact.

### Coursera or another protected player is black

The extension captures rendered pixels from the visible tab and never accesses player internals. DRM or browser capture restrictions may produce black protected pixels. This is an expected manual acceptance boundary, not a reason to add video-widget logic.

## 9. Release checklist

- [ ] Update the version in `edge-roi-screenshot/manifest.json`.
- [ ] Confirm that README, popup behavior, output path, shortcut descriptions, and limitations agree.
- [ ] Run `node --test tests/*.test.js`.
- [ ] Run all `node --check` commands.
- [ ] Run `tests/edge-e2e.cjs` with the real Edge executable when the runtime is available.
- [ ] Confirm that PNG downloads finish as `complete` rather than remaining `.crdownload`.
- [ ] Manually check popup actions, shortcut registration, ordinary pages, Coursera/DRM behavior, Downloads behavior, zoom, F11, full-screen mode, and multiple monitors.
- [ ] Do not include `output/playwright/` artifacts, temporary profiles, account data, credentials, or captured course footage in the release.
- [ ] Run `git status --short` and review the complete staged file list before committing.

## 10. Explicitly unsupported directions

- Per-tab ROI profiles.
- Full-page scroll stitching.
- Reading or controlling video/player DOM, playback time, titles, or media metadata.
- DRM bypass or protected-pixel extraction.
- Automatic operation of the user's existing Edge profile or Coursera account.
- Dependence on Computer Use or the ChatGPT/Codex Chrome extension for Edge E2E.
