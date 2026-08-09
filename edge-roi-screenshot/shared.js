(function attachRoiScreenshotUtils(globalObject) {
  "use strict";

  const RATIO_FIELDS = ["xRatio", "yRatio", "widthRatio", "heightRatio"];

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function invalid(error) {
    return { ok: false, error };
  }

  function validateNormalizedRoi(region) {
    if (!region || typeof region !== "object") {
      return invalid("No screenshot region is saved.");
    }

    for (const field of RATIO_FIELDS) {
      if (typeof region[field] !== "number" || !Number.isFinite(region[field])) {
        return invalid(`Invalid ROI value: ${field}.`);
      }
      if (region[field] < 0 || region[field] > 1) {
        return invalid(`ROI value is outside the 0-1 range: ${field}.`);
      }
    }

    if (region.widthRatio <= 0 || region.heightRatio <= 0) {
      return invalid("Screenshot region must have a non-zero size.");
    }

    return {
      ok: true,
      region: {
        xRatio: region.xRatio,
        yRatio: region.yRatio,
        widthRatio: region.widthRatio,
        heightRatio: region.heightRatio
      }
    };
  }

  function normalizedRoiFromPoints(startX, startY, endX, endY, viewportWidth, viewportHeight, minimumSize = 10) {
    const values = [startX, startY, endX, endY, viewportWidth, viewportHeight, minimumSize];
    if (values.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
      return invalid("Selection coordinates must be finite numbers.");
    }
    if (viewportWidth <= 0 || viewportHeight <= 0 || minimumSize < 0) {
      return invalid("Viewport dimensions are invalid.");
    }

    const x1 = clamp(Math.min(startX, endX), 0, viewportWidth);
    const y1 = clamp(Math.min(startY, endY), 0, viewportHeight);
    const x2 = clamp(Math.max(startX, endX), 0, viewportWidth);
    const y2 = clamp(Math.max(startY, endY), 0, viewportHeight);
    const width = x2 - x1;
    const height = y2 - y1;

    if (width < minimumSize || height < minimumSize) {
      return invalid("Selection is too small.");
    }

    return {
      ok: true,
      region: {
        xRatio: x1 / viewportWidth,
        yRatio: y1 / viewportHeight,
        widthRatio: width / viewportWidth,
        heightRatio: height / viewportHeight
      }
    };
  }

  function mapNormalizedRoiToImage(region, imageWidth, imageHeight) {
    if (typeof imageWidth !== "number" || !Number.isFinite(imageWidth) || imageWidth <= 0 ||
        typeof imageHeight !== "number" || !Number.isFinite(imageHeight) || imageHeight <= 0) {
      return invalid("Screenshot image dimensions are invalid.");
    }

    const validation = validateNormalizedRoi(region);
    if (!validation.ok) {
      return validation;
    }

    const { xRatio, yRatio, widthRatio, heightRatio } = validation.region;
    const sx = clamp(Math.round(xRatio * imageWidth), 0, imageWidth);
    const sy = clamp(Math.round(yRatio * imageHeight), 0, imageHeight);
    const right = clamp(Math.round((xRatio + widthRatio) * imageWidth), sx, imageWidth);
    const bottom = clamp(Math.round((yRatio + heightRatio) * imageHeight), sy, imageHeight);
    const sw = right - sx;
    const sh = bottom - sy;

    if (sw <= 0 || sh <= 0) {
      return invalid("Screenshot region is outside the image bounds.");
    }

    return { ok: true, rect: { sx, sy, sw, sh } };
  }

  function formatCaptureTimestamp(date = new Date()) {
    if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
      throw new RangeError("Capture timestamp must be a valid Date.");
    }

    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
      "_",
      String(date.getHours()).padStart(2, "0"),
      String(date.getMinutes()).padStart(2, "0"),
      String(date.getSeconds()).padStart(2, "0"),
      "_",
      String(date.getMilliseconds()).padStart(3, "0")
    ].join("");
  }

  function buildCaptureFilename(date = new Date()) {
    return `ROI-Screenshots/capture_${formatCaptureTimestamp(date)}.png`;
  }

  const api = {
    buildCaptureFilename,
    clamp,
    formatCaptureTimestamp,
    mapNormalizedRoiToImage,
    normalizedRoiFromPoints,
    validateNormalizedRoi
  };

  globalObject.RoiScreenshotUtils = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
