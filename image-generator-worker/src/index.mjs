const MODEL_ENDPOINT = "fal-ai/flux/schnell";
const QUEUE_URL = `https://queue.fal.run/${MODEL_ENDPOINT}`;
const CANVA_API_BASE = "https://api.canva.com/rest/v1";
const CANVA_REDIRECT_URI = "https://rootakess.github.io/image-generator.html";
const GLM_IMAGE_ENDPOINT = "https://open.bigmodel.cn/api/paas/v4/images/generations";
const GLM_IMAGE_MODEL = "glm-image";
const OPENROUTER_IMAGE_ENDPOINT = "https://openrouter.ai/api/v1/images";
const OPENROUTER_IMAGE_MODEL = "google/gemini-nano-banana-3";
const DEEPAI_IMAGE_ENDPOINT = "https://api.deepai.org/api/text2img";
const DEEPAI_IMAGE_MODEL = "text2img";
const MAX_PROMPT_LENGTH = 1000;
const REQUEST_ID_PATTERN = /^[a-f0-9-]{36}$/i;
const IMAGE_SIZES = {
  square: { width: 512, height: 512 },
  landscape: { width: 768, height: 512 },
  portrait: { width: 512, height: 768 }
};
const CANVA_ASPECT_RATIOS = {
  square: "square",
  landscape: "landscape",
  portrait: "portrait"
};
const GLM_IMAGE_SIZES = {
  square: "1280x1280",
  landscape: "1568x1056",
  portrait: "1056x1568"
};
const OPENROUTER_ASPECT_RATIOS = {
  square: "1:1",
  landscape: "16:9",
  portrait: "9:16"
};
const OPENROUTER_RESOLUTIONS = new Set(["1K", "2K", "4K", "8K"]);
const DEEPAI_IMAGE_VERSIONS = new Set(["standard", "hd", "genius", "super_genius"]);

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    Vary: "Origin"
  };
}

function jsonResponse(request, env, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(request.headers.get("Origin")),
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function errorResponse(request, env, message, status) {
  return jsonResponse(request, env, { error: message }, status);
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

async function readRequestJson(request, maxLength = 6000) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return { error: "Send the request as JSON.", status: 415 };
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > maxLength) {
    return { error: "The request is too large.", status: 413 };
  }

  let input;
  try {
    const body = await request.text();
    if (body.length > maxLength) {
      return { error: "The request is too large.", status: 413 };
    }
    input = JSON.parse(body);
  } catch {
    return { error: "The request body must be valid JSON.", status: 400 };
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "The request body must be a JSON object.", status: 400 };
  }
  return { input };
}

function falMessage(data, fallback) {
  const message = data.detail || data.error || data.message;
  return typeof message === "string" ? message.slice(0, 300) : fallback;
}

function canvaMessage(data, fallback) {
  const message = data.message || data.error?.message || data.error;
  return typeof message === "string" ? message.slice(0, 300) : fallback;
}

function glmMessage(data, fallback) {
  const message = data.message || data.error?.message || data.error;
  return typeof message === "string" ? message.slice(0, 300) : fallback;
}

function openRouterMessage(data, fallback) {
  const message = data.error?.message || data.message || data.error;
  return typeof message === "string" ? message.slice(0, 300) : fallback;
}

function deepAiMessage(data, fallback) {
  const message = data.err || data.error || data.message || data.status;
  return typeof message === "string" ? message.slice(0, 300) : fallback;
}

function canvaAccessToken(request) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer ([^\s]{1,4096})$/);
  return match?.[1] || null;
}

