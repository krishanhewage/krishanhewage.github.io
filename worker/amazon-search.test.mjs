import assert from "node:assert/strict";
import test from "node:test";
import { handleSearchRequest } from "./amazon-search.mjs";

const origin = "https://krishanhewage.github.io";
const configuredEnv = (overrides = {}) => ({
  ALLOWED_ORIGIN: origin,
  CREATORS_API_CLIENT_ID: "test-client-" + Math.random(),
  CREATORS_API_CLIENT_SECRET: "test-secret",
  AMAZON_ASSOCIATE_TAG: "creatorvault-20",
  ...overrides
});

function request(url, requestOrigin = origin, method = "GET") {
  return new Request(url, { method, headers: requestOrigin ? { Origin: requestOrigin } : {} });
}

test("validates the query before requesting Amazon", async () => {
  let calls = 0;
  const response = await handleSearchRequest(
    request("https://worker.example/api/search?q=%20"),
    configuredEnv(),
    async () => { calls += 1; }
  );

  assert.equal(response.status, 400);
  assert.equal(calls, 0);
  assert.equal((await response.json()).error, "Search terms must be between 2 and 120 characters.");
});

test("rejects requests from origins other than the configured site", async () => {
  let calls = 0;
  const response = await handleSearchRequest(
    request("https://worker.example/api/search?q=microphone", "https://attacker.example"),
    configuredEnv(),
    async () => { calls += 1; }
  );

  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});

test("searches the US catalog and returns only safe affiliate product fields", async () => {
  const calls = [];
  const env = configuredEnv();
  const fakeFetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("/auth/o2/token")) {
      return Response.json({ access_token: "unit-test-token", expires_in: 3600 });
    }
    return Response.json({
      searchResult: {
        items: [{
          asin: "b012345678",
          detailPageURL: "https://www.amazon.com/dp/B012345678?tag=creatorvault-20&linkCode=ogi",
          itemInfo: {
            title: { displayValue: "Studio microphone" },
            byLineInfo: { brand: { displayValue: "Example Audio" } },
            features: { displayValues: ["USB-C connection", "Cardioid pickup"] }
          },
          images: { primary: { medium: { url: "https://m.media-amazon.com/images/example.jpg" } } },
          offersV2: { listings: [{ isBuyBoxWinner: true, price: { money: { displayAmount: "$49.99" } } }] }
        }, {
          asin: "invalid",
          detailPageURL: "https://www.amazon.com/dp/invalid?tag=creatorvault-20",
          itemInfo: { title: { displayValue: "Invalid product" } }
        }, {
          asin: "C012345678",
          detailPageURL: "https://www.amazon.com/dp/C012345678?tag=another-store-20",
          itemInfo: { title: { displayValue: "Wrong tracking tag" } }
        }]
      }
    });
  };

  const response = await handleSearchRequest(
    request("https://worker.example/api/search?q=studio%20microphone"),
    env,
    fakeFetch
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.equal(Number.isNaN(Date.parse(body.checkedAt)), false);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].title, "Studio microphone");
  assert.equal(body.items[0].price, "$49.99");
  assert.equal(body.items[0].detailPageUrl, "https://www.amazon.com/dp/B012345678?tag=creatorvault-20&linkCode=ogi");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "https://creatorsapi.amazon/catalog/v1/searchItems");
  assert.equal(calls[1].options.headers["x-marketplace"], "www.amazon.com");
  const apiPayload = JSON.parse(calls[1].options.body);
  assert.equal(apiPayload.partnerTag, "creatorvault-20");
  assert.equal(apiPayload.keywords, "studio microphone");
  assert.equal(apiPayload.itemCount, 8);
  assert.equal(JSON.stringify(body).includes("test-secret"), false);
});

test("reports a missing US tracking ID without exposing secrets or calling upstream", async () => {
  let calls = 0;
  const response = await handleSearchRequest(
    request("https://worker.example/api/search?q=webcam"),
    configuredEnv({ AMAZON_ASSOCIATE_TAG: "" }),
    async () => { calls += 1; }
  );

  assert.equal(response.status, 503);
  assert.equal(calls, 0);
  assert.equal((await response.json()).error, "The Amazon US tracking ID is missing or invalid. Use the plain tracking ID from Amazon Associates.");
});

test("reports missing Creators API credentials without exposing secret values", async () => {
  let calls = 0;
  const response = await handleSearchRequest(
    request("https://worker.example/api/search?q=webcam"),
    configuredEnv({ CREATORS_API_CLIENT_SECRET: "" }),
    async () => { calls += 1; }
  );

  assert.equal(response.status, 503);
  assert.equal(calls, 0);
  assert.equal((await response.json()).error, "Amazon Creators API client credentials are missing. Check the client ID and client secret Worker secrets.");
});

test("trims surrounding whitespace from the US tracking ID", async () => {
  const env = configuredEnv({ AMAZON_ASSOCIATE_TAG: "  creatorvault-20  " });
  const fakeFetch = async (url) => {
    if (String(url).includes("/auth/o2/token")) {
      return Response.json({ access_token: "unit-test-token", expires_in: 3600 });
    }
    return Response.json({
      searchResult: {
        items: [{
          asin: "b012345678",
          detailPageURL: "https://www.amazon.com/dp/B012345678?tag=creatorvault-20",
          itemInfo: { title: { displayValue: "Studio microphone" } }
        }]
      }
    });
  };
  const response = await handleSearchRequest(
    request("https://worker.example/api/search?q=webcam"),
    env,
    fakeFetch
  );

  assert.equal(response.status, 200);
  assert.equal((await response.json()).items[0].detailPageUrl, "https://www.amazon.com/dp/B012345678?tag=creatorvault-20");
});

test("reports Amazon authentication status without returning upstream response details", async () => {
  const response = await handleSearchRequest(
    request("https://worker.example/api/search?q=webcam"),
    configuredEnv(),
    async () => new Response("sensitive upstream response", { status: 401 })
  );
  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(body.error, "Amazon authentication failed (HTTP 401). Check the Creators API Client ID and Client Secret.");
  assert.equal(JSON.stringify(body).includes("sensitive upstream response"), false);
});

test("reports Amazon catalog authorization status without returning upstream response details", async () => {
  const response = await handleSearchRequest(
    request("https://worker.example/api/search?q=webcam"),
    configuredEnv(),
    async (url) => {
      if (String(url).includes("/auth/o2/token")) {
        return Response.json({ access_token: "unit-test-token", expires_in: 3600 });
      }
      return new Response("sensitive upstream response", { status: 403 });
    }
  );
  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(body.error, "Amazon Creators API search failed (HTTP 403). Check that US marketplace access is enabled.");
  assert.equal(JSON.stringify(body).includes("sensitive upstream response"), false);
});

test("adds CORS headers to successful preflight requests", async () => {
  const response = await handleSearchRequest(
    request("https://worker.example/api/search", origin, "OPTIONS"),
    configuredEnv()
  );

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, OPTIONS");
});
