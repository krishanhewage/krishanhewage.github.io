(() => {
  const config = window.CREATOR_VAULT_DOWNLOAD_GATE;
  if (!config?.siteKey || !config?.endpoint) return;

  const dialog = document.querySelector("[data-download-gate-dialog]");
  const widget = dialog?.querySelector("[data-turnstile-widget]");
  const message = dialog?.querySelector("[data-download-gate-status]");
  const closeButton = dialog?.querySelector("[data-download-gate-close]");
  const links = Array.from(document.querySelectorAll("[data-gated-file]"));
  if (!dialog || !widget || !message || !closeButton || links.length === 0) return;

  let activeFile = "";
  let widgetId = null;
  let loadingTurnstile;

  const loadTurnstile = () => {
    if (window.turnstile) return Promise.resolve();
    if (loadingTurnstile) return loadingTurnstile;

    loadingTurnstile = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Cloudflare verification could not load."));
      document.head.append(script);
    });
    return loadingTurnstile;
  };

  const showMessage = (text) => {
    message.textContent = text;
  };

  const downloadFile = async (token) => {
    showMessage("Verification complete. Preparing your file…");
    const body = new URLSearchParams({ file: activeFile, token });
    const response = await fetch(config.endpoint, {
      method: "POST",
      body,
      credentials: "omit"
    });
    if (!response.ok) {
      throw new Error(response.status === 403
        ? "Verification expired or could not be confirmed. Please try again."
        : "The download could not be prepared. Please try again shortly.");
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = activeFile;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    dialog.close();
  };

  const renderWidget = async () => {
    await loadTurnstile();
    if (widgetId !== null) window.turnstile.remove(widgetId);
    widget.replaceChildren();
    showMessage("");
    widgetId = window.turnstile.render(widget, {
      sitekey: config.siteKey,
      action: "download",
      callback: (token) => {
        downloadFile(token).catch((error) => {
          showMessage(error.message);
          if (widgetId !== null) window.turnstile.reset(widgetId);
        });
      },
      "expired-callback": () => showMessage("The check expired. Please complete it again."),
      "error-callback": () => showMessage("Cloudflare verification failed to load. Please try again.")
    });
  };

  links.forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      activeFile = link.dataset.gatedFile;
      if (!dialog.open) dialog.showModal();
      renderWidget().catch((error) => showMessage(error.message));
    });
  });

  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (widgetId !== null && window.turnstile) {
      window.turnstile.remove(widgetId);
      widgetId = null;
    }
    widget.replaceChildren();
    activeFile = "";
  });
})();
