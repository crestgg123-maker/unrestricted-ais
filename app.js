let models = [];
let imageModels = [];

const promptCards = [
  { tag: "THINKING", title: "Untangle a big idea", body: "Help me think through [idea]. Ask me a few thoughtful questions first, then help me turn what we discover into a clear plan." },
  { tag: "WRITING", title: "Find the right voice", body: "Help me write [what you need]. The audience is [who it’s for], and I want it to feel [tone]. Keep it clear, natural, and human." },
  { tag: "LEARNING", title: "Learn by example", body: "Teach me about [topic] as if I’m curious but completely new to it. Start with a simple explanation, then give me a vivid example." },
  { tag: "CREATIVITY", title: "Get unstuck", body: "I’m making [project] and feel stuck at [where]. Give me five genuinely different directions I could explore, with a sentence on why each might work." },
  { tag: "IMAGE PROMPT", title: "A scene worth keeping", body: "Create an image of [subject] in [setting]. The light is [lighting], the mood is [mood], and the visual style is [style]. Include thoughtful detail without making it feel crowded." },
  { tag: "EVERYDAY", title: "Make a gentler plan", body: "Help me plan [goal] around these constraints: [time, energy, resources]. Keep it realistic, flexible, and easy to start today." },
];

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const chatInput = $("#chat-input");
const conversation = $("#conversation");
const welcomeContent = $("#welcome-content");
const modelMenu = $("#model-menu");
const toast = $("#toast");
const storageKey = "nexus-preview-chats";
let selectedModel = "";
let selectedImageModel = "";
let chats = loadChats();
let activeChatId = null;
let conversationMessages = [];
let selectedRatio = "1:1";
let toastTimer;
let isSending = false;

function loadChats() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(stored) ? stored : [];
  } catch (error) {
    console.warn("Could not read saved Nexus conversations.", error);
    return [];
  }
}

function saveChats() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(chats));
  } catch (error) {
    console.warn("Could not save Nexus conversations.", error);
    showToast("This conversation could not be saved in this browser.");
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function renderModelOptions(query = "") {
  const options = $("#model-options");
  if (!options) return;
  const normalizedQuery = query.trim().toLowerCase();
  const matches = models.filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(normalizedQuery));
  options.innerHTML = matches.length
    ? matches.map((model) => `
      <button class="model-option${model.id === selectedModel ? " selected" : ""}" type="button" data-model="${escapeHtml(model.id)}">
        <span class="model-option-dot"></span>
        <span class="model-option-copy"><strong>${escapeHtml(model.name)}</strong><small>${escapeHtml(model.id)}</small></span>
        ${model.id === selectedModel ? '<span class="model-option-check">✓</span>' : ""}
      </button>`).join("")
    : `<div class="model-list-message">${models.length ? "No matching models." : "Model list unavailable. Check your connection and reload."}</div>`;
}

function renderModelMenu() {
  modelMenu.innerHTML = '<div class="model-menu-heading">OpenRouter text models</div><input class="model-search" type="search" placeholder="Search models…" aria-label="Search models"><div class="model-options" id="model-options"></div>';
  renderModelOptions();
}

function renderImageModels() {
  const select = $("#image-model");
  if (!imageModels.length) {
    select.innerHTML = '<option value="">Image models unavailable</option>';
    return;
  }
  select.innerHTML = imageModels.map((model) => `<option value="${escapeHtml(model.id)}">${escapeHtml(model.name)}</option>`).join("");
  selectedImageModel = imageModels[0].id;
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`The server returned an invalid response (HTTP ${response.status}).`);
  }
  if (!response.ok) throw new Error(result.error || `Request failed (HTTP ${response.status}).`);
  return result;
}

