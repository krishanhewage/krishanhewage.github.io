const AMAZON_ORIGIN = "https://www.amazon.com";
const CREATORS_API_URL = "https://creatorsapi.amazon/catalog/v1/searchItems";
const DEFAULT_TOKEN_URL = "https://api.amazon.com/auth/o2/token";
const tokenCache = new Map();

class UpstreamError extends Error {
  constructor(status, phase) {
    super("Creators API request failed");
    this.status = status;
    this.phase = phase;
  }
}

function jsonResponse(body, status, corsOrigin) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  if (corsOrigin) {
    headers.set("access-control-allow-origin", corsOrigin);
    headers.set("vary", "Origin");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function getVendedProductLink(item, asin, partnerTag) {
  if (typeof item.detailPageURL !== "string") return "";
  try {
    const url = new URL(item.detailPageURL);
    const productPath = new RegExp("^/(?:dp|gp/product)/" + asin + "(?:/|$)", "i");
    if (url.origin !== AMAZON_ORIGIN || url.searchParams.get("tag") !== partnerTag || !productPath.test(url.pathname)) {
      return "";
    }
    return item.detailPageURL;
  } catch {
    return "";
  }
}

function getTextValue(attribute) {
  const value = attribute && attribute.displayValue;
  return typeof value === "string" ? value : "";
}

function mapProduct(item, partnerTag) {
  const asin = typeof item.asin === "string" ? item.asin.toUpperCase() : "";
  const title = getTextValue(item.itemInfo && item.itemInfo.title);
  if (!/^[A-Z0-9]{10}$/.test(asin) || !title) return null;
  const detailPageUrl = getVendedProductLink(item, asin, partnerTag);
  if (!detailPageUrl) return null;

  const primaryImage = item.images && item.images.primary;
  const image = primaryImage && (primaryImage.medium || primaryImage.large || primaryImage.small);
  const imageUrl = image && typeof image.url === "string" && image.url.startsWith("https://m.media-amazon.com/")
    ? image.url
    : "";
  const byLineInfo = item.itemInfo && item.itemInfo.byLineInfo;
  const brand = getTextValue(byLineInfo && (byLineInfo.brand || byLineInfo.manufacturer));
  const featureValues = item.itemInfo && item.itemInfo.features && item.itemInfo.features.displayValues;
  const features = Array.isArray(featureValues)
    ? featureValues.filter((feature) => typeof feature === "string").slice(0, 2)
    : [];
  const listings = item.offersV2 && item.offersV2.listings;
  const listing = Array.isArray(listings)
    ? listings.find((offer) => offer && offer.isBuyBoxWinner) || listings.find((offer) => offer && offer.price)
    : null;
  const money = listing && listing.price && listing.price.money;
  const price = money && typeof money.displayAmount === "string" ? money.displayAmount : "";

  return {
    asin,
    title,
    brand,
    imageUrl,
    features,
    price,
    detailPageUrl
  };
}

async function getAccessToken(env, fetchImpl) {
  const cacheKey = env.CREATORS_API_CLIENT_ID;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60000) return cached.value;

  const tokenResponse = await fetchImpl(env.LWA_TOKEN_URL || DEFAULT_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: env.CREATORS_API_CLIENT_ID,
      client_secret: env.CREATORS_API_CLIENT_SECRET,
      scope: "creatorsapi::default"
    })
  });
  if (!tokenResponse.ok) throw new UpstreamError(tokenResponse.status, "authentication");

  let tokenBody;
  try {
    tokenBody = await tokenResponse.json();
  } catch {
    throw new UpstreamError(502, "authentication");
  }
  if (typeof tokenBody.access_token !== "string" || !tokenBody.access_token) {
    throw new UpstreamError(502, "authentication");
  }

  const expiresIn = Number(tokenBody.expires_in);
  tokenCache.set(cacheKey, {
    value: tokenBody.access_token,
    expiresAt: Date.now() + (Number.isFinite(expiresIn) ? expiresIn : 3600) * 1000
  });
  return tokenBody.access_token;
}

