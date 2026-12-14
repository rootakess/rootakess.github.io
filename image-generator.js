(() => {
  const HORDE_ANONYMOUS_KEY = "0000000000";
  const CLIENT_AGENT = "RootAccessImageStudio:1.0:rootakess.github.io";
  const POLL_INTERVAL_MS = 4000;
  const HORDE_REQUEST_TIMEOUT_MS = 9 * 60 * 1000;
  const FAL_REQUEST_TIMEOUT_MS = 20 * 60 * 1000;
  const CANVA_REQUEST_TIMEOUT_MS = 20 * 60 * 1000;
  const providers = Array.isArray(window.IMAGE_GENERATOR_PROVIDERS)
    ? window.IMAGE_GENERATOR_PROVIDERS
    : [];
  const hordeProvider = providers.find((provider) => provider.id === "horde");
  const canvaProvider = providers.find((provider) => provider.id === "canva");

  const form = document.getElementById("generator-form");
  const promptInput = document.getElementById("prompt");
  const count = document.getElementById("character-count");
  const consent = document.getElementById("privacy-consent");
  const consentLabel = document.getElementById("consent-label");
  const generateButton = document.getElementById("generate-button");
  const providerSelect = document.getElementById("provider-select");
  const providerInfo = document.getElementById("provider-info");
  const openRouterOptions = document.getElementById("openrouter-options");
  const openRouterResolution = document.getElementById("openrouter-resolution");
  const transparentBackground = document.getElementById("transparent-background");
  const deepAiOptions = document.getElementById("deepai-options");
  const deepAiModel = document.getElementById("deepai-model");
  const canvaConnectButton = document.getElementById("canva-connect-button");
  const privacyTitle = document.getElementById("privacy-title");
  const privacyMessage = document.getElementById("privacy-message");
  const queueNote = document.getElementById("queue-note");
  const statusBox = document.getElementById("generation-status");
  const statusMessage = document.getElementById("status-message");
  const statusSpinner = document.getElementById("status-spinner");
  const emptyState = document.getElementById("empty-state");
  const resultContent = document.getElementById("result-content");
  const resultImage = document.getElementById("result-image");
  const downloadLink = document.getElementById("download-link");
  const seedLabel = document.getElementById("seed-label");

  let availableProviders = [];
  let selectedProvider = null;
  let activeRequest = null;
  let canvaConfig = null;
  let initializationMessage = "";

  function setStatus(message, state, isBusy) {
    statusMessage.textContent = message;
    statusBox.dataset.state = state;
    statusSpinner.hidden = !isBusy;
  }

  function finishRequest(message, state) {
    activeRequest = null;
    generateButton.disabled = !selectedProvider;
    providerSelect.disabled = availableProviders.length < 2;
    setStatus(message, state, false);
  }

  async function readResponse(response, providerName) {
    const responseText = await response.text();
    let data = {};
    if (responseText) {
      try {
        const parsed = JSON.parse(responseText);
        if (parsed && typeof parsed === "object") data = parsed;
      } catch {
        data = {};
      }
    }

    if (!response.ok) {
      if (response.status === 429) {
        throw new Error(`${providerName} is limiting requests. Wait a little and try again.`);
      }
      throw new Error(data.error || data.message || data.rc || `${providerName} returned an error (${response.status}).`);
    }

    return data;
  }

  async function requestHordeJson(path, options = {}) {
    if (!hordeProvider?.apiBase) {
      throw new Error("The AI Horde provider is not configured.");
    }

    let response;
    try {
      response = await fetch(`${hordeProvider.apiBase}${path}`, {
        ...options,
        headers: {
          "Client-Agent": CLIENT_AGENT,
          ...(options.headers || {})
        }
      });
    } catch {
      throw new Error("Could not reach AI Horde. Check your internet connection and try again.");
    }
    return readResponse(response, "AI Horde");
  }

  async function requestFalJson(provider, path, options = {}) {
    const baseUrl = provider.workerUrl.replace(/\/+$/, "");
    if (!baseUrl) {
      throw new Error("The fal.ai Worker URL has not been configured yet.");
    }

    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, options);
    } catch {
      throw new Error("Could not reach the fal.ai image backend. Check your connection and try again.");
    }
    return readResponse(response, "fal.ai");
  }

  async function requestCanvaJson(provider, path, options = {}, includeToken = true) {
    const baseUrl = provider.workerUrl.replace(/\/+$/, "");
    if (!baseUrl) {
      throw new Error("The Canva image backend URL has not been configured yet.");
    }

    const accessToken = includeToken ? provider.getAccessToken() : "";
    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers: {
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          ...(options.headers || {})
        }
      });
    } catch {
      throw new Error("Could not reach the Canva image backend. Check your connection and try again.");
    }
    return readResponse(response, "Canva");
  }

  async function requestGlmJson(provider, path, options = {}) {
    const baseUrl = provider.workerUrl.replace(/\/+$/, "");
    if (!baseUrl) {
      throw new Error("The GLM-Image Worker URL has not been configured yet.");
    }

    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, options);
    } catch {
      throw new Error("Could not reach the GLM-Image backend. Check your connection and try again.");
    }
    return readResponse(response, "GLM-Image");
  }

  async function requestOpenRouterJson(provider, path, options = {}) {
    const baseUrl = provider.workerUrl.replace(/\/+$/, "");
    if (!baseUrl) {
      throw new Error("The OpenRouter Worker URL has not been configured yet.");
    }

    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, options);
    } catch {
      throw new Error("Could not reach the OpenRouter image backend. Check your connection and try again.");
    }
    return readResponse(response, "OpenRouter");
  }

  async function requestDeepAiJson(provider, path, options = {}) {
    const baseUrl = provider.workerUrl.replace(/\/+$/, "");
    if (!baseUrl) {
      throw new Error("The DeepAI Worker URL has not been configured yet.");
    }

    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, options);
    } catch {
      throw new Error("Could not reach the DeepAI image backend. Check your connection and try again.");
    }
    return readResponse(response, "DeepAI");
  }

  async function loadCanvaConfig() {
    if (!canvaProvider) return null;
    const config = await requestCanvaJson(canvaProvider, "/api/canva/config", {}, false);
    if (!config.configured || typeof config.clientId !== "string" ||
        typeof config.redirectUri !== "string") {
      return null;
    }
    return config;
  }

  function updateCanvaConnectButton() {
    if (!canvaConnectButton || !canvaProvider) return;
    const connected = Boolean(canvaProvider.getAccessToken());
    canvaConnectButton.hidden = !canvaConfig;
    canvaConnectButton.disabled = !canvaConfig;
    canvaConnectButton.textContent = connected ? "Disconnect Canva" : "Connect Canva";
  }

  async function startCanvaAuthorization() {
    if (!canvaConfig || !canvaProvider) {
      throw new Error("Canva is not configured on the image generator backend.");
    }

    const randomBytes = (size) => {
      const bytes = new Uint8Array(size);
      crypto.getRandomValues(bytes);
      return bytes;
    };
    const base64Url = (bytes) => {
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    const verifier = base64Url(randomBytes(32));
    const state = base64Url(randomBytes(32));
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = base64Url(new Uint8Array(digest));

    sessionStorage.setItem("canva-oauth-state", state);
    sessionStorage.setItem("canva-oauth-verifier", verifier);
    const authorizationUrl = new URL("https://www.canva.com/api/oauth/authorize");
    authorizationUrl.search = new URLSearchParams({
      code_challenge: challenge,
      code_challenge_method: "S256",
      scope: "asset:write profile:read",
      response_type: "code",
      client_id: canvaConfig.clientId,
      state,
      redirect_uri: canvaConfig.redirectUri
    }).toString();
    window.location.assign(authorizationUrl);
  }

  async function completeCanvaAuthorization() {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const oauthError = url.searchParams.get("error");
    if (!code && !oauthError) return;

    const returnedState = url.searchParams.get("state");
    window.history.replaceState(null, document.title, `${url.pathname}${url.hash}`);
    let expectedState;
    let verifier;
    try {
      expectedState = sessionStorage.getItem("canva-oauth-state");
      verifier = sessionStorage.getItem("canva-oauth-verifier");
      sessionStorage.removeItem("canva-oauth-state");
      sessionStorage.removeItem("canva-oauth-verifier");
    } catch {
      initializationMessage = "Browser storage is unavailable, so Canva authorization could not be verified.";
      return;
    }

    if (oauthError) {
      initializationMessage = "Canva authorization was cancelled or denied.";
      return;
    }
    if (!code || !returnedState || returnedState !== expectedState || !verifier) {
      initializationMessage = "Canva authorization could not be verified. Please connect again.";
      return;
    }
    if (!canvaConfig || !canvaProvider) {
      initializationMessage = "Canva is not configured on the image generator backend.";
      return;
    }

    try {
      const tokenData = await requestCanvaJson(canvaProvider, "/api/canva/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, codeVerifier: verifier })
      }, false);
      if (typeof tokenData.accessToken !== "string" || !Number.isFinite(tokenData.expiresIn)) {
        throw new Error("Canva returned an invalid access token.");
      }
      canvaProvider.setAccessToken(tokenData.accessToken, tokenData.expiresIn);
      initializationMessage = "Canva is connected. Its access token stays in memory and will be cleared when you leave or reload this page.";
    } catch (error) {
      initializationMessage = error.message || "Could not connect your Canva account.";
    }
  }

  function updateProviderDetails(provider) {
    privacyTitle.textContent = provider.privacyTitle;
    privacyMessage.textContent = provider.privacyMessage;
    consentLabel.textContent = provider.consentText;
    providerInfo.textContent = `${provider.costLabel}. ${provider.queueNote}`;
    queueNote.textContent = provider.queueNote;
  }

  function chooseProvider(providerId, resetConsent = true) {
    selectedProvider = availableProviders.find((provider) => provider.id === providerId) || null;
    if (!selectedProvider) return;
    providerSelect.value = selectedProvider.id;
    updateProviderDetails(selectedProvider);
    openRouterOptions.hidden = selectedProvider.id !== "openrouter";
    deepAiOptions.hidden = selectedProvider.id !== "deepai";
    if (resetConsent) consent.checked = false;
    generateButton.disabled = false;
  }

  async function discoverProviders() {
    updateCanvaConnectButton();
    setStatus("Checking available image providers…", "working", true);
    generateButton.disabled = true;

    const results = await Promise.all(providers.map(async (provider) => {
      try {
        const availability = await provider.checkAvailability();
        return { provider, ...availability };
      } catch {
        return { provider, available: false, reason: "Availability check failed." };
      }
    }));

    const orderedResults = results.sort((left, right) => {
      if (left.available !== right.available) return left.available ? -1 : 1;
      return left.provider.priority - right.provider.priority;
    });
    availableProviders = orderedResults
      .filter((result) => result.available)
      .map((result) => result.provider);

    providerSelect.replaceChildren();
    const appendProviderGroup = (label, groupResults) => {
      if (groupResults.length === 0) return;
      const group = document.createElement("optgroup");
      group.label = label;
      for (const { provider, available } of groupResults) {
        const option = document.createElement("option");
        option.value = provider.id;
        option.textContent = `${provider.name} · ${provider.costLabel}`;
        option.disabled = !available;
        group.append(option);
      }
      providerSelect.append(group);
    };
    appendProviderGroup("Available", orderedResults.filter((result) => result.available));
    appendProviderGroup("Unavailable", orderedResults.filter((result) => !result.available));

    if (availableProviders.length === 0) {
      providerSelect.disabled = true;
      selectedProvider = null;
      privacyTitle.textContent = "No provider is available";
      privacyMessage.textContent = "The page could not reach a configured image provider. Check your connection and try again later.";
      providerInfo.textContent = results.map(({ provider, reason }) => `${provider.name}: ${reason || "unavailable"}`).join(" ");
      queueNote.textContent = "No image request was sent.";
      setStatus("No image provider is currently available.", "error", false);
      return;
    }

    providerSelect.disabled = availableProviders.length < 2;
    chooseProvider(availableProviders[0].id, false);

    const unavailable = results
      .filter((result) => !result.available)
      .map(({ provider, reason }) => `${provider.name}: ${reason || "unavailable"}`);
    if (unavailable.length > 0) {
      providerInfo.textContent += ` Not ready: ${unavailable.join(" ")}`;
    }
    setStatus(`${selectedProvider.name} is available and selected.`, "idle", false);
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

  function showResult(generation, promptText, provider) {
    let imageSource;
    if (provider.id === "fal") {
      if (!generation || !isFalImageUrl(generation.imageUrl)) {
        throw new Error("fal.ai finished the request without returning a valid image.");
      }
      const baseUrl = provider.workerUrl.replace(/\/+$/, "");
      imageSource = generation.imageUrl;
      downloadLink.href = `${baseUrl}/api/download?url=${encodeURIComponent(imageSource)}`;
      downloadLink.download = "root-access-ai-image.jpg";
      downloadLink.textContent = "Download image";
      downloadLink.removeAttribute("target");
      downloadLink.removeAttribute("rel");
      seedLabel.textContent = generation.seed ? `Seed: ${generation.seed}` : "Generated with fal.ai FLUX Schnell";
    } else if (provider.id === "canva") {
      if (!generation || typeof generation.imageUrl !== "string") {
        throw new Error("Canva finished the request without returning an image.");
      }
      let imageUrl;
      try {
        imageUrl = new URL(generation.imageUrl);
      } catch {
        throw new Error("Canva returned an invalid image URL.");
      }
      if (imageUrl.protocol !== "https:") {
        throw new Error("Canva returned an insecure image URL.");
      }
      imageSource = imageUrl.href;
      downloadLink.href = imageSource;
      downloadLink.removeAttribute("download");
      downloadLink.target = "_blank";
      downloadLink.rel = "noopener noreferrer";
      downloadLink.textContent = "Open / save image";
      seedLabel.textContent = "Generated with Canva AI · link expires after 24 hours";
    } else if (provider.id === "glm") {
      if (!generation || typeof generation.imageUrl !== "string") {
        throw new Error("GLM-Image finished without returning an image.");
      }
      let imageUrl;
      try {
        imageUrl = new URL(generation.imageUrl);
      } catch {
        throw new Error("GLM-Image returned an invalid image URL.");
      }
      if (imageUrl.protocol !== "https:") {
        throw new Error("GLM-Image returned an insecure image URL.");
      }
      imageSource = imageUrl.href;
      downloadLink.href = imageSource;
      downloadLink.removeAttribute("download");
      downloadLink.target = "_blank";
      downloadLink.rel = "noopener noreferrer";
      downloadLink.textContent = "Open / save image";
      seedLabel.textContent = "Generated with GLM-Image · link expires after 30 days";
    } else if (provider.id === "openrouter") {
      if (!generation || typeof generation.imageUrl !== "string") {
        throw new Error("OpenRouter finished without returning an image.");
      }
      let imageUrl;
      try {
        imageUrl = new URL(generation.imageUrl);
      } catch {
        throw new Error("OpenRouter returned an invalid image URL.");
      }
      if (imageUrl.protocol !== "https:") {
        throw new Error("OpenRouter returned an insecure image URL.");
      }
      imageSource = imageUrl.href;
      downloadLink.href = imageSource;
      downloadLink.removeAttribute("download");
      downloadLink.target = "_blank";
      downloadLink.rel = "noopener noreferrer";
      downloadLink.textContent = "Open / save image";
      const costText = Number.isFinite(generation.cost)
        ? ` · OpenRouter cost $${generation.cost.toFixed(4)}`
        : "";
      seedLabel.textContent = `Generated with ${generation.model || "OpenRouter"} · link expires after 24 hours${costText}`;
    } else if (provider.id === "deepai") {
      if (!generation || typeof generation.imageUrl !== "string") {
        throw new Error("DeepAI finished without returning an image.");
      }
      let imageUrl;
      try {
        imageUrl = new URL(generation.imageUrl);
      } catch {
        throw new Error("DeepAI returned an invalid image URL.");
      }
      if (imageUrl.protocol !== "https:") {
        throw new Error("DeepAI returned an insecure image URL.");
      }
      imageSource = imageUrl.href;
      downloadLink.href = imageSource;
      downloadLink.removeAttribute("download");
      downloadLink.target = "_blank";
      downloadLink.rel = "noopener noreferrer";
      downloadLink.textContent = "Open / save image";
      seedLabel.textContent = `Generated with DeepAI · ${generation.model || "standard"} mode`;
    } else {
      if (!generation || typeof generation.img !== "string" || !generation.img) {
        throw new Error("The request finished, but AI Horde did not return an image.");
      }
      imageSource = generation.img.startsWith("data:image/")
        ? generation.img
        : `data:image/webp;base64,${generation.img}`;
      downloadLink.href = imageSource;
      const safeSeed = String(generation.seed || "generated").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
      downloadLink.download = `root-access-${safeSeed || "generated"}.webp`;
      downloadLink.textContent = "Download image";
      downloadLink.removeAttribute("target");
      downloadLink.removeAttribute("rel");
      seedLabel.textContent = generation.seed ? `Seed: ${generation.seed}` : "Generated with AI Horde";
    }

    resultImage.src = imageSource;
    resultImage.alt = `AI-generated image for: ${promptText.slice(0, 180)}`;
    emptyState.hidden = true;
    resultContent.hidden = false;
  }

  function showHordeQueueStatus(check) {
    const parts = [];
    if (check.processing > 0) {
      parts.push("A volunteer worker is generating your image.");
    } else if (check.waiting > 0) {
      parts.push("Your image is waiting for a volunteer worker.");
    } else {
      parts.push("Your request is active in the AI Horde queue.");
    }
    if (check.queue_position > 0) parts.push(`Queue position: ${check.queue_position}.`);
    if (check.wait_time > 0) {
      const wait = check.wait_time < 60 ? `about ${check.wait_time} sec` : `about ${Math.ceil(check.wait_time / 60)} min`;
      parts.push(`Overall queue estimate: ${wait}; actual wait may differ.`);
    }
    setStatus(parts.join(" "), "working", true);
  }

  function showFalQueueStatus(check) {
    const parts = [check.status === "IN_PROGRESS"
      ? "fal.ai is generating your image."
      : "Your request is waiting in the fal.ai queue."];
    if (Number.isFinite(check.queuePosition) && check.queuePosition > 0) {
      parts.push(`Queue position: ${check.queuePosition}.`);
    }
    setStatus(parts.join(" "), "working", true);
  }

  async function pollHordeRequest(request, submittedAt, promptText) {
    const check = await requestHordeJson(`/generate/check/${encodeURIComponent(request.id)}`);
    if (check.faulted) {
      throw new Error("AI Horde could not complete this request. Please try another prompt.");
    }
    if (check.is_possible === false) {
      throw new Error("No compatible volunteer workers are available for this request right now. Please try again later.");
    }
    if (!check.done) {
      showHordeQueueStatus(check);
      window.setTimeout(() => pollRequest(request, submittedAt, promptText), POLL_INTERVAL_MS);
      return;
    }

    const result = await requestHordeJson(`/generate/status/${encodeURIComponent(request.id)}`);
    if (!Array.isArray(result.generations) || result.generations.length === 0) {
      throw new Error("AI Horde finished the request without returning an image. Please try again.");
    }
    showResult(result.generations[0], promptText, request.provider);
    finishRequest(
      result.generations[0].censored
        ? "Your image is ready, but the volunteer worker's safety filter censored it."
        : "Your image is ready to preview and download.",
      "success"
    );
  }

  async function pollFalRequest(request, submittedAt, promptText) {
    const check = await requestFalJson(
      request.provider,
      `/api/status/${encodeURIComponent(request.id)}`
    );
    if (check.status === "FAILED" || check.status === "CANCELLED") {
      throw new Error("fal.ai could not complete this request. Please try again.");
    }
    if (!["IN_QUEUE", "IN_PROGRESS", "COMPLETED"].includes(check.status)) {
      throw new Error("fal.ai returned an unrecognized request status.");
    }
    if (check.status !== "COMPLETED") {
      showFalQueueStatus(check);
      window.setTimeout(() => pollRequest(request, submittedAt, promptText), POLL_INTERVAL_MS);
      return;
    }

    const result = await requestFalJson(
      request.provider,
      `/api/result/${encodeURIComponent(request.id)}`
    );
    showResult(result, promptText, request.provider);
    finishRequest("Your image is ready to preview and download.", "success");
  }

  async function pollCanvaRequest(request, submittedAt, promptText) {
    const result = await requestCanvaJson(
      request.provider,
      `/api/canva/status/${encodeURIComponent(request.id)}`
    );
    if (result.status === "failed") {
      throw new Error(result.error || "Canva could not complete this image request.");
    }
    if (result.status === "in_progress") {
      setStatus("Canva is generating your image.", "working", true);
      window.setTimeout(() => pollRequest(request, submittedAt, promptText), POLL_INTERVAL_MS);
      return;
    }
    if (result.status !== "success") {
      throw new Error("Canva returned an unrecognized image request status.");
    }

    showResult(result, promptText, request.provider);
    finishRequest("Your image is ready to open and save.", "success");
  }

  async function pollRequest(request, submittedAt, promptText) {
    if (activeRequest !== request) return;
    const timeout = request.provider.id === "fal"
      ? FAL_REQUEST_TIMEOUT_MS
      : request.provider.id === "canva"
        ? CANVA_REQUEST_TIMEOUT_MS
      : HORDE_REQUEST_TIMEOUT_MS;
    if (Date.now() - submittedAt >= timeout) {
      finishRequest(`This ${request.provider.name} request is taking longer than expected.`, "error");
      return;
    }

    try {
      if (request.provider.id === "fal") {
        await pollFalRequest(request, submittedAt, promptText);
      } else if (request.provider.id === "canva") {
        await pollCanvaRequest(request, submittedAt, promptText);
      } else {
        await pollHordeRequest(request, submittedAt, promptText);
      }
    } catch (error) {
      finishRequest(error.message || "The image request failed. Please try again.", "error");
    }
  }

  async function submitFalRequest(provider, promptText, imageSize) {
    return requestFalJson(provider, "/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: promptText, imageSize })
    });
  }

  async function submitCanvaRequest(provider, promptText, imageSize) {
    return requestCanvaJson(provider, "/api/canva/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: promptText, imageSize })
    });
  }

  async function submitGlmRequest(provider, promptText, imageSize) {
    return requestGlmJson(provider, "/api/glm/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: promptText, imageSize })
    });
  }

  async function submitOpenRouterRequest(provider, promptText, imageSize) {
    return requestOpenRouterJson(provider, "/api/openrouter/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: promptText,
        imageSize,
        resolution: openRouterResolution.value,
        transparentBackground: transparentBackground.checked
      })
    });
  }

  async function submitDeepAiRequest(provider, promptText, imageSize) {
    return requestDeepAiJson(provider, "/api/deepai/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: promptText,
        imageSize,
        imageVersion: deepAiModel.value
      })
    });
  }

  async function submitHordeRequest(promptText, dimensions) {
    return requestHordeJson("/generate/async", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: HORDE_ANONYMOUS_KEY
      },
      body: JSON.stringify({
        prompt: promptText,
        params: {
          ...dimensions,
          steps: 20,
          n: 1,
          cfg_scale: 7.5,
          sampler_name: "k_euler_a"
        },
        nsfw: false,
        censor_nsfw: true,
        trusted_workers: false,
        validated_backends: true
      })
    });
  }

  promptInput.addEventListener("input", () => {
    count.textContent = String(promptInput.value.length);
  });

  providerSelect.addEventListener("change", () => {
    chooseProvider(providerSelect.value);
    if (selectedProvider) {
      setStatus(`${selectedProvider.name} selected. Review its privacy and cost notice before generating.`, "idle", false);
    }
  });

  document.querySelectorAll(".example-button").forEach((button) => {
    button.addEventListener("click", () => {
      promptInput.value = button.dataset.prompt || "";
      count.textContent = String(promptInput.value.length);
      promptInput.focus();
    });
  });

  canvaConnectButton?.addEventListener("click", async () => {
    if (canvaProvider?.getAccessToken()) {
      canvaProvider.setAccessToken("");
      updateCanvaConnectButton();
      await discoverProviders();
      setStatus("Canva has been disconnected from this page.", "idle", false);
      return;
    }

    canvaConnectButton.disabled = true;
    try {
      await startCanvaAuthorization();
    } catch (error) {
      canvaConnectButton.disabled = false;
      setStatus(error.message || "Could not start Canva authorization.", "error", false);
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const promptText = promptInput.value.trim();

    if (!promptText) {
      setStatus("Enter a description for the image first.", "error", false);
      promptInput.focus();
      return;
    }
    if (!selectedProvider) {
      setStatus("No image provider is currently available.", "error", false);
      return;
    }
    if (!consent.checked) {
      setStatus("Please confirm the privacy notice before generating.", "error", false);
      consent.focus();
      return;
    }

    generateButton.disabled = true;
    emptyState.hidden = false;
    resultContent.hidden = true;
    resultImage.removeAttribute("src");
    providerSelect.disabled = true;
    setStatus(`Sending your request to ${selectedProvider.name}…`, "working", true);

    const dimensions = {
      square: { width: 512, height: 512 },
      landscape: { width: 768, height: 512 },
      portrait: { width: 512, height: 768 }
    };
    const imageSize = document.getElementById("aspect-ratio").value;
    const selectedDimensions = dimensions[imageSize];

    try {
      if (selectedProvider.id === "deepai") {
        const generated = await submitDeepAiRequest(selectedProvider, promptText, imageSize);
        showResult(generated, promptText, selectedProvider);
        finishRequest("Your image is ready to open and save.", "success");
        return;
      }

      if (selectedProvider.id === "openrouter") {
        const generated = await submitOpenRouterRequest(selectedProvider, promptText, imageSize);
        showResult(generated, promptText, selectedProvider);
        finishRequest("Your image is ready to open and save.", "success");
        return;
      }

      if (selectedProvider.id === "glm") {
        const generated = await submitGlmRequest(selectedProvider, promptText, imageSize);
        showResult(generated, promptText, selectedProvider);
        finishRequest("Your image is ready to open and save.", "success");
        return;
      }

      const submission = selectedProvider.id === "fal"
        ? await submitFalRequest(selectedProvider, promptText, imageSize)
        : selectedProvider.id === "canva"
          ? await submitCanvaRequest(selectedProvider, promptText, imageSize)
          : await submitHordeRequest(promptText, selectedDimensions);
      const requestId = selectedProvider.id === "horde" ? submission.id : submission.requestId;
      if (typeof requestId !== "string" || !requestId) {
        throw new Error(`${selectedProvider.name} did not return a request ID.`);
      }

      const request = { id: requestId, provider: selectedProvider };
      const submittedAt = Date.now();
      activeRequest = request;
      setStatus(`Request accepted by ${selectedProvider.name}. Checking its queue…`, "working", true);
      window.setTimeout(() => pollRequest(request, submittedAt, promptText), POLL_INTERVAL_MS);
    } catch (error) {
      finishRequest(error.message || "The image request could not be submitted. Please try again.", "error");
    }
  });

  async function initialize() {
    try {
      canvaConfig = await loadCanvaConfig();
    } catch {
      canvaConfig = null;
    }
    updateCanvaConnectButton();
    await completeCanvaAuthorization();
    updateCanvaConnectButton();
    await discoverProviders();
    if (initializationMessage) {
      setStatus(initializationMessage, initializationMessage.startsWith("Canva is connected") ? "success" : "error", false);
    }
  }

  initialize();
})();
