import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteRoot = path.resolve(projectRoot, process.env.SITE_ROOT || ".");
const readSiteFile = (file) => readFileSync(path.join(siteRoot, file), "utf8");
const home = readSiteFile("index.html");
const downloads = readSiteFile("downloads/index.html");
const privacy = readSiteFile("privacy/index.html");
const terms = readSiteFile("terms/index.html");
const contact = readSiteFile("contact/index.html");
const workbench = readSiteFile("workbench/index.html");

test("homepage has complete share and search metadata", () => {
  assert.match(home, /<title>[^<]+<\/title>/);
  assert.match(home, /<meta name="description" content="[^"]{50,160}">/);
  assert.match(home, /<link rel="canonical" href="https:\/\/listhubpro\.wiki\/">/);
  assert.match(home, /<meta property="og:image" content="https:\/\/listhubpro\.wiki\/assets\/img\/creator-vault-social-card\.png">/);
  assert.match(home, /<meta name="twitter:card" content="summary_large_image">/);

  const schema = home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(schema, "homepage JSON-LD is present");
  assert.equal(JSON.parse(schema[1])["@type"], "WebSite");
});

test("affiliate recommendations are disclosed and use the registered tag", () => {
  const links = [...home.matchAll(/<a class="gear-pick-link" href="([^"]+)"[^>]*rel="([^"]+)"/g)];
  assert.equal(links.length, 6);
  for (const [, href, rel] of links) {
    const url = new URL(href.replaceAll("&amp;", "&"));
    assert.equal(url.hostname, "www.amazon.com");
    assert.equal(url.searchParams.get("tag"), "citygreenscap-20");
    const relations = rel.split(/\s+/);
    assert.ok(relations.includes("sponsored"));
    assert.ok(relations.includes("nofollow"));
    assert.ok(relations.includes("noopener"));
  }
  assert.match(home, /As an Amazon Associate I earn from qualifying purchases\./);
  assert.doesNotMatch(home, /★★★★★|\$19|class="stars"/);
});

test("download page exposes accessible status and direct file fallbacks", () => {
  assert.match(downloads, /<title>Creator downloads \| Creator Vault<\/title>/);
  assert.match(downloads, /<meta name="description" content="[^"]{50,160}">/);
  assert.match(downloads, /<link rel="canonical" href="https:\/\/listhubpro\.wiki\/downloads\/">/);
  assert.match(downloads, /<meta property="og:image" content="https:\/\/listhubpro\.wiki\/assets\/img\/creator-vault-social-card\.png">/);
  const schema = downloads.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(schema, "download page JSON-LD is present");
  assert.equal(JSON.parse(schema[1])["@type"], "CollectionPage");
  assert.match(downloads, /role="status" aria-live="polite"/);
  assert.match(downloads, /Preparing your downloads/);
  assert.match(downloads, /Ready — your downloads are available below/);
  assert.match(downloads, /The download links are still available/);
  assert.match(downloads, /data-gated-file="creator-os-guide\.pdf"/);
  assert.match(downloads, /download-gate-config\.js/);

  const pdfLinks = [...downloads.matchAll(/href="(\/assets\/downloads\/[^"]+\.pdf)" download/g)];
  assert.equal(pdfLinks.length, 2);
  for (const [, href] of pdfLinks) {
    assert.ok(existsSync(path.join(siteRoot, href.slice(1))), `download exists: ${href}`);
  }

  assert.ok(existsSync(path.join(siteRoot, "assets/downloads/creator-os-bundle.zip")));
  assert.match(downloads, /href="\/assets\/downloads\/creator-os-guide\.html">Read online/);
  assert.match(downloads, /href="\/assets\/downloads\/creator-growth-kit\.html">Read online/);

  for (const file of ["creator-os-guide.html", "creator-growth-kit.html"]) {
    const guide = readSiteFile(`assets/downloads/${file}`);
    assert.match(guide, /<meta name="description" content="[^"]{50,160}">/);
    assert.ok(guide.includes(`<link rel="canonical" href="https://listhubpro.wiki/assets/downloads/${file}">`));
  }
});