async function initializeOpenRouter() {
  const statusPromise = fetchJson("/api/status");
  const modelsPromise = fetchJson("/api/models");
  const imageModelsPromise = fetchJson("/api/image-models");
  const [statusResult, modelsResult, imageModelsResult] = await Promise.allSettled([
    statusPromise,
    modelsPromise,
    imageModelsPromise,
  ]);

  if (statusResult.status === "fulfilled") {
    const connected = statusResult.value.configured;
    $("#connection-label").textContent = connected ? "OpenRouter ready" : "API key needed";
    $("#connection-status").title = connected
      ? "OpenRouter API key is configured."
      : "Set OPENROUTER_API_KEY in .env to enable generation.";
    $("#connection-status").classList.toggle("needs-key", !connected);
  } else {
    $("#connection-label").textContent = "Server unavailable";
    $("#connection-status").classList.add("needs-key");
  }

  if (modelsResult.status === "fulfilled" && Array.isArray(modelsResult.value.data)) {
    models = modelsResult.value.data;
    selectedModel = models[0]?.id || "";
    $("#selected-model").textContent = models.find((model) => model.id === selectedModel)?.name || "No models found";
    renderModelMenu();
  } else {
    renderModelMenu();
  }

  if (imageModelsResult.status === "fulfilled" && Array.isArray(imageModelsResult.value.data)) {
    imageModels = imageModelsResult.value.data;
  }
  renderImageModels();
}

function renderHistory() {
  const historyList = $("#history-list");
  if (!chats.length) {
    historyList.innerHTML = '<div class="empty-history">Your conversations will show up here.</div>';
    return;
  }
  historyList.innerHTML = chats.slice().reverse().map((chat) => `
    <button class="history-item" type="button" data-chat-id="${chat.id}" title="${escapeHtml(chat.title)}">${escapeHtml(chat.title)}</button>
  `).join("");
}

function escapeHtml(text) {
  const element = document.createElement("span");
  element.textContent = text;
  return element.innerHTML.replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function setView(viewName) {
  const views = { chat: $("#chat-view"), images: $("#image-view"), library: $("#library-view") };
  Object.entries(views).forEach(([name, view]) => { view.hidden = name !== viewName; });
  $$(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.view === viewName));
  $("#breadcrumb-current").textContent = { chat: "AI chat", images: "Image studio", library: "Prompt library" }[viewName];
  closeMobileMenu();
}

function resetChat() {
  activeChatId = null;
  conversationMessages = [];
  conversation.replaceChildren();
  conversation.classList.remove("visible");
  welcomeContent.hidden = false;
  chatInput.value = "";
  chatInput.style.height = "";
  setView("chat");
  chatInput.focus();
}

function appendMessage(role, text, isError = false) {
  const message = document.createElement("div");
  message.className = `message ${role}${isError ? " message-error" : ""}`;
  const label = role === "user" ? "You" : (models.find((model) => model.id === selectedModel)?.name || "OpenRouter");
  message.innerHTML = `<span class="message-avatar">${role === "user" ? "Y" : "N"}</span><div class="message-copy"><strong>${escapeHtml(label)}${isError ? " · Error" : ""}</strong><p></p></div>`;
  $(".message-copy p", message).textContent = text;
  conversation.append(message);
  conversation.classList.add("visible");
  welcomeContent.hidden = true;
  conversation.scrollTop = conversation.scrollHeight;
}

