"use strict";

const { normalizeMaxWidth } = require("../domain/export-profile");
const { DOCUMENT_CONTEXT_CHANGED_MESSAGE } = require("../domain/recording-context");
const STANDARD_SRGB_PROFILE = "sRGB IEC61966-2.1";

function assertEightBitCaptureDocument(photoshop, source) {
  const depth = source && source.bitsPerChannel;
  if (depth == null || depth !== photoshop.constants.BitsPerChannelType.EIGHT) {
    throw new Error("延时录制仅支持 8 位/通道的 PSD 或 PSB 文档。");
  }
}

async function captureCompositeForFrameRead(photoshop, executionContext, descriptor) {
  const imaging = photoshop.imaging;
  let imageObj = null;
  let captureStage = "getPixels";

  try {
    if (executionContext && executionContext.reportProgress) {
      executionContext.reportProgress({
        commandName: "正在读取文档像素",
      });
    }

    const getPixelsStartedAtMs = nowMs();
    const active = photoshop.app.activeDocument;
    const source = active && active.id === descriptor.documentID ? active :
      Array.from(photoshop.app.documents).find(doc => doc.id === descriptor.documentID);
    if (!source) throw new Error(DOCUMENT_CONTEXT_CHANGED_MESSAGE);
    if (!descriptor.manualStep) {
      captureStage = "document-depth";
      assertEightBitCaptureDocument(photoshop, source);
      captureStage = "getPixels";
    } else if (source.bitsPerChannel === photoshop.constants.BitsPerChannelType.THIRTYTWO) {
      captureStage = "document-depth";
      throw new Error("手动采样仅支持 8 位或 16 位/通道的画稿。");
    }
    const options = createFrameCapturePixelOptions(descriptor, source);
    if (source.mode !== photoshop.constants.DocumentMode.RGB ||
        source.colorProfileType === photoshop.constants.ColorProfileType.NONE) {
      options.colorProfile = STANDARD_SRGB_PROFILE;
    }
    imageObj = await imaging.getPixels(options);
    const getPixelsMs = elapsedMsSince(getPixelsStartedAtMs);
    const imageData = imageObj.imageData;
    // Validate before getData: reading an
    // unsupported CMYK buffer can crash Photoshop before JS can catch an error.
    captureStage = "validate-image-data";
    assertFrameCaptureImageData(imageData, descriptor.manualStep);
    if (!imageData.colorProfile || (options.colorProfile && imageData.colorProfile !== options.colorProfile)) {
      throw new Error("Photoshop 未返回预期的 RGB 色彩配置。");
    }
    const getDataStartedAtMs = nowMs();
    captureStage = "getData";
    const sourcePixelData = await imageData.getData({ chunky: true, fullRange: false });
    const getDataMs = elapsedMsSince(getDataStartedAtMs);
    // Own the returned bytes before disposing the host handle. Quantized
    // steps already have a tightly packed JS buffer and need no extra copy.
    captureStage = "copy-pixels";
    const copyStartedAtMs = nowMs();
    const arrayBuffer = imageData.componentSize === 16 ?
      quantizeStepPixels(sourcePixelData).buffer : copyPixelDataToArrayBuffer(sourcePixelData);
    return {
      arrayBuffer,
      timings: { getPixelsMs, getDataMs, copyMs: elapsedMsSince(copyStartedAtMs) },
      metadata: {
        capturedAt: new Date().toISOString(),
        width: imageData.width,
        height: imageData.height,
        components: imageData.components,
        componentSize: 8,
        pixelFormat: imageData.pixelFormat,
        colorSpace: imageData.colorSpace || "",
        colorProfile: imageData.colorProfile,
        sourceDocumentPath: options.colorProfile ? "" : descriptor.documentPath || "",
        hasAlpha: Boolean(imageData.hasAlpha),
        byteLength: arrayBuffer.byteLength,
        captureTargetWidth: getFrameCaptureTargetWidth(descriptor),
        boundsJson: serializeSourceBounds(imageObj.sourceBounds),
      },
    };
  } catch (error) {
    const captureError = error && typeof error === "object" ? error : new Error(String(error));
    captureError.okRecordCaptureStage = captureStage;
    throw captureError;
  } finally {
    if (imageObj && imageObj.imageData) {
      imageObj.imageData.dispose();
    }
  }
}

