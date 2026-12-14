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
    DEEPAI_API_KEY: "test-deepai-key",
    GENERATION_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides
  };
}

test("DeepAI config reports key presence without exposing the key", async () => {
  const response = await worker.fetch(makeRequest("/api/deepai/config"), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.configured, true);
  assert.equal(data.model, "text2img");
  assert.equal(JSON.stringify(data).includes("test-deepai-key"), false);
});

test("DeepAI generation forwards the selected shape and mode through the Worker", async () => {
  let capturedUrl;
  let capturedOptions;
  globalThis.fetch = async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return new Response(JSON.stringify({
      id: "deepai-job-1",
      output_url: "https://api.deepai.org/job-view-file/generated.png"
    }), { status: 200 });
  };

  const response = await worker.fetch(makeRequest("/api/deepai/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "cf-connecting-ip": "203.0.113.10"
    },
    body: JSON.stringify({
      prompt: "A quiet garden",
      imageSize: "landscape",
      imageVersion: "genius"
    })
  }), makeEnv());
  const data = await response.json();
  const body = JSON.parse(capturedOptions.body);

  assert.equal(capturedUrl, "https://api.deepai.org/api/text2img");
  assert.equal(capturedOptions.headers["api-key"], "test-deepai-key");
  assert.equal(response.status, 200);
  assert.equal(body.text, "A quiet garden");
  assert.equal(body.width, "768");
  assert.equal(body.height, "512");
  assert.equal(body.image_generator_version, "genius");
  assert.deepEqual(data, {
    imageUrl: "https://api.deepai.org/job-view-file/generated.png",
    model: "genius"
  });
});

test("DeepAI generation rejects unsupported modes without calling the upstream API", async () => {
  globalThis.fetch = async () => {
    throw new Error("upstream must not be called");
  };

  const response = await worker.fetch(makeRequest("/api/deepai/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "cf-connecting-ip": "203.0.113.10"
    },
    body: JSON.stringify({
      prompt: "A quiet garden",
      imageSize: "square",
      imageVersion: "ultra"
    })
  }), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 400);
  assert.equal(data.error, "Choose a supported DeepAI generation mode.");
});

test("DeepAI billing failures are returned clearly to the caller", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    err: "Wallet balance is too low."
  }), { status: 402 });

  const response = await worker.fetch(makeRequest("/api/deepai/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "cf-connecting-ip": "203.0.113.10"
    },
    body: JSON.stringify({
      prompt: "A quiet garden",
      imageSize: "square",
      imageVersion: "standard"
    })
  }), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 402);
  assert.equal(data.error, "Wallet balance is too low.");
});
