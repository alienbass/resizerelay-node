"use strict";

// Live smoke test against the production API.
// Usage: RESIZERELAY_API_KEY=rr_... npm test

const assert = require("assert");
const { ResizeRelay, ResizeRelayError } = require("..");

(async () => {
  const key = process.env.RESIZERELAY_API_KEY;
  if (!key) {
    console.error("Set RESIZERELAY_API_KEY to run the smoke test.");
    process.exit(1);
  }

  const client = new ResizeRelay(key, {
    baseUrl: process.env.RESIZERELAY_BASE_URL,
  });

  // Use the site's public sample image as input.
  const source = Buffer.from(
    await (await fetch("https://www.resizerelay.com/demo-watch.jpg")).arrayBuffer()
  );
  console.log(`source: ${source.length} bytes`);

  // Exact-dimension cover crop with a KB ceiling.
  const result = await client.resize(source, {
    targetKb: 30,
    width: 400,
    height: 400,
    fit: "cover",
    format: "jpeg",
  });

  assert.strictEqual(result.contentType, "image/jpeg", "output should be JPEG");
  assert.ok(result.buffer.length > 0, "output should not be empty");
  assert.ok(result.buffer.length <= 30 * 1000, "output should be ≤ 30 KB");
  assert.ok(result.requestId, "request id should be present");
  console.log(
    `ok: ${result.buffer.length} bytes ${result.contentType} (request ${result.requestId})`
  );
  console.log("quota:", result.quota);

  // Invalid-key path should throw a typed error.
  const bad = new ResizeRelay("rr_invalid_key_for_smoke_test", {
    baseUrl: process.env.RESIZERELAY_BASE_URL,
  });
  try {
    await bad.resize(source, { targetKb: 30 });
    assert.fail("invalid key should have thrown");
  } catch (error) {
    assert.ok(error instanceof ResizeRelayError, "should throw ResizeRelayError");
    assert.strictEqual(error.status, 401, "invalid key should be 401");
    console.log(`ok: invalid key rejected (${error.status} ${error.message})`);
  }

  console.log("smoke test passed");
})().catch((error) => {
  console.error("smoke test failed:", error);
  process.exit(1);
});
