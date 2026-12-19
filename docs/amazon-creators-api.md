# Amazon Creator Gear Search

The homepage's Creator Gear search uses live results from the US Amazon catalog through the Amazon Creators API. Product titles, images, and any displayed price come from the API; the site does not include invented or hard-coded product listings. The GitHub Pages site stays static, while a small Cloudflare Worker keeps API credentials off the browser.

## Deploy the search worker

1. Confirm your Associates tracking ID is valid for the US marketplace (`www.amazon.com`) and that your Creators API account has US marketplace access.
2. Install or run [Wrangler](https://developers.cloudflare.com/workers/wrangler/) from the repository root and deploy:

   ```sh
   npx wrangler deploy
   ```

3. Add the three deployment secrets to the Worker. Use the API client ID and secret from Associates Central, and your actual US tracking ID:

   ```sh
   npx wrangler secret put CREATORS_API_CLIENT_ID
   npx wrangler secret put CREATORS_API_CLIENT_SECRET
   npx wrangler secret put AMAZON_ASSOCIATE_TAG
   ```

   Enter each value only in the Wrangler prompt; do not put credentials in the repository or website source.

4. In `index.html`, set `data-api-endpoint` on `#amazon-search-form` to the deployed Worker URL plus `/api/search`, for example `https://creator-vault-amazon-search.<your-account>.workers.dev/api/search`.
5. Commit and push the static-site change so the normal GitHub Pages deployment publishes the configured endpoint.

`wrangler.toml` allows browser requests only from `https://krishanhewage.github.io`. If the site moves to another origin, update `ALLOWED_ORIGIN` there and redeploy. The default Login with Amazon token URL is the North America endpoint documented for credential version 3.1; change `LWA_TOKEN_URL` in the Worker configuration if your issued Creators API credentials specify a different regional token endpoint.

The worker calls `SearchItems` with the US marketplace and the configured `partnerTag`. It uses Amazon's vended product links unchanged, returns only a small product projection, and marks responses `no-store`; it does not persist product data or prices. Each result set includes the retrieval time for prices and availability. If credentials, marketplace approval, or the endpoint are not configured, live search reports that clearly rather than showing sample products.

## Amazon disclosure

The page displays the statement “As an Amazon Associate I earn from qualifying purchases.” Prices and availability can change; shoppers are directed to Amazon to confirm current details.

## Test

Run the isolated worker tests without Amazon credentials or network access:

```sh
node --test worker/amazon-search.test.mjs
```
