const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const extensionRoot = path.join(__dirname, "..", "edge-roi-screenshot");
const read = (file) => fs.readFileSync(path.join(extensionRoot, file), "utf8");

test("manifest is valid and references existing extension files", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(new Set(manifest.permissions), new Set(["activeTab", "storage", "downloads", "downloads.ui", "offscreen"]));
  assert.equal(manifest.permissions.includes("tabs"), false);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.content_scripts[0].matches, ["<all_urls>"]);
  assert.equal(typeof manifest.action.default_popup, "string");

  for (const file of [
    manifest.background.service_worker,
    manifest.action.default_popup,
    "popup.css",
    "popup.js",
    "offscreen.html",
    "offscreen.js",
    ...manifest.content_scripts.flatMap((script) => script.js)
  ]) {
    assert.equal(fs.existsSync(path.join(extensionRoot, file)), true, `${file} is missing`);
  }
});

test("production code has no media-widget or playback-time dependency", () => {
  const production = ["shared.js", "content.js", "background.js"].map(read).join("\n");
  assert.doesNotMatch(production, /querySelector\s*\(\s*["']video["']\s*\)/i);
  assert.doesNotMatch(production, /currentTime/i);
  assert.doesNotMatch(production, /formatVideoTime/i);
  assert.match(production, /captureVisibleTab/);
  assert.match(production, /prepareCapture/);
  assert.match(production, /requestAnimationFrame/);
  assert.match(production, /captureInProgress\s*=\s*false/);
  assert.match(production, /popupCaptureRegion/);
  assert.match(production, /popupGetStatus/);
  assert.match(production, /setUiOptions/);
});

test("README documents the generic viewport model and limitations", () => {
  const readme = read("README.md");
  assert.match(readme, /capture_YYYYMMDD_HHMMSS_mmm\.png/);
  assert.match(readme, /currently visible viewport/i);
  assert.match(readme, /does not scroll and stitch/i);
  assert.match(readme, /does not bypass DRM/i);
  assert.match(readme, /does not query or control video elements/i);
  assert.match(readme, /hides the Edge download UI/i);
  assert.match(readme, /popup|menu/i);
  assert.doesNotMatch(readme, /\?\?/);
});

test("extension text files decode as UTF-8 without replacement or ?? corruption", () => {
  const files = fs.readdirSync(extensionRoot).filter((file) => /\.(js|json|md)$/.test(file));
  for (const file of files) {
    const bytes = fs.readFileSync(path.join(extensionRoot, file));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    assert.equal(Buffer.from(text, "utf8").equals(bytes), true, `${file} is not UTF-8`);
    assert.equal(text.includes("??"), false, `${file} contains replacement corruption`);
  }
});
