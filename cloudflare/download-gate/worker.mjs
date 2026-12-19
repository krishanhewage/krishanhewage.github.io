const DOWNLOADS = Object.freeze({
  "creator-os-guide.pdf": {
    path: "/assets/downloads/creator-os-guide.pdf",
    contentType: "application/pdf"
  },
  "creator-growth-kit.pdf": {
    path: "/assets/downloads/creator-growth-kit.pdf",
    contentType: "application/pdf"
  },
  "creator-os-bundle.zip": {
    path: "/assets/downloads/creator-os-bundle.zip",
    contentType: "application/zip"
  }
});

function response(status, body, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin"
    };

    if (request.headers.get("Origin") !== env.ALLOWED_ORIGIN) {
      return response(403, { error: "Origin is not allowed." }, {});
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/download") {
      return response(404, { error: "Not found." }, corsHeaders);
    }

    if (!env.TURNSTILE_SECRET) {
      return response(503, { error: "Download verification is not configured." }, corsHeaders);
    }

    let form;
    try {
      form = await request.formData();
    } catch (error) {
      console.error("Could not read download request:", error);
      return response(400, { error: "Invalid download request." }, corsHeaders);
    }

    const filename = form.get("file");
    const token = form.get("token");
    const download = typeof filename === "string" ? DOWNLOADS[filename] : null;
    if (!download || typeof token !== "string" || token.length === 0) {
      return response(400, { error: "A valid file and verification token are required." }, corsHeaders);
    }

    const verificationBody = new URLSearchParams({
      secret: env.TURNSTILE_SECRET,
      response: token
    });
    const remoteIp = request.headers.get("CF-Connecting-IP");
    if (remoteIp) verificationBody.set("remoteip", remoteIp);

    let verification;
    try {
      const verificationResponse = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        { method: "POST", body: verificationBody }
      );
      if (!verificationResponse.ok) {
        console.error("Turnstile verification returned", verificationResponse.status);
        return response(502, { error: "Verification service is unavailable." }, corsHeaders);
      }
      verification = await verificationResponse.json();
    } catch (error) {
      console.error("Turnstile verification failed:", error);
      return response(502, { error: "Verification service is unavailable." }, corsHeaders);
    }

    if (
      verification.success !== true ||
      verification.hostname !== env.ALLOWED_HOSTNAME ||
      verification.action !== "download"
    ) {
      return response(403, { error: "Verification was not accepted." }, corsHeaders);
    }

    let assetResponse;
    try {
      assetResponse = await fetch(new URL(download.path, env.DOWNLOAD_ORIGIN), { redirect: "manual" });
    } catch (error) {
      console.error("Download origin request failed:", error);
      return response(502, { error: "The download is temporarily unavailable." }, corsHeaders);
    }

    if (!assetResponse.ok) {
      console.error("Download origin returned", assetResponse.status, download.path);
      return response(502, { error: "The download is temporarily unavailable." }, corsHeaders);
    }

    return new Response(assetResponse.body, {
      headers: {
        ...corsHeaders,
        "Content-Type": download.contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }
};
