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
    OPENROUTER_API_KEY: "test-openrouter-key",
    GENERATION_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides
  };
}

test("OpenRouter config reports supported options without exposing the key", async () => {
  const response = await worker.fetch(makeRequest("/api/openrouter/config"), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.configured, true);
  assert.equal(data.model, "google/gemini-nano-banana-3");
  assert.deepEqual(data.resolutions, ["1K", "2K", "4K", "8K"]);
  assert.equal(data.transparentBackground, true);
  assert.equal(JSON.stringify(data).includes("test-openrouter-key"), false);
});

test("OpenRouter generation sends supported options through the Worker", async () => {
  let capturedUrl;
  let capturedOptions;
  globalThis.fetch = async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return new Response(JSON.stringify({
      data: [{ url: "https://storage.googleapis.com/generated/image.png" }],
      usage: { cost: 0.34 },
      expires_at: 1893456000
    }), { status: 200 });
  };

  const response = await worker.fetch(makeRequest("/api/openrouter/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "cf-connecting-ip": "203.0.113.10"
    },
    body: JSON.stringify({
      prompt: "A quiet garden",
      imageSize: "portrait",
      resolution: "8K",
      transparentBackground: true
    })
  }), makeEnv());
  const data = await response.json();
  const body = JSON.parse(capturedOptions.body);

  assert.equal(capturedUrl, "https://openrouter.ai/api/v1/images");
  assert.equal(capturedOptions.headers.Authorization, "Bearer test-openrouter-key");
  assert.equal(response.status, 200);
  assert.equal(body.model, "google/gemini-nano-banana-3");
  assert.equal(body.prompt, "A quiet garden");
  assert.equal(body.resolution, "8K");
  assert.equal(body.aspect_ratio, "9:16");
  assert.equal(body.background, "transparent");
  assert.equal(body.response_format, "url");
  assert.deepEqual(data, {
    imageUrl: "https://storage.googleapis.com/generated/image.png",
    model: "google/gemini-nano-banana-3",
    cost: 0.34,
    expiresAt: 1893456000
  });
});

test("OpenRouter generation rejects unsupported output resolutions", async () => {
  globalThis.fetch = async () => {
    throw new Error("upstream must not be called");
  };

  const response = await worker.fetch(makeRequest("/api/openrouter/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "cf-connecting-ip": "203.0.113.10"
    },
    body: JSON.stringify({
      prompt: "A quiet garden",
      imageSize: "square",
      resolution: "16K",
      transparentBackground: false
    })
  }), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 400);
  assert.equal(data.error, "Choose a supported output resolution.");
});
