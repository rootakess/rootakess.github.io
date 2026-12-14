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
    CANVA_CLIENT_ID: "test-client",
    CANVA_CLIENT_SECRET: "test-secret",
    GENERATION_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides
  };
}

test("Canva config exposes the client ID but never the client secret", async () => {
  const response = await worker.fetch(makeRequest("/api/canva/config"), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.configured, true);
  assert.equal(data.clientId, "test-client");
  assert.equal(data.redirectUri, "https://rootakess.github.io/image-generator.html");
  assert.equal(JSON.stringify(data).includes("test-secret"), false);
});

test("Canva OAuth code exchange uses Worker credentials and omits the refresh token", async () => {
  let capturedUrl;
  let capturedOptions;
  globalThis.fetch = async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return new Response(JSON.stringify({
      access_token: "short-lived-token",
      expires_in: 14400,
      refresh_token: "must-not-reach-browser"
    }), { status: 200 });
  };

  const response = await worker.fetch(makeRequest("/api/canva/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: "authorization-code",
      codeVerifier: "a".repeat(43)
    })
  }), makeEnv());
  const data = await response.json();

  assert.equal(capturedUrl, "https://api.canva.com/rest/v1/oauth/token");
  assert.match(capturedOptions.headers.Authorization, /^Basic /);
  assert.match(capturedOptions.body.toString(), /code_verifier=/);
  assert.equal(response.status, 200);
  assert.deepEqual(data, { accessToken: "short-lived-token", expiresIn: 14400 });
});

test("Canva capability check reflects the authorized user's access", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    capabilities: ["image_generation"]
  }), { status: 200 });

  const response = await worker.fetch(makeRequest("/api/canva/capabilities", {
    headers: { Authorization: "Bearer user-token" }
  }), makeEnv());

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { available: true, reason: "" });
});

test("Canva generation maps shape and prompt without accepting unauthenticated requests", async () => {
  let capturedBody;
  globalThis.fetch = async (_url, options) => {
    capturedBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      job: { id: "canva-job-1", status: "in_progress" }
    }), { status: 200 });
  };
  const body = JSON.stringify({ prompt: "A quiet garden", imageSize: "portrait" });

  const unauthorized = await worker.fetch(makeRequest("/api/canva/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body
  }), makeEnv());
  assert.equal(unauthorized.status, 401);

  const response = await worker.fetch(makeRequest("/api/canva/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer user-token",
      "cf-connecting-ip": "203.0.113.10"
    },
    body
  }), makeEnv());
  const data = await response.json();

  assert.equal(response.status, 202);
  assert.equal(data.requestId, "canva-job-1");
  assert.equal(capturedBody.prompt, "A quiet garden");
  assert.equal(capturedBody.aspect_ratio, "portrait");
  assert.equal(capturedBody.asset_upload.type, "none");
  assert.match(capturedBody.idempotency_key, /^[0-9a-f-]{36}$/i);
});

test("Canva job status returns validated image data", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    job: {
      status: "success",
      result: {
        image: {
          url: "https://document-export.canva.com/generated.png",
          width: 1024,
          height: 1536
        }
      }
    }
  }), { status: 200 });

  const response = await worker.fetch(makeRequest("/api/canva/status/canva-job-1", {
    headers: { Authorization: "Bearer user-token" }
  }), makeEnv());

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "success",
    imageUrl: "https://document-export.canva.com/generated.png",
    width: 1024,
    height: 1536
  });
});
