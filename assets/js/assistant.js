(() => {
  "use strict";

  const STORAGE_KEY = "creator-vault-workbench-v1";
  const ACCESS_TOKEN_KEY = "creator-vault-workbench-access";
  const MAX_HISTORY_MESSAGES = 12;
  const config = window.PERSONAL_ASSISTANT_CONFIG || {};
  const endpoint = typeof config.endpoint === "string" ? config.endpoint.trim() : "";
  const elements = {
    sidebar: document.querySelector("#conversation-sidebar"),
    conversationList: document.querySelector("#conversation-list"),
    conversationTitle: document.querySelector("#conversation-title"),
    connectionCard: document.querySelector("#connection-card"),
    connectionDescription: document.querySelector("#connection-description"),
    connectionDot: document.querySelector("#connection-dot"),
    connectionState: document.querySelector("#connection-state"),
    error: document.querySelector("#assistant-error"),
    accessControls: document.querySelector("#access-controls"),
    accessTokenInput: document.querySelector("#access-token"),
    accessStatus: document.querySelector("#access-status"),
    unlockButton: document.querySelector("#unlock-workbench"),
    lockButton: document.querySelector("#lock-workbench"),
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
  let accessToken = "";

  try {
    accessToken = sessionStorage.getItem(ACCESS_TOKEN_KEY) || "";
  } catch (error) {
    console.warn("Could not read the Workbench access token for this tab.", error);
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
    elements.sendButton.disabled = !endpoint || !accessToken || sending || !elements.messageInput.value.trim();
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
    if (!endpoint || sending || !content.trim()) return;
    clearError();
    const chat = currentConversation();
    if (!chat) return;
    let accessRejected = false;

    const history = [...chat.messages, { role: "user", content: content.trim() }]
      .slice(-MAX_HISTORY_MESSAGES);
    appendMessage("user", content.trim());
    sending = true;
    setConnectionState("Sending securely", "");
    updateSendButton();
    document.querySelector("#clear-chat").disabled = true;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Workbench-Token": accessToken
        },
        body: JSON.stringify({ messages: history })
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 401) {
          accessRejected = true;
          accessToken = "";
          try {
            sessionStorage.removeItem(ACCESS_TOKEN_KEY);
          } catch (error) {
            console.warn("Could not clear the rejected Workbench access token.", error);
          }
          updateAccessControls();
          throw new Error("The access token was not accepted. Enter the correct token to continue.");
        }
        if (response.status === 403) {
          throw new Error("The AI endpoint denied this website origin. Check the Worker origin setting.");
        }
        throw new Error(payload?.error || "The AI service could not complete this request. Check your connection and server setup.");
      }
      if (typeof payload?.reply !== "string" || !payload.reply.trim()) {
        throw new Error("The AI service returned an empty or unexpected response.");
      }
      appendMessage("assistant", payload.reply.trim());
      setConnectionState("Response received", "ready");
      elements.connectionCard.classList.add("is-configured");
    } catch (error) {
      console.error("Workbench request failed.", error);
      showError(error instanceof TypeError
        ? "Could not reach the AI endpoint. Check the Worker URL, network connection, and allowed website origin."
        : error.message);
      if (accessRejected) {
        document.querySelector("#connection-title").textContent = "AI Workbench is locked";
        elements.connectionDescription.textContent = "The access token was not accepted. Enter the correct token to try again.";
        setConnectionState("Access token rejected", "error");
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

  function updateAccessControls() {
    elements.accessControls.hidden = !endpoint;
    elements.unlockButton.hidden = Boolean(accessToken);
    elements.lockButton.hidden = !accessToken;
    elements.accessTokenInput.hidden = Boolean(accessToken);
    elements.accessStatus.textContent = accessToken
      ? "Unlocked in this tab only. Lock the Workbench when you are done."
      : "Your token is kept in this tab only and is not saved with your chats.";
    updateSendButton();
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
  elements.unlockButton.addEventListener("click", () => {
    const enteredToken = elements.accessTokenInput.value.trim();
    if (!enteredToken) {
      showError("Enter the private access token configured for your Worker.");
      return;
    }
    accessToken = enteredToken;
    elements.accessTokenInput.value = "";
    try {
      sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    } catch (error) {
      console.warn("Could not save the Workbench access token for this tab.", error);
      accessToken = "";
      showError("This browser could not keep the access token for this tab. Check its storage and privacy settings.");
      updateAccessControls();
      return;
    }
    clearError();
    setConnectionState("Access token set", "");
    updateAccessControls();
  });
  elements.lockButton.addEventListener("click", () => {
    accessToken = "";
    try {
      sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    } catch (error) {
      console.warn("Could not clear the Workbench access token.", error);
    }
    clearError();
    document.querySelector("#connection-title").textContent = "AI Workbench is locked";
    elements.connectionDescription.textContent = "Enter your private access token to unlock this tab. Provider credentials stay on the server.";
    setConnectionState("Locked", "");
    updateAccessControls();
  });

  if (endpoint) {
    elements.connectionCard.classList.add("is-configured");
    document.querySelector("#connection-title").textContent = accessToken
      ? "Backend endpoint configured"
      : "AI Workbench is locked";
    elements.connectionDescription.textContent = accessToken
      ? "The endpoint will be checked when you send a message. Your provider credentials stay on the server."
      : "Enter your private access token to unlock this tab. Provider credentials stay on the server.";
    document.querySelector("#setup-details").open = false;
    setConnectionState(accessToken ? "Access token set" : "Locked", "");
  } else {
    setConnectionState("Setup needed", "");
  }

  updateAccessControls();
  render();
})();
