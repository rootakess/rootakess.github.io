# Image generator API worker

This Cloudflare Worker proxies image requests to fal.ai's `fal-ai/flux/schnell` model, Canva's image-generation API, Zhipu AI's GLM-Image API, Google Nano Banana 3 through OpenRouter, and DeepAI's Text-to-Image API. Provider credentials stay in Worker secrets and are never sent to the public GitHub Pages app.

## Setup

1. Create a fal.ai account and API key. Set an account spending limit before making the Worker public. FLUX.1 Schnell is currently billed at about **$0.003 per megapixel**; fal.ai rounds image billing up to the nearest megapixel.
2. Install Node.js and sign in to Cloudflare:

   ```sh
   npx wrangler login
   ```

3. From this directory, add the key as a Cloudflare secret. Do not paste it into chat, source files, or GitHub:

   ```sh
   npx wrangler secret put FAL_KEY
   ```

4. Deploy the Worker:

   ```sh
   npx wrangler deploy
   ```

5. Copy the `workers.dev` URL Wrangler prints and set it as `FAL_WORKER_URL` in the `image-generator-providers.js` provider registry. The page checks `/health` when opened and automatically prefers fal.ai when the Worker is reachable; otherwise it falls back to AI Horde.

The Worker accepts requests only from `https://rootakess.github.io`, limits generation submissions to three per minute per IP (Cloudflare's edge rate limits are approximate), fixes the model and generation settings, and enables the model safety checker. Set a billing limit with fal.ai as an additional safeguard.

Prompts and generated media are sent to fal.ai. The Worker disables request-history payload storage with `X-Fal-Store-IO: 0` and requests generated-file expiration after one hour. This does not constitute zero-data-retention; do not submit private or confidential information. Review [fal.ai's privacy policy](https://fal.ai/legal/privacy-policy) and [data-retention documentation](https://fal.ai/docs/documentation/model-apis/media-expiration).

If Wrangler reports that the rate-limit namespace ID is already in use, change `namespace_id` in `wrangler.toml` to another integer unique to the Cloudflare account.

## Canva preview integration

The Canva provider uses the OAuth authorization-code flow. The browser requests `asset:write` and `profile:read`; Canva users also need the `image_generation` capability. The Worker exchanges authorization codes using its `CANVA_CLIENT_ID` and `CANVA_CLIENT_SECRET` secrets. It does not persist user access tokens; the browser holds the short-lived token in memory for the current page session.

1. In the Canva Developer Portal, enable the Image Generation preview API and the `asset:write` and `profile:read` scopes for a public or private app. Add this exact redirect URL:

   ```text
   https://rootakess.github.io/image-generator.html
   ```

2. From this directory, store the app credentials as Worker secrets. Wrangler prompts for each value:

   ```sh
   npx wrangler secret put CANVA_CLIENT_ID
   npx wrangler secret put CANVA_CLIENT_SECRET
   ```

3. Deploy the Worker:

   ```sh
   npx wrangler deploy
   ```

4. Open `canva-ai-setup.html` on the site and follow its connect flow.

Canva labels this API as a preview and says public Canva apps using it cannot pass review or be made available to all Canva users. Each image generation consumes credits from the connected user's Canva AI allowance, and returned image URLs expire after 24 hours. Do not treat this as an anonymous or universally available free provider.

## GLM-Image integration

The GLM-Image provider calls BigModel's synchronous image-generation endpoint using the `glm-image` model. The API key is stored as the `GLM_API_KEY` Worker secret. The Worker maps the generator's square, landscape, and portrait choices to GLM-Image-supported dimensions, enables watermarking, and returns the generated-image URL. BigModel documents a current price of **¥0.1 per generation** and result URLs that expire after 30 days; check the official pricing before use.

1. Create a BigModel account and API key, then add the key as a Worker secret from this directory:

   ```sh
   npx wrangler secret put GLM_API_KEY
   ```

2. Deploy the Worker:

   ```sh
   npx wrangler deploy
   ```

3. Open `glm-ai-setup.html` on the site and review the current price and data handling before generating.

The shared Worker rate limit applies to GLM-Image submissions as well. The page marks GLM-Image available when the API key is configured; the first generation will confirm that the key and account access are valid.

## OpenRouter image integration

The OpenRouter provider calls its Images API with Google Nano Banana 3. The generator offers 1K, 2K, 4K, and 8K resolution choices plus a transparent-background option. Pricing varies by resolution and OpenRouter routing; the API usage response may report the cost. Generated image URLs expire after 24 hours. Layer decomposition is not exposed by this integration.

1. Create an OpenRouter API key, add account credits or billing, and set a spending limit.
2. Store the key as a Worker secret from this directory:

   ```sh
   npx wrangler secret put OPENROUTER_API_KEY
   ```

3. Deploy the Worker:

   ```sh
   npx wrangler deploy
   ```

4. Open `openrouter-ai-setup.html` on the site and review the current model pricing and data handling before generating.

The shared Worker rate limit applies to OpenRouter image submissions. The API key remains server-side; prompts are sent to OpenRouter and then Google for generation.

## DeepAI image integration

The DeepAI provider calls the `text2img` endpoint and supports the `standard`, `hd`, `genius`, and `super_genius` generation modes. The generator sends the selected prompt and image dimensions. DeepAI's API-key access requires an active Pro subscription; usage is drawn from monthly allowances and then wallet balance, with charges depending on the selected mode. Check DeepAI's current pricing and account terms before use.

1. Create a DeepAI API key and verify API access and billing in your account.
2. Store the key as a Worker secret from this directory:

   ```sh
   npx wrangler secret put DEEPAI_API_KEY
   ```

3. Deploy the Worker:

   ```sh
   npx wrangler deploy
   ```

4. Open `deepai-setup.html` on the site and review the current pricing and data handling before generating.

The shared Worker rate limit applies to DeepAI submissions. The key stays server-side; prompts are sent to DeepAI for generation.
