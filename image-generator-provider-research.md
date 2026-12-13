# Image generator provider research

Updated 2026-12-14. This research supports the provider registry in `image-generator-providers.js`. Provider availability is checked when the generator page opens; the first available provider in priority order is selected automatically. A provider is not silently changed after a request starts because services differ in cost and data handling.

## How text-to-image generation works

Text-to-image systems encode a prompt into model features, then use a trained generative model to turn a noise representation into image pixels. Diffusion and flow-based models iteratively refine that representation; fewer inference steps and smaller output dimensions usually reduce processing work, while queue congestion and provider capacity determine how long a request waits before generation starts. The browser sends the prompt and chosen image shape to a provider API, polls its request status, then displays and downloads the returned image.

## Provider comparison

| Provider | Availability and speed | Price | Requirements and trade-offs | Integration |
| --- | --- | --- | --- | --- |
| **fal.ai — FLUX.1 Schnell** | Model documentation describes 1–4 inference steps. It uses a hosted queue, so no provider can promise a fixed completion time. | Currently about **$0.003 per megapixel**, rounded up to the nearest megapixel. | fal.ai API account and key; key must stay in a server-side Worker. Prompts are processed by fal.ai. The Worker disables request-history payload storage and requests one-hour generated-file expiration; this is not zero-data-retention. | Implemented through the Cloudflare Worker. Auto-selected first when its health check succeeds. Worker URL must be configured in `image-generator-providers.js`. |
| **AI Horde** | Community volunteer workers; anonymous requests have lower priority and waits can be long. | Free for anonymous use. | No personal key, but anonymous prompts/results are shared with LAION for dataset improvement. | Implemented as a fallback; availability checks for active `stable_diffusion` workers. |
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
