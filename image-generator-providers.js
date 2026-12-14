(() => {
  const FAL_WORKER_URL = "https://rootaccess-image-generator.rootakess.workers.dev";
  const AI_HORDE_API = "https://aihorde.net/api/v2";

  async function fetchWithTimeout(url, timeoutMs = 5000) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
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
