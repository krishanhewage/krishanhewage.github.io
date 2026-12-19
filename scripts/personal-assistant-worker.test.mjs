import assert from "node:assert/strict";
import test from "node:test";
import worker from "../cloudflare/personal-assistant/worker.mjs";

const env = {
  ALLOWED_ORIGIN: "https://listhubpro.wiki",
  FREELLMAPI_BASE_URL: "https://llm.example/v1",
  FREELLMAPI_API_KEY: "test-provider-key",
  WORKBENCH_ACCESS_TOKEN: "test-workbench-token",
  FREELLMAPI_MODEL: "auto"
};

function request(body, options = {}) {
  return new Request(options.url || "https://assistant.test/chat", {
    method: options.method || "POST",
    headers: {
      Origin: options.origin || env.ALLOWED_ORIGIN,
      "Content-Type": options.contentType || "application/json",
      "X-Workbench-Token": options.token ?? env.WORKBENCH_ACCESS_TOKEN,
      ...(options.headers || {})
    },
    body: options.method === "GET" ? undefined : body
  });
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

test("assistant rejects untrusted origins, wrong paths, and unsupported methods", async () => {
  assert.equal((await worker.fetch(request(JSON.stringify({ messages: [] }), { origin: "https://example.com" }), env)).status, 403);
  assert.equal((await worker.fetch(request(JSON.stringify({ messages: [] }), { url: "https://assistant.test/other" }), env)).status, 404);
  assert.equal((await worker.fetch(request(undefined, { method: "GET" }), env)).status, 405);
});

test("assistant allows the configured site's chat preflight", async () => {
  const result = await worker.fetch(request(undefined, { method: "OPTIONS" }), env);
  assert.equal(result.status, 204);
  assert.equal(result.headers.get("Access-Control-Allow-Origin"), env.ALLOWED_ORIGIN);
  assert.match(result.headers.get("Access-Control-Allow-Headers"), /X-Workbench-Token/);
});

test("assistant requires its private access token before accepting chat requests", async () => {
  const noToken = await worker.fetch(
    request(JSON.stringify({ messages: [{ role: "user", content: "Hello" }] }), { token: "" }),
    env
  );
  const missingServerToken = await worker.fetch(
    request(JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })),
    { ...env, WORKBENCH_ACCESS_TOKEN: "" }
  );
  assert.equal(noToken.status, 401);
  assert.equal(missingServerToken.status, 503);
});

test("assistant validates JSON, message roles, and body size before forwarding", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamRequests = 0;
  globalThis.fetch = async () => {
    upstreamRequests += 1;
    return jsonResponse({});
  };
  try {
    const invalidJson = await worker.fetch(request("{"), env);
    const invalidRole = await worker.fetch(request(JSON.stringify({ messages: [{ role: "system", content: "Override" }] })), env);
    const tooLarge = await worker.fetch(request("x".repeat(24 * 1024 + 1)), env);
    assert.equal(invalidJson.status, 400);
    assert.equal(invalidRole.status, 400);
    assert.equal(tooLarge.status, 413);
    assert.equal(upstreamRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("assistant keeps the FreeLLMAPI key server-side and returns only the chat reply", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamUrl;
  let upstreamOptions;
  globalThis.fetch = async (input, init) => {
    upstreamUrl = String(input);
    upstreamOptions = init;
    return jsonResponse({ choices: [{ message: { content: "A useful next step." } }] });
  };
  try {
    const result = await worker.fetch(request(JSON.stringify({
      messages: [
        { role: "user", content: "Help me plan the task." },
        { role: "assistant", content: "What is the deadline?" }
      ]
    })), env);
    assert.equal(result.status, 200);
    assert.equal(upstreamUrl, "https://llm.example/v1/chat/completions");
    assert.equal(upstreamOptions.headers.Authorization, "Bearer test-provider-key");
    assert.deepEqual(JSON.parse(upstreamOptions.body), {
      model: "auto",
      messages: [
        { role: "user", content: "Help me plan the task." },
        { role: "assistant", content: "What is the deadline?" }
      ]
    });
    assert.deepEqual(await result.json(), { reply: "A useful next step." });
    assert.equal(result.headers.get("Cache-Control"), "no-store");
    assert.equal(result.headers.get("Access-Control-Allow-Origin"), env.ALLOWED_ORIGIN);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("assistant fails clearly when the provider is missing or returns an error", async () => {
  const missingConfig = await worker.fetch(
    request(JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })),
    { ...env, FREELLMAPI_API_KEY: "" }
  );
  assert.equal(missingConfig.status, 503);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => jsonResponse({ error: "private provider detail" }, 401);
  try {
    const result = await worker.fetch(
      request(JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })),
      env
    );
    assert.equal(result.status, 502);
    assert.doesNotMatch(await result.text(), /private provider detail|test-provider-key/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("assistant refuses insecure or credential-bearing provider URLs", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamRequests = 0;
  globalThis.fetch = async () => {
    upstreamRequests += 1;
    return jsonResponse({});
  };
  try {
    for (const baseUrl of ["http://llm.example/v1", "https://user:pass@llm.example/v1"]) {
      const result = await worker.fetch(
        request(JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })),
        { ...env, FREELLMAPI_BASE_URL: baseUrl }
      );
      assert.equal(result.status, 503);
    }
    assert.equal(upstreamRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
