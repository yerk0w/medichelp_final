const DEFAULT_MODEL = process.env.OPENROUTER_MODEL || "openai/gpt-5-nano";
const OPENROUTER_URL =
  process.env.OPENROUTER_BASE_URL ||
  "https://openrouter.ai/api/v1/chat/completions";

const parseKeys = () => {
  const poolRaw = process.env.OPENROUTER_API_KEYS || "";
  const pool = poolRaw
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);

  if (pool.length > 0) {
    return pool;
  }

  const single = (process.env.OPENROUTER_API_KEY || "").trim();
  return single ? [single] : [];
};

const apiKeys = parseKeys();
let roundRobinIndex = 0;
const clientBlockedUntil = new Array(apiKeys.length).fill(0);

const hasAiClient = () => apiKeys.length > 0;

const isRetryableProviderError = (error) => {
  const status = Number(error?.status || 0);
  if ([408, 409, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }

  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("quota") ||
    message.includes("rate limit") ||
    message.includes("too many requests") ||
    message.includes("timeout")
  );
};

const nextStartIndex = () => {
  if (!apiKeys.length) return 0;
  const index = roundRobinIndex % apiKeys.length;
  roundRobinIndex = (roundRobinIndex + 1) % apiKeys.length;
  return index;
};

const parseRetryDelayMs = (error) => {
  const headerValue = error?.retryAfter;
  if (headerValue !== undefined && headerValue !== null) {
    const seconds = Number(headerValue);
    if (!Number.isNaN(seconds) && seconds > 0) {
      return seconds * 1000;
    }
  }
  return 60_000;
};

const generateTextWithFallback = async (
  prompt,
  { model = DEFAULT_MODEL } = {},
) => {
  if (!apiKeys.length) {
    throw new Error("AI client is not configured");
  }

  const startIndex = nextStartIndex();
  let lastError = null;

  const now = Date.now();
  const allBlocked = clientBlockedUntil.every((ts) => ts > now);
  if (allBlocked) {
    const nextRetryAt = Math.min(...clientBlockedUntil);
    const error = new Error("All AI keys are temporarily blocked by quota");
    error.code = "ALL_AI_KEYS_COOLDOWN";
    error.nextRetryAt = nextRetryAt;
    throw error;
  }

  for (let attempt = 0; attempt < apiKeys.length; attempt += 1) {
    const clientIndex = (startIndex + attempt) % apiKeys.length;
    if (clientBlockedUntil[clientIndex] > now) {
      continue;
    }

    try {
      const response = await fetch(OPENROUTER_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKeys[clientIndex]}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.3,
        }),
      });

      if (!response.ok) {
        let providerMessage = `OpenRouter HTTP ${response.status}`;
        try {
          const body = await response.json();
          const messageFromBody =
            body?.error?.message || body?.message || body?.error;
          if (messageFromBody) {
            providerMessage = String(messageFromBody);
          }
        } catch (_) {
          // Ignore parse failures and keep generic status message.
        }

        const error = new Error(providerMessage);
        error.status = response.status;
        error.retryAfter = response.headers.get("retry-after");
        throw error;
      }

      const payload = await response.json();
      const text = payload?.choices?.[0]?.message?.content;
      if (!text || typeof text !== "string") {
        const error = new Error("OpenRouter returned empty response");
        error.status = 502;
        throw error;
      }

      return {
        text,
        clientIndex,
      };
    } catch (error) {
      lastError = error;
      if (!isRetryableProviderError(error)) {
        throw error;
      }
      const delayMs = parseRetryDelayMs(error);
      clientBlockedUntil[clientIndex] = Date.now() + delayMs;
    }
  }

  if (lastError && isRetryableProviderError(lastError)) {
    const nextRetryCandidates = clientBlockedUntil.filter(
      (ts) => ts > Date.now(),
    );
    const nextRetryAt = nextRetryCandidates.length
      ? Math.min(...nextRetryCandidates)
      : Date.now() + parseRetryDelayMs(lastError);
    const error = new Error("All AI keys are temporarily blocked by quota");
    error.code = "ALL_AI_KEYS_COOLDOWN";
    error.nextRetryAt = nextRetryAt;
    throw error;
  }

  throw lastError || new Error("All AI providers failed");
};

module.exports = {
  hasAiClient,
  generateTextWithFallback,
};