function createFrameCapturePixelOptions(descriptor, source) {
  const maxEdge = getFrameCaptureTargetWidth(descriptor);
  const documentID = Number(descriptor && descriptor.documentID);
  // Convert the returned snapshot only; never change the source document mode.
  // PS 25.12 fails when directly converting layered 16-bit composites to 8-bit
  // with alpha. Read at source depth and quantize only manual 16-bit PNG steps.
  // Keep the alpha channel intact.
  const options = { colorSpace: "RGB", componentSize: -1 };
  if (documentID > 0) {
    options.documentID = documentID;
  }
  if (maxEdge > 0) {
    const { width, height } = source;
    if (Math.max(width, height) > maxEdge) {
      options.targetSize = width >= height ? { width: maxEdge } : { height: maxEdge };
    }
  }
  return options;
}

function assertFrameCaptureImageData(imageData, manualStep) {
  const rgbFormat = (imageData.pixelFormat === "RGB" && imageData.components === 3) ||
    (imageData.pixelFormat === "RGBA" && imageData.components === 4);
  const supportedDepth = imageData.componentSize === 8 || (manualStep && imageData.componentSize === 16);
  if (imageData.colorSpace !== "RGB" || !supportedDepth || !rgbFormat) {
    const format = JSON.stringify({
      colorSpace: imageData.colorSpace,
      pixelFormat: imageData.pixelFormat,
      components: imageData.components,
      componentSize: imageData.componentSize,
    });
    const expected = manualStep ? "步骤图所需的 8/16 位 RGB" : "录制所需的 8 位 RGB";
    throw new Error(`Photoshop 未返回${expected} 像素：${format}`);
  }
}

function quantizeStepPixels(source) {
  // getData(fullRange:false) uses Photoshop's 0..32768 range for 16-bit color
  // and alpha. Add half the divisor before shifting to round to nearest.
  const pixels = new Uint8Array(source.length);
  for (let index = 0; index < source.length; index += 1) {
    pixels[index] = Math.min(255, (source[index] * 255 + 16384) >>> 15);
  }
  return pixels;
}

function getFrameCaptureTargetWidth(descriptor) {
  const limit = Number(descriptor && descriptor.targetWidth);
  return Number.isFinite(limit) && limit > 0 ? normalizeMaxWidth(limit) : 0;
}

function copyPixelDataToArrayBuffer(pixelData) {
  let source = null;

  if (pixelData instanceof ArrayBuffer) {
    source = new Uint8Array(pixelData);
  } else if (ArrayBuffer.isView(pixelData)) {
    source = new Uint8Array(pixelData.buffer, pixelData.byteOffset, pixelData.byteLength);
  } else {
    throw new Error("Unsupported pixel buffer type from imaging.getPixels()");
  }

  const copy = new Uint8Array(source.byteLength);
  copy.set(source);
  return copy.buffer;
}

function serializeSourceBounds(bounds) {
  if (!bounds) {
    return "";
  }

  const right = bounds.right !== undefined ? bounds.right : bounds.left + bounds.width;
  const bottom = bounds.bottom !== undefined ? bounds.bottom : bounds.top + bounds.height;
  return JSON.stringify({
    left: bounds.left,
    top: bounds.top,
    right,
    bottom,
  });
}

function nowMs() {
  if (typeof performance !== "undefined" && performance && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function elapsedMsSince(startMs) {
  return roundMilliseconds(nowMs() - startMs);
}

function roundMilliseconds(value) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.round(value * 100) / 100);
}

module.exports = {
  assertEightBitCaptureDocument,
  captureCompositeForFrameRead,
  createFrameCapturePixelOptions,
  quantizeStepPixels,
  nowMs,
  elapsedMsSince,
  roundMilliseconds,
};