async function sendMessage() {
  const text = chatInput.value.trim();
  if (!text || isSending) {
    chatInput.focus();
    return;
  }
  if (!selectedModel) {
    showToast("No models are available. Check the Nexus server and reload.");
    return;
  }
  setView("chat");
  appendMessage("user", text);
  if (!activeChatId) {
    activeChatId = `${Date.now()}`;
    chats.push({ id: activeChatId, title: text.length > 38 ? `${text.slice(0, 38).trim()}…` : text, messages: [] });
    renderHistory();
  }
  conversationMessages.push({ role: "user", content: text });
  saveActiveConversation();
  chatInput.value = "";
  chatInput.style.height = "";
  isSending = true;
  $("#send-button").disabled = true;
  chatInput.disabled = true;
  const typing = document.createElement("div");
  typing.className = "message assistant";
  typing.innerHTML = '<span class="message-avatar">N</span><div class="message-copy"><strong>OpenRouter</strong><div class="thinking-dots" aria-label="Waiting for model response"><i></i><i></i><i></i></div></div>';
  conversation.append(typing);
  conversation.scrollTop = conversation.scrollHeight;
  try {
    const result = await fetchJson("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: selectedModel, messages: conversationMessages }),
    });
    typing.remove();
    conversationMessages.push({ role: "assistant", content: result.reply });
    appendMessage("assistant", result.reply);
    saveActiveConversation();
  } catch (error) {
    typing.remove();
    appendMessage("assistant", error.message, true);
    showToast(error.message);
  } finally {
    isSending = false;
    $("#send-button").disabled = false;
    chatInput.disabled = false;
    chatInput.focus();
  }
}

function saveActiveConversation() {
  const chat = chats.find((item) => item.id === activeChatId);
  if (!chat) return;
  chat.messages = conversationMessages;
  saveChats();
}

function closeMobileMenu() {
  $("#sidebar").classList.remove("open");
  $("#mobile-scrim").classList.remove("show");
}

function openChat(chatId) {
  const chat = chats.find((item) => item.id === chatId);
  if (!chat) return;
  resetChat();
  activeChatId = chat.id;
  conversationMessages = Array.isArray(chat.messages) ? chat.messages : [];
  if (!conversationMessages.length) conversationMessages = [{ role: "user", content: chat.title.replace(/…$/, "") }];
  conversationMessages.forEach((message) => appendMessage(message.role, message.content));
}

function renderLibrary() {
  $("#library-grid").innerHTML = promptCards.map((card, index) => `
    <button class="library-card" type="button" data-prompt-index="${index}">
      <small>${card.tag}</small><strong>${card.title}</strong><p>${card.body}</p>
    </button>`).join("");
}

$("#new-chat-button").addEventListener("click", resetChat);
$("#send-button").addEventListener("click", sendMessage);
chatInput.addEventListener("input", () => {
  chatInput.style.height = "auto";
  chatInput.style.height = `${Math.min(chatInput.scrollHeight, 150)}px`;
});
chatInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});

$("#model-picker").addEventListener("click", (event) => {
  event.stopPropagation();
  const isOpen = !modelMenu.hidden;
  modelMenu.hidden = isOpen;
  $("#model-picker").setAttribute("aria-expanded", String(!isOpen));
});
modelMenu.addEventListener("click", (event) => {
  const option = event.target.closest("[data-model]");
  if (!option) return;
  selectedModel = option.dataset.model;
  $("#selected-model").textContent = models.find((model) => model.id === selectedModel)?.name || selectedModel;
  modelMenu.hidden = true;
  $("#model-picker").setAttribute("aria-expanded", "false");
  renderModelOptions($(".model-search")?.value || "");
});
modelMenu.addEventListener("input", (event) => {
  if (event.target.matches(".model-search")) renderModelOptions(event.target.value);
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".model-picker-wrap")) {
    modelMenu.hidden = true;
    $("#model-picker").setAttribute("aria-expanded", "false");
  }
});

$$(".suggestion-card").forEach((button) => button.addEventListener("click", () => {
  chatInput.value = button.dataset.prompt;
  chatInput.focus();
  chatInput.dispatchEvent(new Event("input"));
}));
$$(".nav-link").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
$("#history-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-chat-id]");
  if (button) openChat(button.dataset.chatId);
});
$("#clear-history").addEventListener("click", () => {
  chats = [];
  activeChatId = null;
  conversationMessages = [];
  saveChats();
  renderHistory();
  showToast("Recent chats cleared from this browser.");
});
$("#attach-button").addEventListener("click", () => showToast("File attachments will be available when a provider is connected."));
$("#settings-button").addEventListener("click", () => showToast("Settings are coming soon."));
$("#top-settings-button").addEventListener("click", () => showToast("Settings are coming soon."));
$("#mobile-menu-button").addEventListener("click", () => {
  $("#sidebar").classList.add("open");
  $("#mobile-scrim").classList.add("show");
});
$("#mobile-scrim").addEventListener("click", closeMobileMenu);

