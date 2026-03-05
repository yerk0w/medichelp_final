const { GoogleGenerativeAI } = require("@google/generative-ai");

const DEFAULT_MODEL = "gemini-2.5-flash-lite";

const parseKeys = () => {
  const poolRaw = process.env.GOOGLE_API_KEYS || "";
  const pool = poolRaw
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);

  if (pool.length > 0) {
    return pool;
  }

  const single = (process.env.GOOGLE_API_KEY || "").trim();
  return single ? [single] : [];
};

const apiKeys = parseKeys();
const clients = apiKeys.map((key) => new GoogleGenerativeAI(key));
let roundRobinIndex = 0;
const clientBlockedUntil = new Array(clients.length).fill(0);

const hasAiClient = () => clients.length > 0;

const isRetryableGeminiError = (error) => {
  const status = Number(error?.status || 0);
  if ([429, 500, 502, 503, 504].includes(status)) {
    return true;
  }

  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("quota") ||
    message.includes("rate limit") ||
    message.includes("too many requests")
  );
};

const nextStartIndex = () => {
  if (!clients.length) return 0;
  const index = roundRobinIndex % clients.length;
  roundRobinIndex = (roundRobinIndex + 1) % clients.length;
  return index;
};

const parseRetryDelayMs = (error) => {
  const details = Array.isArray(error?.errorDetails) ? error.errorDetails : [];
  const retryInfo = details.find(
    (item) => item && item["@type"] === "type.googleapis.com/google.rpc.RetryInfo",
  );
  const raw = String(retryInfo?.retryDelay || "").trim();
  const match = raw.match(/^(\d+)s$/);
  if (!match) return 60_000;
  return Number(match[1]) * 1000;
};

const generateTextWithFallback = async (
  prompt,
  { model = DEFAULT_MODEL } = {},
) => {
  if (!clients.length) {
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

  for (let attempt = 0; attempt < clients.length; attempt += 1) {
    const clientIndex = (startIndex + attempt) % clients.length;
    if (clientBlockedUntil[clientIndex] > now) {
      continue;
    }
    const client = clients[clientIndex];

    try {
      const llm = client.getGenerativeModel({ model });
      const result = await llm.generateContent(prompt);
      const response = await result.response;
      return {
        text: response.text(),
        clientIndex,
      };
    } catch (error) {
      lastError = error;
      if (!isRetryableGeminiError(error)) {
        throw error;
      }
      const delayMs = parseRetryDelayMs(error);
      clientBlockedUntil[clientIndex] = Date.now() + delayMs;
    }
  }

  if (lastError && isRetryableGeminiError(lastError)) {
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
