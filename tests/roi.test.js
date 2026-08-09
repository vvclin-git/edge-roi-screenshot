const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildCaptureFilename,
  mapNormalizedRoiToImage,
  normalizedRoiFromPoints,
  validateNormalizedRoi
} = require("../edge-roi-screenshot/shared.js");

test("forward and reverse drags create the same normalized ROI", () => {
  const forward = normalizedRoiFromPoints(100, 80, 500, 380, 1000, 800);
  const reverse = normalizedRoiFromPoints(500, 380, 100, 80, 1000, 800);

  assert.equal(forward.ok, true);
  assert.deepEqual(reverse, forward);
});

test("a selection smaller than the minimum is rejected", () => {
  const result = normalizedRoiFromPoints(100, 100, 107, 120, 1000, 800, 10);

  assert.equal(result.ok, false);
  assert.match(result.error, /too small/i);
});

test("valid normalized ROI maps to image pixels at multiple scales", () => {
  const region = { xRatio: 0.1, yRatio: 0.2, widthRatio: 0.3, heightRatio: 0.25 };

  for (const [width, height, expected] of [
    [800, 600, { sx: 80, sy: 120, sw: 240, sh: 150 }],
    [1000, 750, { sx: 100, sy: 150, sw: 300, sh: 188 }],
    [1250, 937, { sx: 125, sy: 187, sw: 375, sh: 235 }]
  ]) {
    const result = mapNormalizedRoiToImage(region, width, height);
    assert.equal(result.ok, true);
    assert.deepEqual(result.rect, expected);
    assert.ok(result.rect.sx + result.rect.sw <= width);
    assert.ok(result.rect.sy + result.rect.sh <= height);
  }
});

test("invalid values are rejected and out-of-bounds extents are clipped", () => {
  for (const invalid of [
    { xRatio: -0.1, yRatio: 0, widthRatio: 0.2, heightRatio: 0.2 },
    { xRatio: 0, yRatio: 0, widthRatio: 0, heightRatio: 0.2 },
    { xRatio: 0, yRatio: 0, widthRatio: Number.NaN, heightRatio: 0.2 },
    { xRatio: 0, yRatio: 0, widthRatio: Number.POSITIVE_INFINITY, heightRatio: 0.2 },
    { xRatio: 0, yRatio: 0, widthRatio: 1.1, heightRatio: 0.2 }
  ]) {
    assert.equal(validateNormalizedRoi(invalid).ok, false);
  }

  const clipped = mapNormalizedRoiToImage(
    { xRatio: 0.8, yRatio: 0.75, widthRatio: 0.5, heightRatio: 0.5 },
    1000,
    800
  );
  assert.deepEqual(clipped, { ok: true, rect: { sx: 800, sy: 600, sw: 200, sh: 200 } });
});

test("millisecond timestamps produce the required unique filename shape", () => {
  const first = buildCaptureFilename(new Date(2026, 7, 8, 12, 23, 0, 4));
  const second = buildCaptureFilename(new Date(2026, 7, 8, 12, 23, 0, 5));

  assert.match(first, /^ROI-Screenshots\/capture_20260808_122300_004\.png$/);
  assert.match(second, /^ROI-Screenshots\/capture_20260808_122300_005\.png$/);
  assert.notEqual(first, second);
});
