import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import worker from "../src/index.mjs";

const originalFetch = globalThis.fetch;
const allowedOrigin = "https://rootakess.github.io";

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function makeRequest(path, { method = "GET", headers = {}, body } = {}) {
  return new Request(`https://worker.example${path}`, {
    method,
    headers: { Origin: allowedOrigin, ...headers },
    body
  });
}

function makeEnv(overrides = {}) {
  return {
    ALLOWED_ORIGIN: allowedOrigin,
    GLM_API_KEY: "test-glm-key",
    GENERATION_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides
  };
}

test("GLM config reports key presence without exposing the key", async () => {
  const response = await worker.fetch(makeRequest("/api/glm/config"), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.configured, true);
  assert.equal(data.model, "glm-image");
  assert.equal(data.priceCny, 0.1);
  assert.equal(JSON.stringify(data).includes("test-glm-key"), false);
});

test("GLM generation sends the selected size through the Worker and returns its secure URL", async () => {
  let capturedUrl;
  let capturedOptions;
  globalThis.fetch = async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return new Response(JSON.stringify({
      data: [{ url: "https://cdn.bigmodel.cn/generated.png" }]
    }), { status: 200 });
  };

  const response = await worker.fetch(makeRequest("/api/glm/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "cf-connecting-ip": "203.0.113.10"
    },
    body: JSON.stringify({ prompt: "A quiet garden", imageSize: "landscape" })
  }), makeEnv());
  const data = await response.json();
  const body = JSON.parse(capturedOptions.body);

  assert.equal(capturedUrl, "https://open.bigmodel.cn/api/paas/v4/images/generations");
  assert.equal(capturedOptions.headers.Authorization, "Bearer test-glm-key");
  assert.equal(response.status, 200);
  assert.equal(body.model, "glm-image");
  assert.equal(body.prompt, "A quiet garden");
  assert.equal(body.size, "1568x1056");
  assert.equal(body.quality, "hd");
  assert.equal(body.watermark_enabled, true);
  assert.deepEqual(data, { imageUrl: "https://cdn.bigmodel.cn/generated.png" });
});

test("GLM generation rejects unsupported shapes without calling the upstream API", async () => {
  globalThis.fetch = async () => {
    throw new Error("upstream must not be called");
  };

  const response = await worker.fetch(makeRequest("/api/glm/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "cf-connecting-ip": "203.0.113.10"
    },
    body: JSON.stringify({ prompt: "A quiet garden", imageSize: "panorama" })
  }), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 400);
  assert.equal(data.error, "Choose a supported image shape.");
});