$("#ratio-choices").addEventListener("click", (event) => {
  const button = event.target.closest("[data-value]");
  if (!button) return;
  selectedRatio = button.dataset.value;
  $$(".choice-chip", $("#ratio-choices")).forEach((chip) => chip.classList.toggle("selected", chip === button));
});
$("#image-model").addEventListener("change", (event) => {
  selectedImageModel = event.target.value;
});
$$(".inspiration-card").forEach((button) => button.addEventListener("click", () => {
  $("#image-prompt").value = button.dataset.imagePrompt;
  $("#image-prompt").focus();
  $("#image-prompt").scrollIntoView({ behavior: "smooth", block: "center" });
}));
$("#generate-button").addEventListener("click", async () => {
  const prompt = $("#image-prompt").value.trim();
  const result = $("#image-result");
  if (!prompt) {
    $("#image-prompt").focus();
    showToast("Add a description first, or start with an inspiration prompt.");
    return;
  }
  if (!selectedImageModel) {
    showToast("No image models are available. Check the Nexus server and reload.");
    return;
  }
  const button = $("#generate-button");
  button.disabled = true;
  button.textContent = "Generating…";
  result.hidden = false;
  result.textContent = "Sending your prompt to OpenRouter…";
  try {
    const model = imageModels.find((item) => item.id === selectedImageModel);
    const promptWithStyle = `${prompt}\n\nStyle direction: ${$("#image-style").value}.`;
    const supportsRatio = model?.supportedParameters?.aspect_ratio?.values?.includes(selectedRatio);
    if (!supportsRatio && selectedRatio !== "1:1") {
      showToast("This image model uses its default aspect ratio.");
    }
    const request = {
      model: selectedImageModel,
      prompt: promptWithStyle,
      aspectRatio: supportsRatio ? selectedRatio : undefined,
    };
    const response = await fetchJson("/api/images", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const image = response.image;
    const imageElement = document.createElement("img");
    imageElement.alt = prompt;
    if (image.url) {
      const imageUrl = new URL(image.url);
      if (imageUrl.protocol !== "https:") throw new Error("OpenRouter returned an unsupported image URL.");
      imageElement.src = imageUrl.href;
    } else if (image.base64 && ["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(image.mediaType)) {
      imageElement.src = `data:${image.mediaType};base64,${image.base64}`;
    } else {
      throw new Error("OpenRouter returned an unsupported image format.");
    }
    const title = document.createElement("strong");
    title.textContent = `Generated with ${model?.name || selectedImageModel}`;
    result.replaceChildren(title, imageElement);
  } catch (error) {
    result.textContent = error.message;
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.innerHTML = '<span>✦</span> Generate image <span class="button-arrow">↗</span>';
  }
  result.hidden = false;
  result.scrollIntoView({ behavior: "smooth", block: "nearest" });
});
$("#library-grid").addEventListener("click", (event) => {
  const card = event.target.closest("[data-prompt-index]");
  if (!card) return;
  const prompt = promptCards[Number(card.dataset.promptIndex)].body;
  if (promptCards[Number(card.dataset.promptIndex)].tag === "IMAGE PROMPT") {
    $("#image-prompt").value = prompt;
    setView("images");
    $("#image-prompt").focus();
  } else {
    setView("chat");
    chatInput.value = prompt;
    chatInput.focus();
    chatInput.dispatchEvent(new Event("input"));
  }
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    resetChat();
  }
  if (event.key === "Escape") {
    closeMobileMenu();
    modelMenu.hidden = true;
    $("#model-picker").setAttribute("aria-expanded", "false");
  }
});

renderModelMenu();
renderHistory();
renderLibrary();
initializeOpenRouter();
