# Cloudflare download verification

The downloads page can use Cloudflare Turnstile to slow automated downloads. The integration stays inactive until its site key, Worker URL, and Worker secret are configured.

## Configure it

1. In Cloudflare, create a Turnstile widget for `listhubpro.wiki` and copy its **site key** and **secret key**.
2. Deploy the Worker from the repository root. If Wrangler is not installed or signed in, install it and authenticate first:

   ```powershell
   npx wrangler login
   npx wrangler secret put TURNSTILE_SECRET --config cloudflare/download-gate/wrangler.toml
   npx wrangler deploy --config cloudflare/download-gate/wrangler.toml
   ```

   Enter the secret only at Wrangler's prompt. Never put it in this repository or send it in chat.
3. Copy the Worker URL ending in `/download` and the Turnstile **site key** into `assets/js/download-gate-config.js`:

   ```js
   window.CREATOR_VAULT_DOWNLOAD_GATE = Object.freeze({
     siteKey: "YOUR_PUBLIC_SITE_KEY",
     endpoint: "https://YOUR-WORKER.workers.dev/download"
   });
   ```

4. Commit and deploy the updated config. Test each file on the live downloads page.

The Worker verifies each single-use Turnstile token server-side and only accepts the three named downloads. Turnstile works with the domain's current Namecheap DNS; no nameserver change is required.

This is bot friction, not private-file access control: the PDFs and ZIP are also publicly hosted by GitHub Pages and exist in the public repository. Anyone with a direct file or repository URL can bypass the challenge. To restrict access rather than deter casual automation, the assets must be moved out of the public repository and served from private storage such as a private R2 bucket.
