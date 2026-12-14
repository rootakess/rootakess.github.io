(() => {
  const HORDE_ANONYMOUS_KEY = "0000000000";
  const CLIENT_AGENT = "RootAccessImageStudio:1.0:rootakess.github.io";
  const POLL_INTERVAL_MS = 4000;
  const HORDE_REQUEST_TIMEOUT_MS = 9 * 60 * 1000;
  const FAL_REQUEST_TIMEOUT_MS = 20 * 60 * 1000;
  const providers = Array.isArray(window.IMAGE_GENERATOR_PROVIDERS)
    ? window.IMAGE_GENERATOR_PROVIDERS
    : [];
  const hordeProvider = providers.find((provider) => provider.id === "horde");

  const form = document.getElementById("generator-form");
  const promptInput = document.getElementById("prompt");
  const count = document.getElementById("character-count");
  const consent = document.getElementById("privacy-consent");
  const consentLabel = document.getElementById("consent-label");
  const generateButton = document.getElementById("generate-button");
  const providerSelect = document.getElementById("provider-select");
  const providerInfo = document.getElementById("provider-info");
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
    if (resetConsent) consent.checked = false;
    generateButton.disabled = false;
  }

  async function discoverProviders() {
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
      seedLabel.textContent = generation.seed ? `Seed: ${generation.seed}` : "Generated with fal.ai FLUX Schnell";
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

  async function pollRequest(request, submittedAt, promptText) {
    if (activeRequest !== request) return;
    const timeout = request.provider.id === "fal"
      ? FAL_REQUEST_TIMEOUT_MS
      : HORDE_REQUEST_TIMEOUT_MS;
    if (Date.now() - submittedAt >= timeout) {
      finishRequest(`This ${request.provider.name} request is taking longer than expected.`, "error");
      return;
    }

    try {
      if (request.provider.id === "fal") {
        await pollFalRequest(request, submittedAt, promptText);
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
      const submission = selectedProvider.id === "fal"
        ? await submitFalRequest(selectedProvider, promptText, imageSize)
        : await submitHordeRequest(promptText, selectedDimensions);
      const requestId = selectedProvider.id === "fal" ? submission.requestId : submission.id;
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

  discoverProviders();
})();
