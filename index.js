"use strict";

// Official Node.js SDK for the Resize Relay API.
// Docs: https://www.resizerelay.com/api-docs
// Keys: https://www.resizerelay.com/dashboard/api-keys
//
// Zero runtime dependencies — uses the global fetch / FormData / Blob
// available in Node 18+.

const fs = require("fs");
const path = require("path");

const DEFAULT_BASE_URL = "https://www.resizerelay.com";

const MIME_BY_FORMAT = {
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  "image/jpeg": "image/jpeg",
  "image/png": "image/png",
  "image/webp": "image/webp",
};

const MIME_BY_EXT = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
};

/** Error thrown for any non-2xx API response. */
class ResizeRelayError extends Error {
  constructor(message, { status = null, requestId = null, retryAfter = null } = {}) {
    super(message);
    this.name = "ResizeRelayError";
    /** HTTP status code (e.g. 401, 429), or null for transport errors. */
    this.status = status;
    /** Server request id — include it when contacting support. */
    this.requestId = requestId;
    /** Seconds to wait before retrying (set on burst rate limits). */
    this.retryAfter = retryAfter;
  }
}

/**
 * Detect the image MIME type from magic bytes. The API rejects untyped
 * uploads, and sniffing beats trusting file extensions.
 */
function sniffImageType(bytes) {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return "image/gif";
  }
  // ISO-BMFF "ftyp" box with a HEIC/HEIF brand.
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (["heic", "heix", "hevc", "mif1", "msf1"].includes(brand)) return "image/heic";
  }
  return null;
}

async function toBlob(input) {
  if (typeof Blob !== "undefined" && input instanceof Blob) {
    if (input.type) return input;
    const bytes = new Uint8Array(await input.arrayBuffer());
    return new Blob([bytes], { type: sniffImageType(bytes) || "application/octet-stream" });
  }

  let bytes;
  let extType = null;
  if (typeof input === "string") {
    bytes = new Uint8Array(await fs.promises.readFile(input));
    extType = MIME_BY_EXT[path.extname(input).toLowerCase()] || null;
  } else if (typeof Buffer !== "undefined" && Buffer.isBuffer(input)) {
    bytes = new Uint8Array(input);
  } else if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else {
    throw new TypeError(
      "Unsupported input — pass a file path, Buffer, Uint8Array, ArrayBuffer, or Blob."
    );
  }

  const type = sniffImageType(bytes) || extType;
  if (!type) {
    throw new TypeError(
      "Could not detect the image type — input doesn't look like a JPEG, PNG, WebP, GIF, or HEIC."
    );
  }
  return new Blob([bytes], { type });
}

function headerInt(response, name) {
  const value = response.headers.get(name);
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

class ResizeRelay {
  /**
   * @param {string} apiKey  Your API key (create one at
   *                         https://www.resizerelay.com/dashboard/api-keys).
   * @param {{ baseUrl?: string, fetch?: typeof fetch }} [options]
   */
  constructor(apiKey, options = {}) {
    if (!apiKey || typeof apiKey !== "string") {
      throw new TypeError(
        "ResizeRelay: an API key is required. Create one at https://www.resizerelay.com/dashboard/api-keys"
      );
    }
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
    this._fetch = options.fetch || globalThis.fetch;
    if (!this._fetch) {
      throw new Error("ResizeRelay requires Node 18+ (no global fetch found).");
    }
  }

  /**
   * Resize an image to an exact file size and/or exact dimensions.
   *
   * @param {string|Buffer|Uint8Array|ArrayBuffer|Blob} input
   *   A file path or in-memory image bytes.
   * @param {object} [options]
   * @param {number} [options.targetKb]   Max output size in KB (e.g. 100).
   * @param {number} [options.targetMb]   Max output size in MB (overrides targetKb).
   * @param {number} [options.minKb]      Min output size in KB (compliance bands like 20–50 KB).
   * @param {number} [options.width]      Output width in px.
   * @param {number} [options.height]     Output height in px.
   * @param {"cover"|"inside"} [options.fit]
   *   "cover" crops (centered, saliency-aware) to exactly width×height;
   *   "inside" fits within width×height preserving aspect (default).
   * @param {"jpeg"|"png"|"webp"} [options.format]  Output format (default jpeg).
   * @param {number} [options.quality]    Encoder quality 0–1 (default 0.92).
   * @param {string} [options.filename]   Filename hint for the upload.
   * @returns {Promise<{buffer: Buffer, contentType: string, requestId: string|null,
   *   quota: {limit: number|null, used: number|null, remaining: number|null}}>}
   */
  async resize(input, options = {}) {
    const {
      targetKb,
      targetMb,
      minKb,
      width,
      height,
      fit,
      format,
      quality,
      filename,
    } = options;

    const form = new FormData();
    const blob = await toBlob(input);
    const name =
      filename || (typeof input === "string" ? path.basename(input) : "image");
    form.set("file", blob, name);

    if (targetMb != null) {
      form.set("targetValue", String(targetMb));
      form.set("targetUnit", "MB");
    } else if (targetKb != null) {
      form.set("targetValue", String(targetKb));
      form.set("targetUnit", "KB");
    }
    if (width != null) form.set("width", String(width));
    if (height != null) form.set("height", String(height));
    if (fit != null) {
      if (fit !== "cover" && fit !== "inside") {
        throw new TypeError('fit must be "cover" or "inside".');
      }
      form.set("fit", fit);
    }
    if (format != null) {
      const mime = MIME_BY_FORMAT[String(format).toLowerCase()];
      if (!mime) {
        throw new TypeError(`Unsupported format "${format}" — use "jpeg", "png", or "webp".`);
      }
      form.set("format", mime);
    }
    if (quality != null) form.set("quality", String(quality));
    if (minKb != null) form.set("minBytes", String(Math.round(minKb * 1000)));

    let response;
    try {
      response = await this._fetch(`${this.baseUrl}/api/v1/resize`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.apiKey}` },
        body: form,
      });
    } catch (cause) {
      throw new ResizeRelayError(`Network error calling Resize Relay: ${cause.message}`);
    }

    const requestId = response.headers.get("x-request-id");

    if (!response.ok) {
      let message = `Resize failed with HTTP ${response.status}.`;
      try {
        const data = await response.json();
        if (data && typeof data.error === "string") message = data.error;
      } catch {
        // Non-JSON error body — keep the generic message.
      }
      throw new ResizeRelayError(message, {
        status: response.status,
        requestId,
        retryAfter: headerInt(response, "retry-after"),
      });
    }

    const arrayBuffer = await response.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType: response.headers.get("content-type") || "application/octet-stream",
      requestId,
      quota: {
        limit: headerInt(response, "x-quota-limit"),
        used: headerInt(response, "x-quota-used"),
        remaining: headerInt(response, "x-quota-remaining"),
      },
    };
  }

  /**
   * Resize and write the result straight to disk.
   * Same options as {@link ResizeRelay#resize}.
   */
  async resizeToFile(input, outputPath, options = {}) {
    const result = await this.resize(input, options);
    await fs.promises.writeFile(outputPath, result.buffer);
    return result;
  }
}

module.exports = { ResizeRelay, ResizeRelayError };
module.exports.default = ResizeRelay;
