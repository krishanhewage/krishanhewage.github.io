(() => {
  "use strict";

  const STORAGE_KEY = "creator-vault-workbench-v1";
  const API_KEY_SESSION_STORAGE_KEY = "creator-vault-workbench-groq-key";
  const API_URL = "https://api.groq.com/openai/v1/chat/completions";
  const MODEL = "openai/gpt-oss-120b";
  const MAX_HISTORY_MESSAGES = 12;
  const elements = {
    sidebar: document.querySelector("#conversation-sidebar"),
    conversationList: document.querySelector("#conversation-list"),
    conversationTitle: document.querySelector("#conversation-title"),
    connectionCard: document.querySelector("#connection-card"),
    connectionDescription: document.querySelector("#connection-description"),
    connectionDot: document.querySelector("#connection-dot"),
    connectionState: document.querySelector("#connection-state"),
    error: document.querySelector("#assistant-error"),
    apiKeyInput: document.querySelector("#groq-api-key"),
    apiKeyStatus: document.querySelector("#api-key-status"),
    setApiKeyButton: document.querySelector("#set-api-key"),
    clearApiKeyButton: document.querySelector("#clear-api-key"),
    messageArea: document.querySelector("#message-area"),
    messageInput: document.querySelector("#message-input"),
    messageList: document.querySelector("#message-list"),
    newChat: document.querySelector("#new-chat"),
    sendButton: document.querySelector("#send-button"),
    sendLabel: document.querySelector("#send-label"),
    welcomePanel: document.querySelector("#welcome-panel")
  };

  const makeConversation = () => ({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: "New conversation",
    updatedAt: Date.now(),
    messages: []
  });

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (
        saved &&
        Array.isArray(saved.conversations) &&
        saved.conversations.every((chat) =>
          chat &&
          typeof chat.id === "string" &&
          typeof chat.title === "string" &&
          Array.isArray(chat.messages) &&
          chat.messages.every((message) =>
            message &&
            ["user", "assistant"].includes(message.role) &&
            typeof message.content === "string"
          )
        )
      ) {
        const selected = saved.conversations.some((chat) => chat.id === saved.selectedId)
          ? saved.selectedId
          : saved.conversations[0]?.id;
        return { conversations: saved.conversations, selectedId: selected };
      }
    } catch (error) {
      console.warn("Could not load saved Workbench conversations.", error);
    }

    const first = makeConversation();
    return { conversations: [first], selectedId: first.id };
  }

  const state = loadState();
  let sending = false;
  let apiKey = "";
  let canStoreApiKey = true;

  try {
    apiKey = sessionStorage.getItem(API_KEY_SESSION_STORAGE_KEY) || "";
  } catch (error) {
    canStoreApiKey = false;
    console.warn("Could not read the Workbench API key for this tab.", error);
  }

  function currentConversation() {
    return state.conversations.find((chat) => chat.id === state.selectedId);
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn("Could not save Workbench conversations.", error);
      showError("This browser could not save your conversation. Check available storage and privacy settings.");
    }
  }

  function showError(message) {
    elements.error.textContent = message;
    elements.error.hidden = false;
  }

  function clearError() {
    elements.error.textContent = "";
    elements.error.hidden = true;
  }

  function setConnectionState(label, tone) {
    elements.connectionState.textContent = label;
    elements.connectionDot.classList.toggle("is-ready", tone === "ready");
    elements.connectionDot.classList.toggle("is-error", tone === "error");
  }

  function renderSidebar() {
    elements.conversationList.replaceChildren();
    const conversations = [...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    if (conversations.length === 0) {
      const empty = document.createElement("p");
      empty.className = "history-empty";
      empty.textContent = "Your conversations will appear here.";
      elements.conversationList.append(empty);
      return;
    }

    for (const chat of conversations) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `history-item${chat.id === state.selectedId ? " is-active" : ""}`;
      button.textContent = chat.title || "New conversation";
      button.title = button.textContent;
      button.setAttribute("aria-current", chat.id === state.selectedId ? "true" : "false");
      button.addEventListener("click", () => {
        state.selectedId = chat.id;
        render();
        elements.sidebar.classList.remove("is-open");
      });
      elements.conversationList.append(button);
    }
  }

  function renderMessages() {
    const chat = currentConversation();
    const messages = chat?.messages || [];
    elements.welcomePanel.hidden = messages.length > 0;
    elements.messageList.replaceChildren();

    for (const message of messages) {
      const row = document.createElement("article");
      row.className = `message${message.role === "user" ? " is-user" : ""}`;
      const avatar = document.createElement("span");
      avatar.className = "message-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = message.role === "user" ? "Y" : "✳";
      const content = document.createElement("div");
      content.className = "message-content";
      content.textContent = message.content;
      row.append(avatar, content);
      elements.messageList.append(row);
    }

    elements.conversationTitle.textContent = chat?.messages.length
      ? chat.title
      : "Your personal work assistant";
    document.querySelector("#clear-chat").disabled = messages.length === 0 || sending;
    elements.messageArea.scrollTop = elements.messageArea.scrollHeight;
  }

  function render() {
    renderSidebar();
    renderMessages();
    updateSendButton();
  }

  function updateSendButton() {
    elements.sendButton.disabled = !apiKey || sending || !elements.messageInput.value.trim();
    elements.sendLabel.textContent = sending ? "Thinking…" : "Send";
  }

  function appendMessage(role, content) {
    const chat = currentConversation();
    if (!chat) return;
    chat.messages.push({ role, content });
    chat.updatedAt = Date.now();
    if (role === "user" && chat.title === "New conversation") {
      chat.title = content.replace(/\s+/g, " ").slice(0, 44) || "New conversation";
      if (content.length > 44) chat.title += "…";
    }
    saveState();
    render();
  }

  async function sendMessage(content) {
    if (!apiKey || sending || !content.trim()) return;
    clearError();
    const chat = currentConversation();
    if (!chat) return;
    let keyRejected = false;

    const history = [...chat.messages, { role: "user", content: content.trim() }]
      .slice(-MAX_HISTORY_MESSAGES);
    appendMessage("user", content.trim());
    sending = true;
    setConnectionState("Sending to Groq", "");
    updateSendButton();
    document.querySelector("#clear-chat").disabled = true;

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({ model: MODEL, messages: history })
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 401) {
          keyRejected = true;
          apiKey = "";
          clearStoredApiKey();
          updateApiKeyControls();
          throw new Error("Groq returned HTTP 401 Unauthorized. The key may be invalid, expired, or revoked; check it in Groq Console and enter it again.");
        }
        if (response.status === 403) {
          const providerMessage = payload?.error?.message;
          const safeMessage = typeof providerMessage === "string"
            ? providerMessage.split(apiKey).join("[redacted]").slice(0, 240)
            : "";
          throw new Error(`Groq returned HTTP 403 Forbidden. This usually means the key or account is not permitted to use this resource; the key has been kept. Check Groq Console permissions.${safeMessage ? ` Provider detail: ${safeMessage}` : ""}`);
        }
        if (response.status === 429) {
          throw new Error("Groq rate limit or usage limit reached. Check your account limits and billing settings in Groq Console.");
        }
        throw new Error(response.status >= 500
          ? "Groq is temporarily unavailable. Try again later."
          : `Groq could not complete this request (HTTP ${response.status}). Check the model and request details.`);
      }
      const reply = payload?.choices?.[0]?.message?.content;
      if (typeof reply !== "string" || !reply.trim()) {
        throw new Error("Groq returned an empty or unexpected response.");
      }
      appendMessage("assistant", reply.trim());
      setConnectionState("Response received", "ready");
      elements.connectionCard.classList.add("is-configured");
    } catch (error) {
      showError(error instanceof TypeError
        ? "Could not reach Groq. Check your network connection and try again."
        : error.message);
      if (keyRejected) {
        document.querySelector("#connection-title").textContent = "Groq API key needs attention";
        elements.connectionDescription.textContent = "The key was cleared from memory. Check it in Groq Console and enter it again.";
        setConnectionState("API key rejected", "error");
      } else {
        setConnectionState("Request failed", "error");
      }
      elements.messageInput.value = content;
      elements.messageInput.dispatchEvent(new Event("input"));
    } finally {
      sending = false;
      elements.messageInput.disabled = false;
      elements.messageInput.focus();
      updateSendButton();
      renderMessages();
    }
  }

  function startNewConversation() {
    const chat = makeConversation();
    state.conversations.unshift(chat);
    state.selectedId = chat.id;
    saveState();
    clearError();
    render();
    elements.messageInput.focus();
    elements.sidebar.classList.remove("is-open");
  }

  function updateApiKeyControls() {
    elements.setApiKeyButton.hidden = Boolean(apiKey);
    elements.clearApiKeyButton.hidden = !apiKey;
    elements.apiKeyInput.hidden = Boolean(apiKey);
    elements.apiKeyStatus.textContent = apiKey
      ? canStoreApiKey
        ? "Your key is saved in this tab's session storage only, not with chats or in local storage. Clear it when finished."
        : "Your key is held only in this page's memory because tab storage is unavailable. It is cleared when you leave or reload."
      : "Use key or press Enter to save it in this tab only. It is never saved with chats or in local storage.";
    updateSendButton();
  }

  function clearStoredApiKey() {
    try {
      sessionStorage.removeItem(API_KEY_SESSION_STORAGE_KEY);
      canStoreApiKey = true;
    } catch (error) {
      canStoreApiKey = false;
      console.warn("Could not clear the Workbench API key for this tab.", error);
    }
  }

  elements.newChat.addEventListener("click", startNewConversation);
  elements.messageInput.addEventListener("input", updateSendButton);
  elements.messageInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!elements.sendButton.disabled) elements.sendButton.click();
    }
  });
  document.querySelector("#composer").addEventListener("submit", (event) => {
    event.preventDefault();
    const content = elements.messageInput.value.trim();
    if (!content) return;
    elements.messageInput.value = "";
    elements.messageInput.style.height = "";
    sendMessage(content);
  });
  elements.messageInput.addEventListener("input", () => {
    elements.messageInput.style.height = "auto";
    elements.messageInput.style.height = `${Math.min(elements.messageInput.scrollHeight, 150)}px`;
  });
  document.querySelector("#clear-chat").addEventListener("click", () => {
    const chat = currentConversation();
    if (!chat || sending) return;
    chat.messages = [];
    chat.title = "New conversation";
    chat.updatedAt = Date.now();
    clearError();
    saveState();
    render();
    elements.messageInput.focus();
  });
  document.querySelectorAll(".prompt-card").forEach((button) => {
    button.addEventListener("click", () => {
      elements.messageInput.value = button.dataset.prompt || "";
      elements.messageInput.focus();
      elements.messageInput.dispatchEvent(new Event("input"));
    });
  });
  document.querySelector("#open-sidebar").addEventListener("click", () => {
    elements.sidebar.classList.add("is-open");
  });
  document.querySelector("#close-sidebar").addEventListener("click", () => {
    elements.sidebar.classList.remove("is-open");
  });
  elements.setApiKeyButton.addEventListener("click", () => {
    const enteredKey = elements.apiKeyInput.value.trim();
    if (!enteredKey) {
      showError("Enter your Groq API key to continue.");
      return;
    }
    apiKey = enteredKey;
    try {
      sessionStorage.setItem(API_KEY_SESSION_STORAGE_KEY, apiKey);
      canStoreApiKey = true;
    } catch (error) {
      canStoreApiKey = false;
      console.warn("Could not save the Workbench API key for this tab.", error);
    }
    elements.apiKeyInput.value = "";
    clearError();
    document.querySelector("#connection-title").textContent = "Connected to Groq";
    elements.connectionDescription.textContent = "Your messages go directly from this browser to Groq using your API key.";
    setConnectionState("API key ready", "ready");
    updateApiKeyControls();
    if (!canStoreApiKey) {
      showError("This tab could not save the key. It will work until you reload or leave this page, but will not be restored.");
    }
  });
  elements.apiKeyInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      elements.setApiKeyButton.click();
    }
  });
  elements.clearApiKeyButton.addEventListener("click", () => {
    apiKey = "";
    clearStoredApiKey();
    clearError();
    document.querySelector("#connection-title").textContent = "Add your Groq API key";
    elements.connectionDescription.textContent = "Enter a key you created in Groq Console. The key stays in this page's memory and is sent directly to Groq.";
    setConnectionState("API key cleared", "");
    updateApiKeyControls();
  });

  if (apiKey) {
    document.querySelector("#connection-title").textContent = "Groq API key ready";
    elements.connectionDescription.textContent = "Your key is saved for this tab and sent directly to Groq when you submit a message.";
    setConnectionState("API key ready", "ready");
  } else {
    document.querySelector("#connection-title").textContent = "Add your Groq API key";
    setConnectionState("API key needed", "");
  }
  updateApiKeyControls();
  render();
})();
