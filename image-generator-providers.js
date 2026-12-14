(() => {
  const FAL_WORKER_URL = "https://rootaccess-image-generator.rootakess.workers.dev";
  const AI_HORDE_API = "https://aihorde.net/api/v2";
  let canvaAccessToken = "";
  let canvaTokenExpiresAt = 0;

  async function fetchWithTimeout(url, timeoutMs = 5000, options = {}) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...options,
        cache: "no-store",
        signal: controller.signal
      });
    } finally {
      window.clearTimeout(timeout);
    }
  }

  window.IMAGE_GENERATOR_PROVIDERS = [
    {
      id: "fal",
      name: "fal.ai — FLUX Schnell",
      priority: 1,
      workerUrl: FAL_WORKER_URL,
      costLabel: "Paid · about $0.003 per megapixel",
      privacyTitle: "fal.ai privacy and cost",
      privacyMessage: "Your prompt is sent to fal.ai for generation. This app disables request-history payload storage and requests generated files expire after one hour, but this is not zero-data-retention. Generation is billed to the site's fal.ai account. Do not enter private or confidential information.",
      consentText: "I understand that my prompt is sent to fal.ai and generation is billed to the site's account. I will not enter personal or confidential information.",
      queueNote: "Powered by FLUX.1 Schnell. The provider can still queue requests, so completion time is not guaranteed.",
      async checkAvailability() {
        const baseUrl = FAL_WORKER_URL.replace(/\/+$/, "");
        if (!baseUrl) {
          return { available: false, reason: "Cloudflare Worker URL is not configured." };
        }

        try {
          const response = await fetchWithTimeout(`${baseUrl}/health`);
          if (!response.ok) return { available: false, reason: `Worker returned ${response.status}.` };
          const health = await response.json();
          const available = health.available === true &&
            health.configured === true &&
            health.model === "fal-ai/flux/schnell";
          return {
            available,
            reason: available ? "" : "Worker is not configured or fal.ai is unreachable."
          };
        } catch {
          return { available: false, reason: "Worker health check failed." };
        }
      }
    },
    {
      id: "canva",
      name: "Canva AI — image generation",
      priority: 3,
      workerUrl: FAL_WORKER_URL,
      costLabel: "Uses your Canva AI credits",
      privacyTitle: "Canva AI privacy and credits",
      privacyMessage: "Your prompt is sent to Canva and generation uses the connected Canva account's AI credits. Canva's preview API returns a temporary image URL valid for 24 hours. Do not enter private or confidential information.",
      consentText: "I understand that my prompt is sent to Canva and generation uses credits from my connected Canva account. I will not enter personal or confidential information.",
      queueNote: "Canva's image-generation API is in preview. Your account must have the image_generation capability; generated image links expire after 24 hours.",
      setAccessToken(accessToken, expiresIn = 0) {
        canvaAccessToken = typeof accessToken === "string" ? accessToken : "";
        canvaTokenExpiresAt = Date.now() + Math.max(0, Number(expiresIn) - 30) * 1000;
      },
      getAccessToken() {
        if (!canvaAccessToken || Date.now() >= canvaTokenExpiresAt) {
          this.setAccessToken("");
          return "";
        }
        return canvaAccessToken;
      },
      async checkAvailability() {
        try {
          const configResponse = await fetchWithTimeout(`${FAL_WORKER_URL}/api/canva/config`);
          if (!configResponse.ok) {
            return { available: false, reason: `Canva backend returned ${configResponse.status}.` };
          }
          const config = await configResponse.json();
          if (config.configured !== true) {
            return { available: false, reason: "Canva credentials are not configured on the Worker." };
          }
        } catch {
          return { available: false, reason: "Could not reach the Canva image backend." };
        }

        const accessToken = this.getAccessToken();
        if (!accessToken) {
          return { available: false, reason: "Connect a Canva account with image-generation access." };
        }

        try {
          const response = await fetchWithTimeout(
            `${FAL_WORKER_URL}/api/canva/capabilities`,
            5000,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (!response.ok) {
            return { available: false, reason: `Canva access check returned ${response.status}. Reconnect your account if needed.` };
          }
          const result = await response.json();
          return {
            available: result.available === true,
            reason: result.available === true
              ? ""
              : result.reason || "This Canva account does not have image-generation access."
          };
        } catch {
          return { available: false, reason: "Could not check Canva image-generation access." };
        }
      }
    },
    {
      id: "glm",
      name: "GLM-Image — Zhipu AI",
      priority: 4,
      workerUrl: FAL_WORKER_URL,
      costLabel: "Paid · ¥0.1 per image",
      privacyTitle: "GLM-Image privacy and cost",
      privacyMessage: "Your prompt is sent to Zhipu AI's BigModel API. Generation is billed to the site's BigModel account at the currently published GLM-Image rate of ¥0.1 per image. The returned image link is temporary and expires after 30 days. Do not enter private or confidential information.",
      consentText: "I understand that my prompt is sent to Zhipu AI and the generation is billed to the site's BigModel account. I will not enter personal or confidential information.",
      queueNote: "Uses the GLM-Image HD model. Generation may take around 20 seconds; availability and processing time depend on the BigModel API.",
      async checkAvailability() {
        try {
          const response = await fetchWithTimeout(`${FAL_WORKER_URL}/api/glm/config`);
          if (!response.ok) {
            return { available: false, reason: `GLM-Image backend returned ${response.status}.` };
          }
          const config = await response.json();
          const available = config.configured === true && config.model === "glm-image";
          return {
            available,
            reason: available ? "" : "The GLM-Image API key is not configured on the Worker."
          };
        } catch {
          return { available: false, reason: "Could not reach the GLM-Image backend." };
        }
      }
    },
    {
      id: "openrouter",
      name: "OpenRouter — Nano Banana 3",
      priority: 5,
      workerUrl: FAL_WORKER_URL,
      costLabel: "Paid · model pricing varies",
      privacyTitle: "OpenRouter privacy and cost",
      privacyMessage: "Your prompt is sent to OpenRouter and then Google Nano Banana 3. Generation is billed to the site's OpenRouter account; the selected resolution affects cost. Generated image links expire after 24 hours. Do not enter private or confidential information.",
      consentText: "I understand that my prompt is sent to OpenRouter and Google, generation is billed to the site's account, and 8K may cost more. I will not enter personal or confidential information.",
      queueNote: "Uses Google Nano Banana 3 through OpenRouter. Select output resolution and optional transparent background; prices depend on resolution and OpenRouter routing.",
      async checkAvailability() {
        try {
          const response = await fetchWithTimeout(`${FAL_WORKER_URL}/api/openrouter/config`);
          if (!response.ok) {
            return { available: false, reason: `OpenRouter backend returned ${response.status}.` };
          }
          const config = await response.json();
          const available = config.configured === true &&
            config.model === "google/gemini-nano-banana-3";
          return {
            available,
            reason: available ? "" : "The OpenRouter API key is not configured on the Worker."
          };
        } catch {
          return { available: false, reason: "Could not reach the OpenRouter image backend." };
        }
      }
    },
    {
      id: "deepai",
      name: "DeepAI — text to image",
      priority: 6,
      workerUrl: FAL_WORKER_URL,
      costLabel: "Uses DeepAI plan credits or wallet",
      privacyTitle: "DeepAI privacy and cost",
      privacyMessage: "Your prompt is sent to DeepAI's Text-to-Image API. Usage is charged to the account that owns the Worker key and depends on its plan and selected model. Do not enter private or confidential information.",
      consentText: "I understand that my prompt is sent to DeepAI and generation uses the site's DeepAI allowance or wallet balance. I will not enter personal or confidential information.",
      queueNote: "Uses DeepAI's standard Text-to-Image API. Generation mode can be selected; model availability and price depend on the DeepAI account.",
      async checkAvailability() {
        try {
          const response = await fetchWithTimeout(`${FAL_WORKER_URL}/api/deepai/config`);
          if (!response.ok) {
            return { available: false, reason: `DeepAI backend returned ${response.status}.` };
          }
          const config = await response.json();
          const available = config.configured === true && config.model === "text2img";
          return {
            available,
            reason: available ? "" : "The DeepAI API key is not configured on the Worker."
          };
        } catch {
          return { available: false, reason: "Could not reach the DeepAI image backend." };
        }
      }
    },
    {
      id: "horde",
      name: "AI Horde — community queue",
      priority: 2,
      apiBase: AI_HORDE_API,
      costLabel: "Free · anonymous",
      privacyTitle: "AI Horde privacy",
      privacyMessage: "Your prompt is sent to AI Horde and processed by volunteer workers. Anonymous generations are shared with LAION for dataset improvement. Prompts and images are not private; do not enter personal or confidential information.",
      consentText: "I understand that my prompt goes to AI Horde and anonymous generated images are shared with LAION for dataset improvement. I will not enter personal or confidential information.",
      queueNote: "AI Horde is a free volunteer service. Anonymous requests have lower queue priority, so wait times can be unpredictable.",
      async checkAvailability() {
        try {
          const response = await fetchWithTimeout(
            `${AI_HORDE_API}/status/models?type=image&min_count=1`
          );
          if (!response.ok) return { available: false, reason: `AI Horde returned ${response.status}.` };
          const models = await response.json();
          const defaultModel = models.find((model) => model.name === "stable_diffusion");
          const available = Boolean(defaultModel && defaultModel.count > 0);
          return {
            available,
            reason: available ? "" : "No workers are currently serving stable_diffusion."
          };
        } catch {
          return { available: false, reason: "AI Horde availability check failed." };
        }
      }
    }
  ];
})();
