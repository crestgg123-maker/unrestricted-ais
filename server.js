const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "0.0.0.0";
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const OPENROUTER_API = "https://openrouter.ai/api/v1";
const MAX_BODY_BYTES = 512 * 1024;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const rateBuckets = new Map();
const modelCache = new Map();
const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Request body is too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

function checkRateLimit(request) {
  const now = Date.now();
  const key = request.socket.remoteAddress || "unknown";
  const bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.expiresAt) {
    rateBuckets.set(key, { count: 1, expiresAt: now + RATE_WINDOW_MS });
    return;
  }
  if (bucket.count >= RATE_LIMIT) throw new HttpError(429, "Too many requests. Please wait a minute and try again.");
  bucket.count += 1;
}

function requireApiKey() {
  if (!OPENROUTER_API_KEY) {
    throw new HttpError(503, "OpenRouter is not configured. Add OPENROUTER_API_KEY to your .env file and restart Nexus.");
  }
}

async function readOpenRouterResponse(response) {
  const text = await response.text();
  let result;
  try {
    result = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(502, "OpenRouter returned an unreadable response.");
  }
  if (!response.ok) {
    const message = result.error?.message;
    throw new HttpError(response.status >= 400 && response.status < 500 ? response.status : 502,
      typeof message === "string" ? message : `OpenRouter request failed (HTTP ${response.status}).`);
  }
  return result;
}

async function getModels(kind) {
  const cached = modelCache.get(kind);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  const endpoint = kind === "image" ? "/images/models" : "/models?output_modalities=text";
  const response = await fetch(`${OPENROUTER_API}${endpoint}`, {
    signal: AbortSignal.timeout(20_000),
    headers: OPENROUTER_API_KEY ? { Authorization: `Bearer ${OPENROUTER_API_KEY}` } : {},
  });
  const result = await readOpenRouterResponse(response);
  if (!Array.isArray(result.data)) throw new HttpError(502, "OpenRouter returned an invalid model list.");
  const data = result.data.map((model) => ({
    id: model.id,
    name: model.name || model.id,
    contextLength: model.context_length,
    supportedParameters: model.supported_parameters || {},
  })).filter((model) => typeof model.id === "string");
  modelCache.set(kind, { data, expiresAt: Date.now() + 5 * 60_000 });
  return data;
}

function validateModelId(model) {
  if (typeof model !== "string" || model.length > 200 || !/^[A-Za-z0-9._:/-]+$/.test(model)) {
    throw new HttpError(400, "Choose a valid model from the model list.");
  }
}

async function callOpenRouter(endpoint, payload, timeoutMs = 120_000) {
  requireApiKey();
  const headers = {
    Authorization: `Bearer ${OPENROUTER_API_KEY}`,
    "Content-Type": "application/json",
    "X-OpenRouter-Title": "Nexus",
  };
  if (process.env.OPENROUTER_SITE_URL) headers["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL;

  const response = await fetch(`${OPENROUTER_API}${endpoint}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return readOpenRouterResponse(response);
}

async function handleApi(request, response, pathname) {
  if (request.method === "GET" && pathname === "/api/status") {
    sendJson(response, 200, { configured: Boolean(OPENROUTER_API_KEY) });
    return;
  }

  checkRateLimit(request);

  if (request.method === "GET" && pathname === "/api/models") {
    sendJson(response, 200, { data: await getModels("text") });
    return;
  }
  if (request.method === "GET" && pathname === "/api/image-models") {
    sendJson(response, 200, { data: await getModels("image") });
    return;
  }
  if (request.method !== "POST") throw new HttpError(405, "Method not allowed.");

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  if (pathname === "/api/chat") {
    validateModelId(body.model);
    if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 100) {
      throw new HttpError(400, "Send between 1 and 100 chat messages.");
    }
    let totalCharacters = 0;
    const messages = body.messages.map((message) => {
      if (!message || !["user", "assistant", "system"].includes(message.role) || typeof message.content !== "string") {
        throw new HttpError(400, "Each message needs a supported role and text content.");
      }
      totalCharacters += message.content.length;
      return { role: message.role, content: message.content };
    });
    if (totalCharacters > 250_000) throw new HttpError(413, "Conversation is too long to send in one request.");

    const result = await callOpenRouter("/chat/completions", { model: body.model, messages });
    const content = result.choices?.[0]?.message?.content;
    const reply = typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.filter((part) => typeof part.text === "string").map((part) => part.text).join("\n")
        : "";
    if (!reply) throw new HttpError(502, "The selected model returned no text response.");
    sendJson(response, 200, { reply });
    return;
  }

  if (pathname === "/api/images") {
    validateModelId(body.model);
    if (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 10_000) {
      throw new HttpError(400, "Enter an image prompt under 10,000 characters.");
    }
    const payload = {
      model: body.model,
      prompt: body.prompt.trim(),
      response_format: "url",
    };
    if (["1:1", "3:2", "2:3"].includes(body.aspectRatio)) payload.aspect_ratio = body.aspectRatio;
    const result = await callOpenRouter("/images", payload);
    const image = result.data?.[0];
    if (!image || (!image.url && !image.b64_json)) {
      throw new HttpError(502, "The selected image model returned no image.");
    }
    sendJson(response, 200, {
      image: {
        url: typeof image.url === "string" ? image.url : null,
        base64: typeof image.b64_json === "string" ? image.b64_json : null,
        mediaType: typeof image.media_type === "string" ? image.media_type : "image/png",
      },
    });
    return;
  }

  throw new HttpError(404, "API route not found.");
}

async function handleRequest(request, response) {
  const pathname = new URL(request.url, "http://localhost").pathname;
  try {
    if (pathname.startsWith("/api/")) {
      await handleApi(request, response, pathname);
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      throw new HttpError(405, "Method not allowed.");
    }
    const file = staticFiles.get(pathname);
    if (!file) throw new HttpError(404, "Not found.");
    const content = await readFile(path.join(__dirname, file[0]));
    response.writeHead(200, {
      "Content-Type": file[1],
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    });
    response.end(request.method === "HEAD" ? undefined : content);
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    if (error instanceof HttpError) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    console.error("Nexus request failed:", error.message);
    const message = error.name === "TimeoutError"
      ? "OpenRouter took too long to respond. Please try again."
      : "Could not reach OpenRouter. Check the server connection and try again.";
    sendJson(response, 502, { error: message });
  }
}

const server = createServer(handleRequest);
server.headersTimeout = 10_000;
server.requestTimeout = 150_000;
server.listen(PORT, HOST, () => {
  console.log(`Nexus is listening at http://${HOST}:${PORT}`);
  if (!OPENROUTER_API_KEY) console.log("OpenRouter key missing; add it to .env to enable chat and image generation.");
});