async function callCanva(path, accessToken, options = {}) {
  return fetch(`${CANVA_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.headers || {})
    }
  });
}

async function canvaConfig(request, env) {
  const configured = Boolean(env.CANVA_CLIENT_ID && env.CANVA_CLIENT_SECRET);
  return jsonResponse(request, env, {
    configured,
    clientId: configured ? env.CANVA_CLIENT_ID : null,
    redirectUri: CANVA_REDIRECT_URI
  });
}

async function exchangeCanvaCode(request, env) {
  if (!env.CANVA_CLIENT_ID || !env.CANVA_CLIENT_SECRET) {
    return errorResponse(request, env, "Canva is not configured on the image generator backend.", 503);
  }

  const parsed = await readRequestJson(request, 6000);
  if (parsed.error) return errorResponse(request, env, parsed.error, parsed.status);
  const { code, codeVerifier } = parsed.input;
  if (typeof code !== "string" || code.length < 1 || code.length > 4096 ||
      typeof codeVerifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
    return errorResponse(request, env, "Canva returned invalid authorization data. Please reconnect.", 400);
  }

  let upstream;
  try {
    upstream = await fetch(`${CANVA_API_BASE}/oauth/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${env.CANVA_CLIENT_ID}:${env.CANVA_CLIENT_SECRET}`)}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        code_verifier: codeVerifier,
        redirect_uri: CANVA_REDIRECT_URI
      })
    });
  } catch {
    return errorResponse(request, env, "Could not connect to Canva to finish authorization.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok || typeof data.access_token !== "string" ||
      !Number.isFinite(data.expires_in)) {
    const status = upstream.ok ? 502 : upstream.status;
    return errorResponse(request, env, canvaMessage(data, "Canva authorization failed. Please reconnect."), status);
  }

  return jsonResponse(request, env, {
    accessToken: data.access_token,
    expiresIn: data.expires_in
  });
}

async function getCanvaCapabilities(request, env) {
  const accessToken = canvaAccessToken(request);
  if (!accessToken) {
    return errorResponse(request, env, "Connect Canva before checking image-generation access.", 401);
  }

  let upstream;
  try {
    upstream = await callCanva("/users/me/capabilities", accessToken);
  } catch {
    return errorResponse(request, env, "Could not check Canva account access.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok) {
    return errorResponse(request, env, canvaMessage(data, "Could not check Canva account access."), upstream.status);
  }

  const available = Array.isArray(data.capabilities) &&
    data.capabilities.includes("image_generation");
  return jsonResponse(request, env, {
    available,
    reason: available ? "" : "This Canva account does not have the image_generation capability."
  });
}

async function submitCanvaGeneration(request, env) {
  const accessToken = canvaAccessToken(request);
  if (!accessToken) {
    return errorResponse(request, env, "Connect Canva before generating an image.", 401);
  }
  if (!env.GENERATION_LIMITER) {
    return errorResponse(request, env, "The image generator rate limit is not configured.", 503);
  }

  const clientIp = request.headers.get("cf-connecting-ip");
  if (!clientIp) {
    return errorResponse(request, env, "Could not verify the request source.", 403);
  }
  const { success } = await env.GENERATION_LIMITER.limit({ key: clientIp });
  if (!success) {
    return errorResponse(request, env, "Too many image requests. Please wait a minute and try again.", 429);
  }

  const parsed = await readRequestJson(request, 6000);
  if (parsed.error) return errorResponse(request, env, parsed.error, parsed.status);
  const { prompt, imageSize } = parsed.input;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_LENGTH) {
    return errorResponse(request, env, `Enter a prompt of 1–${MAX_PROMPT_LENGTH} characters.`, 400);
  }
  if (!CANVA_ASPECT_RATIOS[imageSize]) {
    return errorResponse(request, env, "Choose a supported image shape.", 400);
  }

  let upstream;
  try {
    upstream = await callCanva("/image-generations", accessToken, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: prompt.trim(),
        aspect_ratio: CANVA_ASPECT_RATIOS[imageSize],
        idempotency_key: crypto.randomUUID(),
        asset_upload: { type: "none" }
      })
    });
  } catch {
    return errorResponse(request, env, "Could not connect to Canva. Please try again.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok || typeof data.job?.id !== "string") {
    return errorResponse(request, env, canvaMessage(data, "Canva could not accept this image request."), upstream.ok ? 502 : upstream.status);
  }
  return jsonResponse(request, env, { requestId: data.job.id }, 202);
}

async function getCanvaJob(request, env, jobId) {
  const accessToken = canvaAccessToken(request);
  if (!accessToken) {
    return errorResponse(request, env, "Connect Canva to check this image request.", 401);
  }

  let upstream;
  try {
    upstream = await callCanva(`/image-generations/${encodeURIComponent(jobId)}`, accessToken);
  } catch {
    return errorResponse(request, env, "Could not check the Canva image request.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok || !data.job) {
    const status = upstream.ok ? 502 : upstream.status;
    return errorResponse(request, env, canvaMessage(data, "Could not check the Canva image request."), status);
  }

  const job = data.job;
  const image = job.result?.image;
  if (job.status === "success" && (!image || typeof image.url !== "string" ||
      !Number.isInteger(image.width) || !Number.isInteger(image.height))) {
    return errorResponse(request, env, "Canva completed the request without a valid image result.", 502);
  }
  if (image?.url) {
    try {
      if (new URL(image.url).protocol !== "https:") {
        return errorResponse(request, env, "Canva returned an insecure image URL.", 502);
      }
    } catch {
      return errorResponse(request, env, "Canva returned an invalid image URL.", 502);
    }
  }

  return jsonResponse(request, env, {
    status: job.status,
    imageUrl: image?.url,
    width: image?.width,
    height: image?.height,
    error: job.error?.message
  });
}

async function glmConfig(request, env) {
  return jsonResponse(request, env, {
    configured: Boolean(env.GLM_API_KEY),
    model: GLM_IMAGE_MODEL,
    priceCny: 0.1
  });
}

async function submitGlmGeneration(request, env) {
  if (!env.GLM_API_KEY) {
    return errorResponse(request, env, "GLM-Image is not configured on the image generator backend.", 503);
  }
  if (!env.GENERATION_LIMITER) {
    return errorResponse(request, env, "The image generator rate limit is not configured.", 503);
  }

  const clientIp = request.headers.get("cf-connecting-ip");
  if (!clientIp) {
    return errorResponse(request, env, "Could not verify the request source.", 403);
  }
  const { success } = await env.GENERATION_LIMITER.limit({ key: clientIp });
  if (!success) {
    return errorResponse(request, env, "Too many image requests. Please wait a minute and try again.", 429);
  }

  const parsed = await readRequestJson(request, 6000);
  if (parsed.error) return errorResponse(request, env, parsed.error, parsed.status);
  const { prompt, imageSize } = parsed.input;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_LENGTH) {
    return errorResponse(request, env, `Enter a prompt of 1–${MAX_PROMPT_LENGTH} characters.`, 400);
  }
  const size = Object.hasOwn(GLM_IMAGE_SIZES, imageSize)
    ? GLM_IMAGE_SIZES[imageSize]
    : null;
  if (!size) {
    return errorResponse(request, env, "Choose a supported image shape.", 400);
  }

  let upstream;
  try {
    upstream = await fetch(GLM_IMAGE_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GLM_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GLM_IMAGE_MODEL,
        prompt: prompt.trim(),
        size,
        quality: "hd",
        watermark_enabled: true
      })
    });
  } catch {
    return errorResponse(request, env, "Could not connect to GLM-Image. Please try again.", 502);
  }

  const data = await readJson(upstream);
  const image = Array.isArray(data.data) ? data.data[0] : null;
  if (!upstream.ok) {
    return errorResponse(request, env, glmMessage(data, "GLM-Image could not generate this image."), upstream.status);
  }
  if (typeof image?.url !== "string") {
    return errorResponse(request, env, "GLM-Image completed without returning an image URL.", 502);
  }
  try {
    if (new URL(image.url).protocol !== "https:") {
      return errorResponse(request, env, "GLM-Image returned an insecure image URL.", 502);
    }
  } catch {
    return errorResponse(request, env, "GLM-Image returned an invalid image URL.", 502);
  }

  return jsonResponse(request, env, { imageUrl: image.url });
}

async function openRouterConfig(request, env) {
  return jsonResponse(request, env, {
    configured: Boolean(env.OPENROUTER_API_KEY),
    model: OPENROUTER_IMAGE_MODEL,
    resolutions: [...OPENROUTER_RESOLUTIONS],
    transparentBackground: true
  });
}

async function submitOpenRouterGeneration(request, env) {
  if (!env.OPENROUTER_API_KEY) {
    return errorResponse(request, env, "OpenRouter is not configured on the image generator backend.", 503);
  }
  if (!env.GENERATION_LIMITER) {
    return errorResponse(request, env, "The image generator rate limit is not configured.", 503);
  }

  const clientIp = request.headers.get("cf-connecting-ip");
  if (!clientIp) {
    return errorResponse(request, env, "Could not verify the request source.", 403);
  }
  const { success } = await env.GENERATION_LIMITER.limit({ key: clientIp });
  if (!success) {
    return errorResponse(request, env, "Too many image requests. Please wait a minute and try again.", 429);
  }

  const parsed = await readRequestJson(request, 6000);
  if (parsed.error) return errorResponse(request, env, parsed.error, parsed.status);
  const { prompt, imageSize, resolution, transparentBackground = false } = parsed.input;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_LENGTH) {
    return errorResponse(request, env, `Enter a prompt of 1–${MAX_PROMPT_LENGTH} characters.`, 400);
  }
  if (!Object.hasOwn(OPENROUTER_ASPECT_RATIOS, imageSize)) {
    return errorResponse(request, env, "Choose a supported image shape.", 400);
  }
  if (typeof resolution !== "string" || !OPENROUTER_RESOLUTIONS.has(resolution)) {
    return errorResponse(request, env, "Choose a supported output resolution.", 400);
  }
  if (typeof transparentBackground !== "boolean") {
    return errorResponse(request, env, "Choose whether to use a transparent background.", 400);
  }

  let upstream;
  try {
    upstream = await fetch(OPENROUTER_IMAGE_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://rootakess.github.io",
        "X-Title": "Root Access Image Studio"
      },
      body: JSON.stringify({
        model: OPENROUTER_IMAGE_MODEL,
        prompt: prompt.trim(),
        response_format: "url",
        resolution,
        aspect_ratio: OPENROUTER_ASPECT_RATIOS[imageSize],
        background: transparentBackground ? "transparent" : "opaque"
      })
    });
  } catch {
    return errorResponse(request, env, "Could not connect to OpenRouter. Please try again.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok) {
    return errorResponse(request, env, openRouterMessage(data, "OpenRouter could not generate this image."), upstream.status);
  }

  const image = Array.isArray(data.data) ? data.data[0] : null;
  if (typeof image?.url !== "string") {
    return errorResponse(request, env, "OpenRouter completed without returning an image URL.", 502);
  }
  try {
    if (new URL(image.url).protocol !== "https:") {
      return errorResponse(request, env, "OpenRouter returned an insecure image URL.", 502);
    }
  } catch {
    return errorResponse(request, env, "OpenRouter returned an invalid image URL.", 502);
  }

  return jsonResponse(request, env, {
    imageUrl: image.url,
    model: OPENROUTER_IMAGE_MODEL,
    cost: Number.isFinite(data.usage?.cost) ? data.usage.cost : null,
    expiresAt: Number.isFinite(data.expires_at) ? data.expires_at : null
  });
}

async function deepAiConfig(request, env) {
  return jsonResponse(request, env, {
    configured: Boolean(env.DEEPAI_API_KEY),
    model: DEEPAI_IMAGE_MODEL
  });
}

async function submitDeepAiGeneration(request, env) {
  if (!env.DEEPAI_API_KEY) {
    return errorResponse(request, env, "DeepAI is not configured on the image generator backend.", 503);
  }
  if (!env.GENERATION_LIMITER) {
    return errorResponse(request, env, "The image generator rate limit is not configured.", 503);
  }

  const clientIp = request.headers.get("cf-connecting-ip");
  if (!clientIp) {
    return errorResponse(request, env, "Could not verify the request source.", 403);
  }
  const { success } = await env.GENERATION_LIMITER.limit({ key: clientIp });
  if (!success) {
    return errorResponse(request, env, "Too many image requests. Please wait a minute and try again.", 429);
  }

  const parsed = await readRequestJson(request, 6000);
  if (parsed.error) return errorResponse(request, env, parsed.error, parsed.status);
  const { prompt, imageSize, imageVersion = "standard" } = parsed.input;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_LENGTH) {
    return errorResponse(request, env, `Enter a prompt of 1–${MAX_PROMPT_LENGTH} characters.`, 400);
  }
  if (!Object.hasOwn(IMAGE_SIZES, imageSize)) {
    return errorResponse(request, env, "Choose a supported image shape.", 400);
  }
  if (typeof imageVersion !== "string" || !DEEPAI_IMAGE_VERSIONS.has(imageVersion)) {
    return errorResponse(request, env, "Choose a supported DeepAI generation mode.", 400);
  }

  const { width, height } = IMAGE_SIZES[imageSize];
  let upstream;
  try {
    upstream = await fetch(DEEPAI_IMAGE_ENDPOINT, {
      method: "POST",
      headers: {
        "api-key": env.DEEPAI_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        text: prompt.trim(),
        width: String(width),
        height: String(height),
        image_generator_version: imageVersion
      })
    });
  } catch {
    return errorResponse(request, env, "Could not connect to DeepAI. Please try again.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok) {
    return errorResponse(request, env, deepAiMessage(data, "DeepAI could not generate this image."), upstream.status);
  }
  if (typeof data.output_url !== "string") {
    return errorResponse(request, env, "DeepAI completed without returning an image URL.", 502);
  }
  try {
    if (new URL(data.output_url).protocol !== "https:") {
      return errorResponse(request, env, "DeepAI returned an insecure image URL.", 502);
    }
  } catch {
    return errorResponse(request, env, "DeepAI returned an invalid image URL.", 502);
  }

  return jsonResponse(request, env, { imageUrl: data.output_url, model: imageVersion });
}

async function callFal(path, env, options = {}) {
  return fetch(`${QUEUE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Key ${env.FAL_KEY}`,
      ...(options.headers || {})
    }
  });
}

async function submitGeneration(request, env) {
  if (!env.FAL_KEY) {
    return errorResponse(request, env, "The image generator backend is not configured.", 503);
  }
  if (!env.GENERATION_LIMITER) {
    return errorResponse(request, env, "The image generator rate limit is not configured.", 503);
  }

  const clientIp = request.headers.get("cf-connecting-ip");
  if (!clientIp) {
    return errorResponse(request, env, "Could not verify the request source.", 403);
  }
  const { success } = await env.GENERATION_LIMITER.limit({ key: clientIp });
  if (!success) {
    return errorResponse(request, env, "Too many image requests. Please wait a minute and try again.", 429);
  }

  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse(request, env, "Send the prompt as JSON.", 415);
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 6000) {
    return errorResponse(request, env, "The request is too large.", 413);
  }

  let input;
  try {
    const body = await request.text();
    if (body.length > 6000) {
      return errorResponse(request, env, "The request is too large.", 413);
    }
    input = JSON.parse(body);
  } catch {
    return errorResponse(request, env, "The request body must be valid JSON.", 400);
  }

  if (typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > MAX_PROMPT_LENGTH) {
    return errorResponse(request, env, `Enter a prompt of 1–${MAX_PROMPT_LENGTH} characters.`, 400);
  }

  const imageSize = IMAGE_SIZES[input.imageSize];
  if (!imageSize) {
    return errorResponse(request, env, "Choose a supported image shape.", 400);
  }

  let upstream;
  try {
    upstream = await callFal("", env, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Fal-Store-IO": "0",
        "X-Fal-Object-Lifecycle-Preference": JSON.stringify({
          expiration_duration_seconds: 3600
        })
      },
      body: JSON.stringify({
        prompt: input.prompt.trim(),
        image_size: imageSize,
        num_inference_steps: 4,
        num_images: 1,
        enable_safety_checker: true,
        output_format: "jpeg",
        acceleration: "high"
      })
    });
  } catch {
    return errorResponse(request, env, "Could not connect to fal.ai. Please try again.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok) {
    return errorResponse(request, env, falMessage(data, "fal.ai could not accept this image request."), 502);
  }
  if (typeof data.request_id !== "string" || !REQUEST_ID_PATTERN.test(data.request_id)) {
    return errorResponse(request, env, "fal.ai did not return a valid request ID.", 502);
  }

  return jsonResponse(request, env, { requestId: data.request_id }, 202);
}

async function getRequestStatus(request, env, requestId) {
  if (!env.FAL_KEY) {
    return errorResponse(request, env, "The image generator backend is not configured.", 503);
  }

  let upstream;
  try {
    upstream = await callFal(`/requests/${requestId}/status`, env);
  } catch {
    return errorResponse(request, env, "Could not check the fal.ai request status.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok && upstream.status !== 202) {
    return errorResponse(request, env, falMessage(data, "Could not check the fal.ai request status."), 502);
  }

  return jsonResponse(request, env, {
    status: data.status,
    queuePosition: data.queue_position
  }, upstream.status);
}

async function getRequestResult(request, env, requestId) {
  if (!env.FAL_KEY) {
    return errorResponse(request, env, "The image generator backend is not configured.", 503);
  }

  let upstream;
  try {
    upstream = await callFal(`/requests/${requestId}`, env);
  } catch {
    return errorResponse(request, env, "Could not retrieve the fal.ai image result.", 502);
  }

  const data = await readJson(upstream);
  if (!upstream.ok) {
    return errorResponse(request, env, falMessage(data, "Could not retrieve the fal.ai image result."), 502);
  }

  const image = Array.isArray(data.images) ? data.images[0] : null;
  if (!image || !isFalImageUrl(image.url)) {
    return errorResponse(request, env, "fal.ai completed the request without a valid image URL.", 502);
  }

  return jsonResponse(request, env, {
    imageUrl: image.url,
    width: image.width,
    height: image.height,
    contentType: image.content_type || "image/jpeg",
    seed: data.seed,
    inferenceSeconds: data.timings?.inference
  });
}

function isFalImageUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "fal.media" || url.hostname.endsWith(".fal.media")) &&
      url.pathname.startsWith("/files/");
  } catch {
    return false;
  }
}

async function downloadImage(request, env, url) {
  if (!isFalImageUrl(url)) {
    return errorResponse(request, env, "The image download URL is invalid.", 400);
  }

  let upstream;
  try {
    upstream = await fetch(url);
  } catch {
    return errorResponse(request, env, "Could not download the generated image.", 502);
  }
  if (!upstream.ok || !upstream.body) {
    return errorResponse(request, env, "The generated image is no longer available. Generate another image.", 502);
  }

  const contentType = upstream.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
    return errorResponse(request, env, "fal.ai returned an unsupported image format.", 502);
  }

  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  return new Response(upstream.body, {
    status: 200,
    headers: {
      ...corsHeaders(request.headers.get("Origin")),
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="root-access-image.${extension}"`,
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function providerHealth(request, env) {
  if (!env.FAL_KEY) {
    return jsonResponse(request, env, {
      ok: true,
      configured: false,
      available: false,
      model: MODEL_ENDPOINT
    });
  }

  try {
    const probe = await callFal(
      "/requests/00000000-0000-0000-0000-000000000000/status",
      env
    );
    const available = probe.ok || probe.status === 404;
    return jsonResponse(request, env, {
      ok: true,
      configured: true,
      available,
      model: MODEL_ENDPOINT
    });
  } catch {
    return jsonResponse(request, env, {
      ok: true,
      configured: true,
      available: false,
      model: MODEL_ENDPOINT
    });
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowedOrigin = env.ALLOWED_ORIGIN;

    if (!allowedOrigin || origin !== allowedOrigin) {
      return new Response("Origin not allowed.", { status: 403 });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin)
      });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return providerHealth(request, env);
    }
    if (url.pathname === "/api/glm/config" && request.method === "GET") {
      return glmConfig(request, env);
    }
    if (url.pathname === "/api/glm/generate" && request.method === "POST") {
      return submitGlmGeneration(request, env);
    }
    if (url.pathname === "/api/openrouter/config" && request.method === "GET") {
      return openRouterConfig(request, env);
    }
    if (url.pathname === "/api/openrouter/generate" && request.method === "POST") {
      return submitOpenRouterGeneration(request, env);
    }
    if (url.pathname === "/api/deepai/config" && request.method === "GET") {
      return deepAiConfig(request, env);
    }
    if (url.pathname === "/api/deepai/generate" && request.method === "POST") {
      return submitDeepAiGeneration(request, env);
    }
    if (url.pathname === "/api/canva/config" && request.method === "GET") {
      return canvaConfig(request, env);
    }
    if (url.pathname === "/api/canva/token" && request.method === "POST") {
      return exchangeCanvaCode(request, env);
    }
    if (url.pathname === "/api/canva/capabilities" && request.method === "GET") {
      return getCanvaCapabilities(request, env);
    }
    if (url.pathname === "/api/canva/generate" && request.method === "POST") {
      return submitCanvaGeneration(request, env);
    }

    const canvaJobMatch = url.pathname.match(/^\/api\/canva\/status\/([A-Za-z0-9_-]{1,128})$/);
    if (canvaJobMatch && request.method === "GET") {
      return getCanvaJob(request, env, canvaJobMatch[1]);
    }

    if (url.pathname === "/api/generate" && request.method === "POST") {
      return submitGeneration(request, env);
    }

    const statusMatch = url.pathname.match(/^\/api\/status\/([a-f0-9-]{36})$/i);
    if (statusMatch && request.method === "GET") {
      return getRequestStatus(request, env, statusMatch[1]);
    }

    const resultMatch = url.pathname.match(/^\/api\/result\/([a-f0-9-]{36})$/i);
    if (resultMatch && request.method === "GET") {
      return getRequestResult(request, env, resultMatch[1]);
    }

    if (url.pathname === "/api/download" && request.method === "GET") {
      return downloadImage(request, env, url.searchParams.get("url"));
    }

    return errorResponse(request, env, "Not found.", 404);
  }
};
