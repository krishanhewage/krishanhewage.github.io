const MAX_BODY_BYTES = 24 * 1024;
const MAX_MESSAGES = 16;
const MAX_MESSAGE_LENGTH = 8_000;

function jsonResponse(status, body, corsHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function readJsonBody(request) {
  const declaredLength = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return { error: "too-large" };
  }

  const reader = request.body?.getReader();
  if (!reader) return { error: "invalid" };
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return { error: "too-large" };
      }
      chunks.push(value);
    }
  } catch {
    return { error: "invalid" };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { error: "invalid" };
  }
}

function isValidMessages(messages) {
  return Array.isArray(messages) &&
    messages.length > 0 &&
    messages.length <= MAX_MESSAGES &&
    messages.every((message) =>
      message &&
      (message.role === "user" || message.role === "assistant") &&
      typeof message.content === "string" &&
      message.content.trim().length > 0 &&
      message.content.length <= MAX_MESSAGE_LENGTH
    );
}

function makeChatUrl(baseUrl) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }
  return new URL("chat/completions", `${parsed.toString().replace(/\/+$/, "")}/`);
}

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN;
    if (!allowedOrigin) {
      return jsonResponse(503, { error: "The AI endpoint is not configured." });
    }

    const origin = request.headers.get("Origin");
    if (origin !== allowedOrigin) {
      return jsonResponse(403, { error: "Origin is not allowed." });
    }

    const corsHeaders = {
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Workbench-Token",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin"
    };
    const url = new URL(request.url);
    if (url.pathname !== "/chat") {
      return jsonResponse(404, { error: "Not found." }, corsHeaders);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== "POST") {
      return jsonResponse(405, { error: "Method not allowed." }, corsHeaders);
    }
    if (!env.WORKBENCH_ACCESS_TOKEN) {
      return jsonResponse(503, { error: "The AI endpoint is not configured." }, corsHeaders);
    }
    if (request.headers.get("X-Workbench-Token") !== env.WORKBENCH_ACCESS_TOKEN) {
      return jsonResponse(401, { error: "A valid access token is required." }, corsHeaders);
    }
    if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
      return jsonResponse(415, { error: "Send a JSON request." }, corsHeaders);
    }

    const body = await readJsonBody(request);
    if (body.error === "too-large") {
      return jsonResponse(413, { error: "The message is too large." }, corsHeaders);
    }
    if (body.error || !isValidMessages(body.value?.messages)) {
      return jsonResponse(400, { error: "Provide a valid conversation with user and assistant messages." }, corsHeaders);
    }

    const chatUrl = makeChatUrl(env.FREELLMAPI_BASE_URL || "");
    if (!chatUrl || !env.FREELLMAPI_API_KEY) {
      return jsonResponse(503, { error: "The AI provider is not configured on the server." }, corsHeaders);
    }

    let upstream;
    try {
      upstream = await fetch(chatUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.FREELLMAPI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: env.FREELLMAPI_MODEL || "auto",
          messages: body.value.messages
        }),
        signal: AbortSignal.timeout(45_000)
      });
    } catch {
      console.error("FreeLLMAPI request failed.");
      return jsonResponse(502, { error: "The AI service is temporarily unreachable." }, corsHeaders);
    }

    if (!upstream.ok) {
      console.error("FreeLLMAPI returned HTTP", upstream.status);
      return jsonResponse(502, { error: "The AI service rejected the request. Check its server configuration." }, corsHeaders);
    }

    let result;
    try {
      result = await upstream.json();
    } catch {
      return jsonResponse(502, { error: "The AI service returned an invalid response." }, corsHeaders);
    }
    const reply = result?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      return jsonResponse(502, { error: "The AI service returned an empty response." }, corsHeaders);
    }

    return jsonResponse(200, { reply }, corsHeaders);
  }
};
