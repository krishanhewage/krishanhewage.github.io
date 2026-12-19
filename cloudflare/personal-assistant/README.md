# AI Workbench setup

The static `/workbench/` page saves conversations in the visitor's browser and sends messages only after they submit them. The included Cloudflare Worker is a small server-side proxy: it keeps the FreeLLMAPI key out of the browser and forwards requests to FreeLLMAPI's OpenAI-compatible chat-completions endpoint.

**FreeLLMAPI is self-hosted software, not an API service hosted by this website.** Its documented default base URL (`http://localhost:3001/v1`) is reachable only from the machine running it. A Cloudflare Worker cannot reach your computer's `localhost`; deploy FreeLLMAPI on a server with a reachable HTTPS address, or configure a secure HTTPS tunnel. See the [official chat completions reference](https://github.com/tashfeenahmed/freellmapi/blob/main/docs/en/api/01-rest-api.md).

## Deploy the Worker

1. Install Node.js and Wrangler, then sign in: `npx wrangler login`.
2. Edit `wrangler.toml`: keep `ALLOWED_ORIGIN` set to the exact published site origin and set `FREELLMAPI_BASE_URL` to your own HTTPS API base URL ending in `/v1`. The Worker appends `/chat/completions`; do not include that path in the base URL. Never use a URL supplied by a browser request.
3. Deploy from the repository root:

   ```powershell
   npx wrangler deploy --config cloudflare/personal-assistant/wrangler.toml
   ```

4. Generate a long random access token in a password manager. Add it and the unified key from your FreeLLMAPI dashboard as Worker secrets. Wrangler prompts for each value; do not put either token in a command, source file, or chat:

   ```powershell
   npx wrangler secret put FREELLMAPI_API_KEY --config cloudflare/personal-assistant/wrangler.toml
   npx wrangler secret put WORKBENCH_ACCESS_TOKEN --config cloudflare/personal-assistant/wrangler.toml
   ```

5. In `assets/js/assistant-config.js`, set `endpoint` to the deployed Worker URL ending in `/chat` (for example, your own `workers.dev` URL). Publish the static site after changing it. The model defaults to FreeLLMAPI's `auto` router; change `FREELLMAPI_MODEL` in the Worker vars only if you want a specific model.
6. Open the Workbench, enter the access token when prompted, and unlock it for that browser tab. It is held in `sessionStorage` only and is not included in conversation history.

The Worker accepts only HTTPS provider base URLs and the configured site origin, and requires the separate Workbench token on every chat request. It validates request size and message roles, limits conversation context, disables caching, and does not return provider error bodies or log prompts.

## Protect your personal endpoint

CORS is a browser restriction, not authentication: other clients can call a public Worker directly and spoof an `Origin` header. The required Workbench token provides an additional gate, but anyone with that token can use the endpoint. Keep it private, rotate it if exposed, and add a Cloudflare rate limit for `POST /chat` as defense in depth. Do not rely on an undisclosed URL as access control.

## Local checks

Run the Workbench and Worker tests from the repository root:

```powershell
node --test scripts/site-validation.test.mjs scripts/personal-assistant-worker.test.mjs
```

The AI page remains in a clear setup-needed state until the endpoint is configured; it does not return sample or simulated answers.