export async function handleSearchRequest(request, env, fetchImpl = fetch) {
  const origin = request.headers.get("Origin");
  const allowedOrigin = env.ALLOWED_ORIGIN;
  if (origin && origin !== allowedOrigin) {
    return jsonResponse({ error: "This site is not allowed to use the product search." }, 403);
  }

  if (request.method === "OPTIONS") {
    if (!origin || !allowedOrigin) {
      return jsonResponse({ error: "Cross-origin search is not configured." }, 403);
    }
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": allowedOrigin,
        "access-control-allow-methods": "GET, OPTIONS",
        "access-control-max-age": "86400",
        "cache-control": "no-store",
        "vary": "Origin"
      }
    });
  }

  const url = new URL(request.url);
  if (url.pathname !== "/api/search") return jsonResponse({ error: "Not found." }, 404);
  if (request.method !== "GET") return jsonResponse({ error: "Use GET to search products." }, 405, origin);

  const keywords = (url.searchParams.get("q") || "").trim();
  if (keywords.length < 2 || keywords.length > 120) {
    return jsonResponse({ error: "Search terms must be between 2 and 120 characters." }, 400, origin);
  }

  const partnerTag = (env.AMAZON_ASSOCIATE_TAG || "").trim();
  if (!env.CREATORS_API_CLIENT_ID || !env.CREATORS_API_CLIENT_SECRET) {
    return jsonResponse({
      error: "Amazon Creators API client credentials are missing. Check the client ID and client secret Worker secrets."
    }, 503, origin);
  }
  if (!/^[A-Za-z0-9-]{1,64}$/.test(partnerTag)) {
    return jsonResponse({
      error: "The Amazon US tracking ID is missing or invalid. Use the plain tracking ID from Amazon Associates."
    }, 503, origin);
  }

  try {
    const accessToken = await getAccessToken(env, fetchImpl);
    const apiResponse = await fetchImpl(CREATORS_API_URL, {
      method: "POST",
      headers: {
        authorization: "Bearer " + accessToken,
        "content-type": "application/json",
        "x-marketplace": "www.amazon.com"
      },
      body: JSON.stringify({
        keywords,
        searchIndex: "All",
        itemCount: 8,
        marketplace: "www.amazon.com",
        partnerTag,
        resources: [
          "images.primary.medium",
          "itemInfo.title",
          "itemInfo.byLineInfo",
          "itemInfo.features",
          "offersV2.listings.isBuyBoxWinner",
          "offersV2.listings.price"
        ]
      })
    });
    if (!apiResponse.ok) throw new UpstreamError(apiResponse.status, "catalog search");

    let body;
    try {
      body = await apiResponse.json();
    } catch {
      throw new UpstreamError(502, "catalog search");
    }
    const items = body && body.searchResult && body.searchResult.items;
    if (!Array.isArray(items)) throw new UpstreamError(502, "catalog search");
    const products = items.map((item) => mapProduct(item, partnerTag)).filter(Boolean);
    if (items.length > 0 && products.length === 0) throw new UpstreamError(502, "catalog search");

    return jsonResponse({
      checkedAt: new Date().toISOString(),
      items: products
    }, 200, origin);
  } catch (error) {
    if (error instanceof UpstreamError) {
      const status = error.status === 429 ? 503 : 502;
      const errorMessage = error.phase === "authentication"
        ? "Amazon authentication failed (HTTP " + error.status + "). Check the Creators API Client ID and Client Secret."
        : "Amazon Creators API search failed (HTTP " + error.status + "). Check that US marketplace access is enabled.";
      return jsonResponse({ error: errorMessage }, status, origin);
    }
    return jsonResponse({ error: "Amazon product search is temporarily unavailable. Please try again shortly." }, 502, origin);
  }
}

export default {
  async fetch(request, env) {
    return handleSearchRequest(request, env);
  }
};
