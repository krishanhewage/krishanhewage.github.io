# AI Workbench

The static `/workbench/` page sends chat completions directly to Groq's OpenAI-compatible API. No Creator Vault server or shared site-owned API key is required; each user provides their own Groq API key.

## Use your own Groq API key

1. Create a key in [Groq Console](https://console.groq.com/keys).
2. Open `/workbench/`, paste the key, and select **Use key**.
3. The page uses model `openai/gpt-oss-120b`. Select **Clear key** when finished; the key is also cleared when the tab is closed.

The API key is stored in this tab's `sessionStorage`, so it survives page reloads but is cleared when the tab closes or you select **Clear key**. It is not written to `localStorage`, conversation history, or application logs. It is sent directly to `https://api.groq.com/openai/v1/chat/completions` in the Authorization header with each request. Because this runs in a browser, scripts loaded on the page, browser extensions, and developer tools may access the key while the page is open. Use a dedicated key with account limits, avoid shared devices, and do not enter a key you cannot safely expose to this browser session.

Conversation history continues to be stored in this browser's local storage and is sent to Groq as context when you submit a message. Do not send sensitive or confidential information.

## Usage and pricing

Groq may provide free usage subject to account and model limits, but availability and limits can change. Groq currently lists `openai/gpt-oss-120b` at **$0.33 per million input tokens** and **$0.71 per million output tokens**. Review the current [model pricing and limits](https://console.groq.com/docs/models) and your account's billing settings before use; charges may apply to your key.

## Development checks

Run the focused Workbench and site validation tests from the repository root:

```powershell
node --test scripts/site-validation.test.mjs scripts/assistant.test.mjs
```
