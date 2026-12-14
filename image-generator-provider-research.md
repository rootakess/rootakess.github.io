# Image generator provider research

Updated 2026-12-14. This research supports the provider registry in `image-generator-providers.js`. Provider availability is checked when the generator page opens; the first available provider in priority order is selected automatically. A provider is not silently changed after a request starts because services differ in cost and data handling.

## How text-to-image generation works

Text-to-image systems encode a prompt into model features, then use a trained generative model to turn a noise representation into image pixels. Diffusion and flow-based models iteratively refine that representation; fewer inference steps and smaller output dimensions usually reduce processing work, while queue congestion and provider capacity determine how long a request waits before generation starts. The browser sends the prompt and chosen image shape to a provider API, polls its request status, then displays and downloads the returned image.

## Provider comparison

| Provider | Availability and speed | Price | Requirements and trade-offs | Integration |
| --- | --- | --- | --- | --- |
| **fal.ai — FLUX.1 Schnell** | Model documentation describes 1–4 inference steps. It uses a hosted queue, so no provider can promise a fixed completion time. | Currently about **$0.003 per megapixel**, rounded up to the nearest megapixel. | fal.ai API account and key; key must stay in a server-side Worker. Prompts are processed by fal.ai. The Worker disables request-history payload storage and requests one-hour generated-file expiration; this is not zero-data-retention. | Implemented through the Cloudflare Worker. Auto-selected first when its health check succeeds. Worker URL must be configured in `image-generator-providers.js`. |
| **AI Horde** | Community volunteer workers; anonymous requests have lower priority and waits can be long. | Free for anonymous use. | No personal key, but anonymous prompts/results are shared with LAION for dataset improvement. | Implemented as a fallback; availability checks for active `stable_diffusion` workers. |
| **Canva AI** | Asynchronous image-generation jobs; wait time depends on Canva. | Uses the connected user's Canva AI credit allowance. | Requires a Canva Developer app, OAuth authorization, and the user's `image_generation` capability. The endpoint is in preview; Canva says public Canva apps using it cannot pass review or be made available to all users. | Implemented through the Cloudflare Worker. User access tokens are held in browser memory only; the app client secret stays in Worker secrets. |
| **GLM-Image — Zhipu AI** | Synchronous generation, typically around 20 seconds for HD. | Currently listed at **¥0.1 per image**. | Requires a BigModel API key; generated image URLs expire after 30 days. | Implemented through the Cloudflare Worker. The key stays in Worker secrets and the provider uses the shared generation rate limit. |
| **OpenRouter — Nano Banana 3** | Synchronous image generation and editing via the OpenRouter Images API. | Varies by resolution and OpenRouter routing; the API usage response may report the cost. | Requires an OpenRouter API key and billing configuration. Offers 1K/2K/4K/8K and transparent background; returned image URLs expire after 24 hours. Layer decomposition is not exposed by this integration. | Implemented through the Cloudflare Worker using `OPENROUTER_API_KEY`; supports prompt-to-image generation, resolution selection, and transparent backgrounds. |
| **DeepAI — Text-to-Image** | Synchronous image generation through the `text2img` endpoint. | Pro allowances apply; additional usage is mode-dependent (DeepAI currently lists **$0.01 standard**, **$0.08 Genius**, and **$0.25 Super Genius 2K**). | API-key access requires an active DeepAI Pro subscription; usage is charged against monthly allowances and then wallet balance. Supports standard, HD, Genius, and Super Genius modes. | Implemented through the Cloudflare Worker using `DEEPAI_API_KEY`; the key stays server-side and requests use the shared rate limit. |
| **Replicate — FLUX Schnell** | Hosted predictions; the model is described as optimized for speed, but inference still depends on queue and hardware availability. | Replicate currently lists **$3 per 1,000 output images** for this model. | Requires a Replicate account/token and a secure backend. | Researched, not integrated. It would need a separate adapter and backend secret. |

## Sources

- [fal.ai FLUX.1 Schnell API and model schema](https://fal.ai/models/fal-ai/flux/schnell/api)
- [fal.ai pricing](https://fal.ai/pricing)
- [fal.ai privacy policy](https://fal.ai/legal/privacy-policy)
- [fal.ai request and media retention controls](https://fal.ai/docs/documentation/model-apis/media-expiration)
- [fal.ai queue API](https://fal.ai/docs/documentation/model-apis/inference/queue)
- [fal.ai Cloudflare/server-side proxy guidance](https://fal.ai/docs/documentation/model-apis/inference/proxy-setup)
- [Replicate FLUX Schnell model](https://replicate.com/black-forest-labs/flux-schnell)
- [Replicate pricing](https://replicate.com/pricing)
- [AI Horde API documentation](https://aihorde.net/api/swagger.json)
- [Canva image-generation API](https://www.canva.dev/docs/apps/rest-apis/reference/generations/create-image-generation-job/)
- [Canva OAuth documentation](https://www.canva.dev/docs/apps/rest-apis/authentication/)
- [Canva account capabilities](https://www.canva.dev/docs/apps/rest-apis/reference/users/get-user-capabilities/)
- [GLM-Image model and pricing](https://docs.bigmodel.cn/cn/guide/models/image-generation/glm-image)
- [BigModel image-generation API](https://docs.bigmodel.cn/api-reference/%E6%A8%A1%E5%9E%8B-api/%E5%9B%BE%E5%83%8F%E7%94%9F%E6%88%90)
- [OpenRouter Nano Banana 3 model and pricing](https://openrouter.ai/google/gemini-nano-banana-3)
- [OpenRouter Image Generation API](https://openrouter.ai/docs/guides/overview/multimodal/image-generation)
- [DeepAI Text-to-Image API documentation](https://deepai.org/docs#ai-image-generator)
- [DeepAI Text-to-Image model page and pricing](https://deepai.org/machine-learning-model/text2img)
- [DeepAI pricing](https://deepai.org/pricing)
