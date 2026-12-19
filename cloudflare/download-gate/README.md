# Cloudflare download verification

The downloads page uses a Cloudflare Turnstile widget and the `creator-vault-download-gate` Worker. The page submits the one-time token to the Worker; the Worker verifies it with Cloudflare and only proxies the three allowlisted downloads after successful verification.

The public site key and Worker endpoint are in `assets/js/download-gate-config.js`. The `TURNSTILE_SECRET` is stored as a Worker secret and must never be committed or shared in chat. The Turnstile widget is restricted to `listhubpro.wiki`. This setup works with Namecheap DNS; it does not require moving nameservers to Cloudflare.

## Updating or redeploying

1. Authenticate Wrangler if needed: `npx wrangler login`.
2. Deploy the Worker from the repository root:

   ```powershell
   npx wrangler deploy --config cloudflare/download-gate/wrangler.toml
   ```

3. If the Turnstile secret is rotated, update the Worker secret through the Cloudflare dashboard or run:

   ```powershell
   npx wrangler secret put TURNSTILE_SECRET --config cloudflare/download-gate/wrangler.toml
   ```

   Enter the secret only at Wrangler's prompt. Never put it in this repository or send it in chat. If the public site key or Worker URL changes, update `assets/js/download-gate-config.js` and redeploy the site.

This is bot friction, not private-file access control: the PDFs and ZIP are also publicly hosted by GitHub Pages and exist in the public repository. Anyone with a direct file or repository URL can bypass the challenge. To restrict access rather than deter casual automation, the assets must be moved out of the public repository and served from private storage such as a private R2 bucket.
