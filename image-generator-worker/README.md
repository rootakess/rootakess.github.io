# Image generator API worker

This Cloudflare Worker proxies image requests to fal.ai's `fal-ai/flux/schnell` model. The fal.ai API key stays in a Worker secret and is never sent to the browser. The public GitHub Pages app is not connected until the Worker is deployed and its URL is added to `image-generator-providers.js`.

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
