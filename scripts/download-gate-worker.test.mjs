import assert from "node:assert/strict";
import test from "node:test";
import worker from "../cloudflare/download-gate/worker.mjs";

const env = {
  ALLOWED_ORIGIN: "https://listhubpro.wiki",
  ALLOWED_HOSTNAME: "listhubpro.wiki",
  DOWNLOAD_ORIGIN: "https://listhubpro.wiki",
  TURNSTILE_SECRET: "test-secret"
};

function request(file, token = "test-token", origin = env.ALLOWED_ORIGIN) {
  return new Request("https://worker.test/download", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({ file, token })
  });
}

function jsonResponse(body) {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" }
  });
}

test("download gate rejects failed Turnstile tokens before fetching a file", async () => {
  const originalFetch = globalThis.fetch;
  let downloadRequests = 0;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/siteverify")) return jsonResponse({ success: false });
    downloadRequests += 1;
    return new Response("unexpected");
  };

  try {
    const result = await worker.fetch(request("creator-os-guide.pdf"), env);
    assert.equal(result.status, 403);
    assert.equal(downloadRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("download gate serves only an allowlisted file after valid verification", async () => {
  const originalFetch = globalThis.fetch;
  let downloadUrl = "";
  let downloadRequestInit;
  globalThis.fetch = async (input, init) => {
    if (String(input).includes("/siteverify")) {
      return jsonResponse({
        success: true,
        hostname: env.ALLOWED_HOSTNAME,
        action: "download"
      });
    }
    downloadUrl = String(input);
    downloadRequestInit = init;
    return new Response("verified PDF", { status: 200 });
  };

  try {
    const result = await worker.fetch(request("creator-os-guide.pdf"), env);
    assert.equal(result.status, 200);
    assert.equal(await result.text(), "verified PDF");
    assert.equal(downloadUrl, `${env.DOWNLOAD_ORIGIN}/assets/downloads/creator-os-guide.pdf`);
    assert.equal(downloadRequestInit.redirect, "manual");
    assert.match(result.headers.get("Content-Disposition"), /attachment/);

    const invalidFile = await worker.fetch(request("README.md"), env);
    assert.equal(invalidFile.status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("download gate rejects upstream redirects without following them", async () => {
  const originalFetch = globalThis.fetch;
  let downloadRequests = 0;
  globalThis.fetch = async (input, init) => {
    if (String(input).includes("/siteverify")) {
      return jsonResponse({
        success: true,
        hostname: env.ALLOWED_HOSTNAME,
        action: "download"
      });
    }

    downloadRequests += 1;
    assert.equal(init.redirect, "manual");
    return new Response(null, {
      status: 302,
      headers: { Location: "https://example.com/untrusted-download" }
    });
  };

  try {
    const result = await worker.fetch(request("creator-os-guide.pdf"), env);
    assert.equal(result.status, 502);
    assert.equal(downloadRequests, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("download gate rejects requests from other origins", async () => {
  const result = await worker.fetch(request("creator-os-guide.pdf", "test-token", "https://example.com"), env);
  assert.equal(result.status, 403);
});
