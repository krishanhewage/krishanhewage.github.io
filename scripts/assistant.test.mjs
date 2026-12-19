import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = readFileSync(new URL("../assets/js/assistant.js", import.meta.url), "utf8");

function createWorkbench(fetch, sessionValues = new Map()) {
  const elements = new Map();
  const makeElement = () => {
    const listeners = new Map();
    const classes = new Set();
    return {
      children: [],
      dataset: {},
      disabled: false,
      hidden: false,
      scrollHeight: 40,
      scrollTop: 0,
      style: {},
      value: "",
      classList: {
        add: (...names) => names.forEach((name) => classes.add(name)),
        remove: (...names) => names.forEach((name) => classes.delete(name)),
        toggle: (name, force) => {
          if (force === undefined ? !classes.has(name) : force) classes.add(name);
          else classes.delete(name);
        }
      },
      addEventListener: (type, listener) => listeners.set(type, listener),
      append(...children) {
        this.children.push(...children);
      },
      click() {
        if (!this.disabled) listeners.get("click")?.({ preventDefault() {} });
      },
      dispatchEvent: (event) => listeners.get(event.type)?.(event),
      focus() {},
      replaceChildren() {
        this.children = [];
      },
      setAttribute() {},
      submit(event = { preventDefault() {} }) {
        listeners.get("submit")?.(event);
      }
    };
  };
  const byId = (selector) => {
    if (!elements.has(selector)) elements.set(selector, makeElement());
    return elements.get(selector);
  };
  const document = {
    createElement: makeElement,
    querySelector: byId,
    querySelectorAll: () => []
  };
  const saved = new Map();
  const localStorage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value)
  };
  const sessionStorage = {
    getItem: (key) => sessionValues.get(key) ?? null,
    setItem: (key, value) => sessionValues.set(key, value),
    removeItem: (key) => sessionValues.delete(key)
  };

  vm.runInNewContext(script, {
    document,
    Event,
    fetch,
    localStorage,
    sessionStorage,
    window: {}
  });
  return { elements, localStorage, sessionValues };
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test("Workbench accepts Enter and keeps the key in this tab, not in chat storage", async () => {
  let requestUrl;
  let requestOptions;
  const workbench = createWorkbench(async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "A clear next step." } }] })
    };
  });
  const get = (id) => workbench.elements.get(`#${id}`);
  const key = "gsk_test_private_key";
  get("groq-api-key").value = key;
  get("groq-api-key").dispatchEvent({
    type: "keydown",
    key: "Enter",
    preventDefault() {}
  });
  assert.equal(workbench.sessionValues.get("creator-vault-workbench-groq-key"), key);

  get("message-input").value = "Help me plan.";
  get("message-input").dispatchEvent(new Event("input"));
  get("composer").submit();
  await settle();

  assert.equal(requestUrl, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(requestOptions.headers.Authorization, `Bearer ${key}`);
  assert.deepEqual(JSON.parse(requestOptions.body), {
    model: "openai/gpt-oss-120b",
    messages: [{ role: "user", content: "Help me plan." }]
  });
  const savedChats = workbench.localStorage.getItem("creator-vault-workbench-v1");
  assert.doesNotMatch(savedChats, /gsk_test_private_key/);
  assert.match(savedChats, /Help me plan\./);

  const reloaded = createWorkbench(async () => {}, workbench.sessionValues);
  assert.equal(reloaded.elements.get("#groq-api-key").hidden, true);
  assert.equal(reloaded.elements.get("#clear-api-key").hidden, false);
  assert.match(reloaded.elements.get("#api-key-status").textContent, /session storage/);

  get("clear-api-key").click();
  assert.equal(workbench.sessionValues.has("creator-vault-workbench-groq-key"), false);
  get("message-input").value = "Another message";
  get("message-input").dispatchEvent(new Event("input"));
  assert.equal(get("send-button").disabled, true);
  assert.match(get("api-key-status").textContent, /never saved with chats or in local storage/);
});

test("Workbench reports Groq usage limits without exposing provider response details", async () => {
  const workbench = createWorkbench(async () => ({
    ok: false,
    status: 429,
    json: async () => ({ error: { message: "private provider detail" } })
  }));
  const get = (id) => workbench.elements.get(`#${id}`);
  get("groq-api-key").value = "gsk_test_key";
  get("set-api-key").click();
  get("message-input").value = "Hello";
  get("message-input").dispatchEvent(new Event("input"));
  get("composer").submit();
  await settle();

  assert.match(get("assistant-error").textContent, /rate limit or usage limit/);
  assert.doesNotMatch(get("assistant-error").textContent, /private provider detail|gsk_test_key/);
});

test("Workbench keeps the key on a Groq 403 and shows a redacted permission detail", async () => {
  const key = "gsk_test_private_key";
  const workbench = createWorkbench(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ error: { message: `Model access denied for ${key}` } })
  }));
  const get = (id) => workbench.elements.get(`#${id}`);
  get("groq-api-key").value = key;
  get("set-api-key").click();
  get("message-input").value = "Hello";
  get("message-input").dispatchEvent(new Event("input"));
  get("composer").submit();
  await settle();

  assert.match(get("assistant-error").textContent, /403 Forbidden/);
  assert.match(get("assistant-error").textContent, /Model access denied for \[redacted\]/);
  assert.doesNotMatch(get("assistant-error").textContent, /gsk_test_private_key/);
  assert.equal(workbench.sessionValues.get("creator-vault-workbench-groq-key"), key);
  assert.equal(get("clear-api-key").hidden, false);
});

test("Workbench clears a key rejected with Groq 401", async () => {
  const workbench = createWorkbench(async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: "Invalid API key" } })
  }));
  const get = (id) => workbench.elements.get(`#${id}`);
  get("groq-api-key").value = "gsk_invalid_key";
  get("set-api-key").click();
  get("message-input").value = "Hello";
  get("message-input").dispatchEvent(new Event("input"));
  get("composer").submit();
  await settle();

  assert.match(get("assistant-error").textContent, /401 Unauthorized/);
  assert.equal(workbench.sessionValues.has("creator-vault-workbench-groq-key"), false);
  assert.equal(get("clear-api-key").hidden, true);
});
