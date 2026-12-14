const models = [
  { name: "Nexus Reasoner", maker: "Nexus · balanced for everyday ideas", color: "#c3f27a" },
  { name: "GPT-6", maker: "OpenAI · model preview", color: "#87c9a0" },
  { name: "Claude Opus 5.5", maker: "Anthropic · model preview", color: "#d49e7c" },
  { name: "Atral GPT-6", maker: "Atral · model preview", color: "#a99be5" },
  { name: "Luna", maker: "Luna · model preview", color: "#8ab8e7" },
  { name: "Gemini", maker: "Google · model preview", color: "#8da9ee" },
  { name: "DeepSeek", maker: "DeepSeek · model preview", color: "#76c9cb" },
  { name: "Llama", maker: "Meta · model preview", color: "#8fb0e8" },
  { name: "Mistral", maker: "Mistral · model preview", color: "#e5a56e" },
];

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
let selectedModel = models[0].name;
let chats = loadChats();
let activeChatId = null;
let selectedRatio = "1:1";
let toastTimer;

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

function renderModelMenu() {
  modelMenu.innerHTML = `<div class="model-menu-heading">Choose a model</div>${models.map((model) => `
    <button class="model-option${model.name === selectedModel ? " selected" : ""}" type="button" data-model="${model.name}" style="--model-color:${model.color}">
      <span class="model-option-dot"></span>
      <span class="model-option-copy"><strong>${model.name}</strong><small>${model.maker}</small></span>
      ${model.name === selectedModel ? '<span class="model-option-check">✓</span>' : ""}
    </button>`).join("")}`;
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
  conversation.replaceChildren();
  conversation.classList.remove("visible");
  welcomeContent.hidden = false;
  chatInput.value = "";
  chatInput.style.height = "";
  setView("chat");
  chatInput.focus();
}

function appendMessage(role, text) {
  const message = document.createElement("div");
  message.className = `message ${role}`;
  const label = role === "user" ? "You" : selectedModel;
  message.innerHTML = `<span class="message-avatar">${role === "user" ? "Y" : "N"}</span><div class="message-copy"><strong>${escapeHtml(label)}</strong><p></p>${role === "assistant" ? '<span class="demo-label"><span>✦</span> Preview response · Not generated by a live model</span>' : ""}</div>`;
  $(".message-copy p", message).textContent = text;
  conversation.append(message);
  conversation.classList.add("visible");
  welcomeContent.hidden = true;
  conversation.scrollTop = conversation.scrollHeight;
}

function addPreviewReply() {
  const typing = document.createElement("div");
  typing.className = "message assistant";
  typing.innerHTML = '<span class="message-avatar">N</span><div class="message-copy"><strong></strong><div class="thinking-dots" aria-label="Preparing preview"><i></i><i></i><i></i></div></div>';
  $(".message-copy strong", typing).textContent = selectedModel;
  conversation.append(typing);
  conversation.scrollTop = conversation.scrollHeight;
  window.setTimeout(() => {
    typing.remove();
    appendMessage("assistant", `This is a Nexus preview, so I can’t generate a live ${selectedModel} response yet. Your prompt is ready to use once a model provider is connected.\n\nFor now, you can explore the workspace, switch models, or refine your prompt in the Image Studio.`);
  }, 650);
}

function sendMessage() {
  const text = chatInput.value.trim();
  if (!text) {
    chatInput.focus();
    return;
  }
  setView("chat");
  appendMessage("user", text);
  if (!activeChatId) {
    activeChatId = `${Date.now()}`;
    chats.push({ id: activeChatId, title: text.length > 38 ? `${text.slice(0, 38).trim()}…` : text });
    saveChats();
    renderHistory();
  }
  chatInput.value = "";
  chatInput.style.height = "";
  addPreviewReply();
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
  appendMessage("user", chat.title.replace(/…$/, ""));
  addPreviewReply();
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
  $("#selected-model").textContent = selectedModel;
  modelMenu.hidden = true;
  $("#model-picker").setAttribute("aria-expanded", "false");
  renderModelMenu();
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
$$(".inspiration-card").forEach((button) => button.addEventListener("click", () => {
  $("#image-prompt").value = button.dataset.imagePrompt;
  $("#image-prompt").focus();
  $("#image-prompt").scrollIntoView({ behavior: "smooth", block: "center" });
}));
$("#generate-button").addEventListener("click", () => {
  const prompt = $("#image-prompt").value.trim();
  const result = $("#image-result");
  if (!prompt) {
    $("#image-prompt").focus();
    showToast("Add a description first, or start with an inspiration prompt.");
    return;
  }
  result.innerHTML = `<strong>Prompt polished and ready · ${selectedRatio} · ${escapeHtml($("#image-style").value)}</strong>${escapeHtml(prompt)}<br><br>Connect an image provider to generate this image.`;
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
