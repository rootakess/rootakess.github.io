const MODEL_ENDPOINT = "fal-ai/flux/schnell";
const QUEUE_URL = `https://queue.fal.run/${MODEL_ENDPOINT}`;
const MAX_PROMPT_LENGTH = 1000;
const REQUEST_ID_PATTERN = /^[a-f0-9-]{36}$/i;
const IMAGE_SIZES = {
  square: { width: 512, height: 512 },
  landscape: { width: 768, height: 512 },
  portrait: { width: 512, height: 768 }
};

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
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

function falMessage(data, fallback) {
  const message = data.detail || data.error || data.message;
  return typeof message === "string" ? message.slice(0, 300) : fallback;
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