test("Cloudflare download verification is configured for the live domain", () => {
  const config = readSiteFile("assets/js/download-gate-config.js");
  assert.match(config, /siteKey: "0x[A-Za-z0-9]+"/);
  assert.match(config, /endpoint: "https:\/\/creator-vault-download-gate\.krishantlakmal\.workers\.dev\/download"/);
  assert.match(privacy, /Cloudflare Turnstile protects the normal download flow/);
});

test("AI Workbench accepts a visitor Groq key and explains direct API use", () => {
  assert.match(home, /href="\/workbench\/">AI Workbench/);
  assert.match(workbench, /<title>AI Workbench \| Creator Vault<\/title>/);
  assert.match(workbench, /href="\/workbench\/" aria-current="page"/);
  assert.match(workbench, /id="groq-api-key"/);
  assert.match(workbench, /id="set-api-key"/);
  assert.match(workbench, /id="clear-api-key"/);
  assert.match(workbench, /openai\/gpt-oss-120b/);
  assert.match(workbench, /directly to Groq/);
  assert.match(workbench, /charges may apply/);
  assert.match(workbench, /browser extensions, and developer tools/i);
  assert.doesNotMatch(workbench, /FreeLLMAPI|WORKBENCH_ACCESS_TOKEN|Cloudflare Worker/);
  assert.match(workbench, /assistant\.js/);
  assert.match(workbench, /href="\/privacy\/"/);
  const assistant = readSiteFile("assets/js/assistant.js");
  assert.match(assistant, /https:\/\/api\.groq\.com\/openai\/v1\/chat\/completions/);
  assert.match(assistant, /Authorization/);
  assert.match(assistant, /openai\/gpt-oss-120b/);
  assert.match(assistant, /sessionStorage/);
  assert.doesNotMatch(assistant, /apiKey\s*[,}]\s*JSON\.stringify\(state\)/);
  assert.match(privacy, /AI Workbench saves conversations in your browser's local storage/);
  assert.match(privacy, /sent directly from your browser to Groq's API/);
  assert.match(privacy, /not saved with chats or in local storage/);
  assert.match(privacy, /currently has per-token pricing/);
  assert.match(terms, /AI Workbench can produce inaccurate/);
  assert.match(terms, /any charges or limits applied by Groq/);
  const setup = readFileSync(path.join(projectRoot, "docs/ai-workbench.md"), "utf8");
  assert.match(setup, /stored in this tab's `sessionStorage`/);
  assert.match(setup, /charges may apply/);
});

test("legal and contact pages are published with the supplied address", () => {
  assert.match(privacy, /<title>Privacy Policy \| Creator Vault<\/title>/);
  assert.match(privacy, /GitHub Pages/);
  assert.match(privacy, /Amazon Associates/);
  assert.match(privacy, /Google Fonts/);
  assert.match(terms, /<title>Terms of Use \| Creator Vault<\/title>/);
  assert.match(terms, /without a promise of audience growth, sales, income/);
  assert.match(contact, /<title>Contact \| Creator Vault<\/title>/);
  assert.match(contact, /href="mailto:contact@listhubpro\.wiki"/);
  for (const page of [home, downloads]) {
    assert.match(page, /href="\/privacy\/"/);
    assert.match(page, /href="\/terms\/"/);
    assert.match(page, /href="\/contact\/"/);
  }
});

test("published PDFs and archives are real, non-empty files", () => {
  for (const file of ["creator-os-guide.pdf", "creator-growth-kit.pdf"]) {
    const target = path.join(siteRoot, "assets/downloads", file);
    const bytes = readFileSync(target);
    assert.ok(bytes.length > 10_000, `${file} has content`);
    assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-", `${file} has a PDF header`);
    assert.ok(bytes.subarray(-32).toString("ascii").includes("%%EOF"), `${file} has a PDF trailer`);
  }

  for (const file of ["creator-os-bundle.zip", "creator-growth-kit.zip"]) {
    const target = path.join(siteRoot, "assets/downloads", file);
    const bytes = readFileSync(target);
    assert.equal(bytes.subarray(0, 2).toString("ascii"), "PK", `${file} has a ZIP header`);
    assert.ok(statSync(target).size > 1_000, `${file} has content`);
  }
});

test("robots, sitemap, share art, and production exclusions are configured", () => {
  const robots = readSiteFile("robots.txt");
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Sitemap: https:\/\/listhubpro\.wiki\/sitemap\.xml/);
  assert.equal(readSiteFile("CNAME").trim(), "listhubpro.wiki");

  const sitemap = path.join(siteRoot, "sitemap.xml");
  if (process.env.SITE_ROOT) {
    assert.ok(existsSync(sitemap), "Jekyll generated the sitemap");
    const sitemapContents = readFileSync(sitemap, "utf8");
    assert.match(sitemapContents, /https:\/\/listhubpro\.wiki\/downloads\//);
    assert.doesNotMatch(sitemapContents, /aboutme|flake-it-till-you-make-it|sample-markdown/);
    assert.equal(existsSync(path.join(siteRoot, "aboutme/index.html")), false);
  }

  const image = readFileSync(path.join(siteRoot, "assets/img/creator-vault-social-card.png"));
  assert.equal(image.subarray(0, 4).toString("hex"), "89504e47");
  assert.equal(image.readUInt32BE(16), 1200);
  assert.equal(image.readUInt32BE(20), 630);
  assert.ok(existsSync(path.join(siteRoot, "assets/img/creator-vault-mark.svg")));
  const icon = readFileSync(path.join(siteRoot, "assets/img/creator-vault-mark.png"));
  assert.equal(icon.subarray(0, 4).toString("hex"), "89504e47");
  assert.equal(icon.readUInt32BE(16), 180);
  assert.equal(icon.readUInt32BE(20), 180);

  const config = readFileSync(path.join(projectRoot, "_config.yml"), "utf8");
  assert.match(config, /url: "https:\/\/listhubpro\.wiki"/);
  assert.match(config, /jekyll-sitemap/);
  assert.match(config, /- _posts\//);
  assert.match(config, /- aboutme\.md/);
  assert.match(config, /- assets\/img\/404-southpark\.jpg/);
  if (process.env.SITE_ROOT) {
    for (const demoAsset of ["avatar-icon.png", "404-southpark.jpg", "path.jpg", "thumb.png", "crepe.jpg", "bgimage.png"]) {
      assert.equal(existsSync(path.join(siteRoot, "assets/img", demoAsset)), false, `${demoAsset} is not published`);
    }
  }
});

test("important same-site links resolve to files in the published site", () => {
  const pages = [home, downloads, privacy, terms, contact, workbench, readSiteFile("404.html")];
  for (const html of pages) {
    const links = [...html.matchAll(/(?:href|src)="([^"]+)"/g)];
    for (const [, value] of links) {
      const url = new URL(value, "https://creator-vault.test");
      if (url.origin !== "https://creator-vault.test" || url.pathname === "/") continue;
      const relativePath = decodeURIComponent(url.pathname.slice(1));
      const target = path.resolve(siteRoot, relativePath);
      assert.ok(target.startsWith(`${siteRoot}${path.sep}`), `local path stays in site: ${value}`);
      const candidates = [
        target,
        path.join(target, "index.html"),
        `${target}.html`
      ];
      assert.ok(candidates.some(existsSync), `local link resolves: ${value}`);
    }
  }
});

test("404 page is branded, useful, and excluded from search indexing", () => {
  const notFound = readSiteFile("404.html");
  assert.match(notFound, /<meta name="robots" content="noindex,follow">/);
  assert.match(notFound, /href="\/downloads\/">Browse downloads/);
  assert.doesNotMatch(notFound, /southpark|whoops/i);
});
