const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { createRequire } = require("node:module");
const zlib = require("node:zlib");

const repositoryRoot = path.join(__dirname, "..");
const extensionPath = path.join(repositoryRoot, "edge-roi-screenshot");
const edgePath = process.env.EDGE_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const playwrightPackage = process.env.PLAYWRIGHT_PACKAGE || "C:\\Users\\debug\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\node\\node_modules\\playwright";
const requirePlaywright = createRequire(path.join(playwrightPackage, "package.json"));
const { chromium } = requirePlaywright("playwright");

const fixtureHtml = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <title>ROI fixture</title>
    <style>
      html, body { margin: 0; min-height: 1800px; background: #f7f7f8; }
      #fixture { position: relative; width: 100%; height: 1800px; }
      .block { position: absolute; left: 80px; width: 300px; height: 300px; }
      #red { top: 80px; background: rgb(220, 35, 35); }
      #green { top: 900px; background: rgb(30, 180, 80); }
      .marker { position: absolute; left: 420px; font: 20px system-ui, sans-serif; color: #202124; }
      #red-marker { top: 100px; }
      #green-marker { top: 920px; }
    </style>
  </head>
  <body>
    <main id="fixture">
      <div id="red" class="block" aria-label="red known color block"></div>
      <div id="green" class="block" aria-label="green known color block"></div>
      <div id="red-marker" class="marker">RED ROI FIXTURE</div>
      <div id="green-marker" class="marker">GREEN ROI FIXTURE</div>
    </main>
  </body>
</html>`;

function assertFileExists(file, label) {
  assert.equal(fs.existsSync(file), true, `${label}: ${file}`);
}

async function waitFor(predicate, timeoutMs = 12000, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error("Timed out waiting for expected E2E state.");
}

function listPngFiles(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return listPngFiles(file);
    }
    const header = Buffer.alloc(8);
    let handle;
    try {
      handle = fs.openSync(file, "r");
      fs.readSync(handle, header, 0, header.length, 0);
    } finally {
      if (handle !== undefined) {
        fs.closeSync(handle);
      }
    }
    const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    return header.equals(pngSignature) ? [file] : [];
  });
}

function readPng(file) {
  const bytes = fs.readFileSync(file);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(bytes.subarray(0, 8).equals(signature), true, "download is not a PNG");

  let offset = 8;
  let width;
  let height;
  const imageData = [];
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const chunk = bytes.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === "IHDR") {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      assert.equal(chunk[8], 8, "expected 8-bit PNG");
      assert.equal(chunk[9], 6, "expected RGBA PNG");
    } else if (type === "IDAT") {
      imageData.push(chunk);
    } else if (type === "IEND") {
      break;
    }
  }

  const compressed = Buffer.concat(imageData);
  const inflated = zlib.inflateSync(compressed);
  const rowBytes = width * 4;
  const pixels = Buffer.alloc(height * rowBytes);
  let sourceOffset = 0;

  const paeth = (left, above, upperLeft) => {
    const estimate = left + above - upperLeft;
    const leftDistance = Math.abs(estimate - left);
    const aboveDistance = Math.abs(estimate - above);
    const upperLeftDistance = Math.abs(estimate - upperLeft);
    if (leftDistance <= aboveDistance && leftDistance <= upperLeftDistance) return left;
    if (aboveDistance <= upperLeftDistance) return above;
    return upperLeft;
  };

  for (let y = 0; y < height; y += 1) {
    const filter = inflated[sourceOffset++];
    const rowStart = y * rowBytes;
    const previousStart = (y - 1) * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const raw = inflated[sourceOffset++];
      const left = x >= 4 ? pixels[rowStart + x - 4] : 0;
      const above = y > 0 ? pixels[previousStart + x] : 0;
      const upperLeft = y > 0 && x >= 4 ? pixels[previousStart + x - 4] : 0;
      let value = raw;
      if (filter === 1) value = (raw + left) & 255;
      if (filter === 2) value = (raw + above) & 255;
      if (filter === 3) value = (raw + Math.floor((left + above) / 2)) & 255;
      if (filter === 4) value = (raw + paeth(left, above, upperLeft)) & 255;
      assert.ok(filter >= 0 && filter <= 4, `unsupported PNG filter ${filter}`);
      pixels[rowStart + x] = value;
    }
  }

  return {
    width,
    height,
    pixel(x, y) {
      assert.ok(x >= 0 && x < width && y >= 0 && y < height, "pixel is outside PNG");
      const index = y * rowBytes + x * 4;
      return [...pixels.subarray(index, index + 4)];
    }
  };
}

async function main() {
  assertFileExists(edgePath, "Microsoft Edge executable");
  assertFileExists(path.join(playwrightPackage, "package.json"), "bundled Playwright package");
  assertFileExists(path.join(extensionPath, "manifest.json"), "extension manifest");

  const artifactRoot = path.join(repositoryRoot, "output", "playwright", `edge-roi-${Date.now()}`);
  const profilePath = path.join(artifactRoot, "profile");
  const downloadsPath = path.join(artifactRoot, "downloads");
  const runtimeExtensionPath = path.join(artifactRoot, "extension");
  fs.mkdirSync(downloadsPath, { recursive: true });
  fs.mkdirSync(runtimeExtensionPath, { recursive: true });
  for (const file of fs.readdirSync(extensionPath)) {
    fs.copyFileSync(path.join(extensionPath, file), path.join(runtimeExtensionPath, file));
  }
  const runtimeManifestPath = path.join(runtimeExtensionPath, "manifest.json");
  const runtimeManifest = JSON.parse(fs.readFileSync(runtimeManifestPath, "utf8"));
  runtimeManifest.host_permissions = ["<all_urls>"];
  fs.writeFileSync(runtimeManifestPath, `${JSON.stringify(runtimeManifest, null, 2)}\n`, "utf8");

  const logs = [];
  let server;
  let context;
  let page;
  let traceStopped = false;
  let passed = false;

  try {
    server = http.createServer((request, response) => {
      if (request.url === "/" || request.url === "/fixture.html") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(fixtureHtml);
        return;
      }
      response.writeHead(404);
      response.end();
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    context = await chromium.launchPersistentContext(profilePath, {
      executablePath: edgePath,
      headless: false,
      viewport: { width: 1000, height: 700 },
      acceptDownloads: true,
      downloadsPath,
      args: [
        `--disable-extensions-except=${runtimeExtensionPath}`,
        `--load-extension=${runtimeExtensionPath}`
      ]
    });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    context.on("console", (message) => logs.push(`context console: ${message.type()} ${message.text()}`));

    page = context.pages()[0] || await context.newPage();
    page.on("console", (message) => logs.push(`page console: ${message.type()} ${message.text()}`));
    page.on("pageerror", (error) => logs.push(`page error: ${error.stack || error}`));
    await page.goto(`http://127.0.0.1:${port}/fixture.html`, { waitUntil: "load" });

    let serviceWorker = context.serviceWorkers()[0];
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent("serviceworker", { timeout: 12000 });
    }
    logs.push(`extension service worker: ${serviceWorker.url()}`);
    assert.match(serviceWorker.url(), /^chrome-extension:\/\//);

    const extensionId = new URL(serviceWorker.url()).hostname;
    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: "load" });
    await popupPage.locator("h1").waitFor();
    assert.equal(await popupPage.locator("#select-button").count(), 1);
    assert.equal(await popupPage.locator("#capture-button").count(), 1);
    await popupPage.locator("#shortcuts").waitFor();
    assert.match(await popupPage.locator("#shortcuts").innerText(), /選取：/);
    assert.match(await popupPage.locator("#shortcuts").innerText(), /擷取：/);
    await popupPage.close();
    await page.bringToFront();

    const callBackground = async () => serviceWorker.evaluate(() => {
      if (typeof globalThis.roiScreenshotTestCapture !== "function") {
        throw new Error("ROI capture test entry point is unavailable.");
      }
      return globalThis.roiScreenshotTestCapture();
    });
    const sendToPage = async (message) => serviceWorker.evaluate(async (payload) => {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tabs[0] || typeof tabs[0].id !== "number") {
        throw new Error("No active fixture tab.");
      }
      return chrome.tabs.sendMessage(tabs[0].id, payload);
    }, message);
    const readRegion = async () => serviceWorker.evaluate(() => chrome.storage.local.get("roiScreenshotRegion"));
    const readDownload = async (downloadId) => serviceWorker.evaluate((id) => chrome.downloads.search({ id }), downloadId);
    const waitForDownload = async (downloadId) => waitFor(async () => {
      const downloads = await readDownload(downloadId);
      return downloads[0]?.state === "complete" ? downloads[0] : false;
    });

    await serviceWorker.evaluate(() => chrome.storage.local.clear());
    const noRegion = await callBackground();
    assert.equal(noRegion.ok, false, "capture without ROI must not call captureVisibleTab");
    assert.match(noRegion.error, /region|screenshot|select/i);

    const selectBlock = async (id) => {
      await sendToPage({ type: "selectRegion" });
      const box = await page.locator(`#${id}`).boundingBox();
      assert.ok(box, `${id} should be visible for ROI selection`);
      const left = Math.max(2, box.x + 20);
      const top = Math.max(2, box.y + 20);
      const right = Math.min((await page.evaluate(() => innerWidth)) - 2, box.x + box.width - 20);
      const bottom = Math.min((await page.evaluate(() => innerHeight)) - 2, box.y + box.height - 20);
      await page.mouse.move(left, top);
      await page.mouse.down();
      await page.mouse.move(right, bottom, { steps: 4 });
      await page.mouse.up();
      return { left, top, right, bottom };
    };

    const redSelection = await selectBlock("red");
    const redRegion = await waitFor(async () => {
      const value = await readRegion();
      return value.roiScreenshotRegion;
    });
    const redViewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    assert.ok(Math.abs(redRegion.xRatio - redSelection.left / redViewport.width) < 0.002);
    assert.ok(Math.abs(redRegion.widthRatio - (redSelection.right - redSelection.left) / redViewport.width) < 0.002);
    assert.ok(Math.abs(redRegion.heightRatio - (redSelection.bottom - redSelection.top) / redViewport.height) < 0.002);

    await sendToPage({ type: "selectRegion" });
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("text=Drag to select a screenshot region.").count(), 0);
    await sendToPage({ type: "selectRegion" });
    await page.mouse.move(redSelection.left, redSelection.top);
    await page.mouse.down();
    await page.mouse.move(redSelection.left + 5, redSelection.top + 5);
    await page.mouse.up();
    await waitFor(() => page.locator("text=Selection is too small.").count());
    assert.deepEqual(await readRegion(), { roiScreenshotRegion: redRegion });

    const beforeRed = listPngFiles(downloadsPath);
    const [redCapture, duplicateCapture] = await Promise.all([callBackground(), callBackground()]);
    assert.equal(redCapture.ok || duplicateCapture.ok, true);
    assert.equal(redCapture.ok && duplicateCapture.ok, false, "capture lock should reject the concurrent request");
    const successfulRedCapture = redCapture.ok ? redCapture : duplicateCapture;
    assert.match(successfulRedCapture.filename, /^ROI-Screenshots\/capture_\d{8}_\d{6}_\d{3}\.png$/);
    await waitForDownload(successfulRedCapture.downloadId);
    await waitFor(() => listPngFiles(downloadsPath).length > beforeRed.length);
    const redPng = readPng(listPngFiles(downloadsPath).sort()[listPngFiles(downloadsPath).length - 1]);
    assert.ok(redPng.width > 0 && redPng.height > 0);
    const redPixel = redPng.pixel(Math.floor(redPng.width / 2), Math.floor(redPng.height / 2));
    assert.ok(redPixel[0] > 170 && redPixel[1] < 90 && redPixel[2] < 90, `unexpected red pixel ${redPixel}`);
    assert.equal(await page.locator("text=Drag to select a screenshot region.").count(), 0);

    await page.evaluate(() => window.scrollTo(0, 700));
    await page.waitForTimeout(100);
    const greenSelection = await selectBlock("green");
    const greenRegion = await waitFor(async () => {
      const value = await readRegion();
      return value.roiScreenshotRegion;
    });
    assert.ok(greenRegion.yRatio > 0);
    const beforeGreen = listPngFiles(downloadsPath);
    const greenCapture = await callBackground();
    assert.equal(greenCapture.ok, true);
    await waitForDownload(greenCapture.downloadId);
    const greenPngPath = await waitFor(() => listPngFiles(downloadsPath).find((file) => !beforeGreen.includes(file)));
    const greenPng = readPng(greenPngPath);
    const greenPixel = greenPng.pixel(Math.floor(greenPng.width / 2), Math.floor(greenPng.height / 2));
    assert.ok(greenPixel[1] > 130 && greenPixel[0] < 90 && greenPixel[2] < 130, `unexpected green pixel ${greenPixel}`);

    await page.setViewportSize({ width: 900, height: 600 });
    await page.waitForTimeout(100);
    await page.keyboard.press("Control+0");
    await page.waitForTimeout(100);
    const zoomSelection = await selectBlock("green");
    assert.ok(zoomSelection.right > zoomSelection.left && zoomSelection.bottom > zoomSelection.top);
    const beforeViewportChange = listPngFiles(downloadsPath);
    const viewportCapture = await callBackground();
    assert.equal(viewportCapture.ok, true);
    await waitForDownload(viewportCapture.downloadId);
    const viewportPngPath = await waitFor(() => listPngFiles(downloadsPath).find((file) => !beforeViewportChange.includes(file)));
    const viewportPng = readPng(viewportPngPath);
    const viewportPixel = viewportPng.pixel(Math.floor(viewportPng.width / 2), Math.floor(viewportPng.height / 2));
    assert.ok(viewportPixel[1] > 130 && viewportPixel[0] < 90 && viewportPixel[2] < 130, `unexpected resized green pixel ${viewportPixel}`);

    assert.match(viewportCapture.filename, /^ROI-Screenshots\/capture_\d{8}_\d{6}_\d{3}\.png$/);
    await context.tracing.stop({ path: path.join(artifactRoot, "trace.zip") });
    traceStopped = true;
    fs.writeFileSync(path.join(artifactRoot, "console.log"), `${logs.join("\n")}\n`, "utf8");
    passed = true;
    console.log(JSON.stringify({ ok: true, artifactRoot, downloads: listPngFiles(downloadsPath).length }));
  } catch (error) {
    if (page) {
      try {
        await page.screenshot({ path: path.join(artifactRoot, "failure.png"), fullPage: false });
      } catch (screenshotError) {
        logs.push(`failure screenshot error: ${screenshotError}`);
      }
    }
    fs.mkdirSync(artifactRoot, { recursive: true });
    fs.writeFileSync(path.join(artifactRoot, "console.log"), `${logs.join("\n")}\n${error.stack || error}\n`, "utf8");
    console.error(`E2E failed. Diagnostics retained at ${artifactRoot}`);
    throw error;
  } finally {
    if (context) {
      if (!traceStopped) {
        try {
          await context.tracing.stop({ path: path.join(artifactRoot, "trace.zip") });
        } catch (traceError) {
          logs.push(`trace error: ${traceError}`);
        }
      }
      await context.close();
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (passed) {
      fs.rmSync(profilePath, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
