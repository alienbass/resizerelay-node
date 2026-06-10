/**
 * Official Node.js SDK for the Resize Relay API.
 * Docs: https://www.resizerelay.com/api-docs
 */

/// <reference types="node" />

export type ResizeInput = string | Buffer | Uint8Array | ArrayBuffer | Blob;

export interface ResizeOptions {
  /** Max output size in KB (e.g. 100 → ≤100 KB). */
  targetKb?: number;
  /** Max output size in MB. Overrides targetKb when both are set. */
  targetMb?: number;
  /** Min output size in KB — for compliance bands like "20–50 KB". */
  minKb?: number;
  /** Output width in px. */
  width?: number;
  /** Output height in px. */
  height?: number;
  /**
   * "cover" crops (centered, saliency-aware) to exactly width×height;
   * "inside" fits within width×height preserving aspect ratio (default).
   */
  fit?: "cover" | "inside";
  /** Output format. Defaults to jpeg. */
  format?: "jpeg" | "png" | "webp";
  /** Encoder quality 0–1 (default 0.92). Ignored for png. */
  quality?: number;
  /** Filename hint sent with the upload. */
  filename?: string;
}

export interface QuotaInfo {
  /** Monthly quota for this key. */
  limit: number | null;
  /** Resizes used this month (including this call). */
  used: number | null;
  /** Resizes remaining this month. */
  remaining: number | null;
}

export interface ResizeResult {
  /** The resized image bytes. */
  buffer: Buffer;
  /** MIME type of the output (image/jpeg, image/png, image/webp). */
  contentType: string;
  /** Server request id — include it when contacting support. */
  requestId: string | null;
  /** Monthly quota status from the response headers. */
  quota: QuotaInfo;
}

export interface ClientOptions {
  /** Override the API origin (default https://www.resizerelay.com). */
  baseUrl?: string;
  /** Custom fetch implementation (default: global fetch, Node 18+). */
  fetch?: typeof fetch;
}

export declare class ResizeRelayError extends Error {
  name: "ResizeRelayError";
  /** HTTP status (401 invalid key, 429 rate/quota, 400 bad input…), or null. */
  status: number | null;
  /** Server request id for support. */
  requestId: string | null;
  /** Seconds to wait before retrying (set on burst rate limits). */
  retryAfter: number | null;
}

export declare class ResizeRelay {
  constructor(apiKey: string, options?: ClientOptions);
  /** Resize an image to an exact file size and/or exact dimensions. */
  resize(input: ResizeInput, options?: ResizeOptions): Promise<ResizeResult>;
  /** Resize and write the result to disk. */
  resizeToFile(
    input: ResizeInput,
    outputPath: string,
    options?: ResizeOptions
  ): Promise<ResizeResult>;
}

export default ResizeRelay;
