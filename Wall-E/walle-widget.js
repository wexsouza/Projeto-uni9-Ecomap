(function () {
  "use strict";

  var localFrontend = ["localhost", "127.0.0.1"].indexOf(window.location.hostname) !== -1 && window.location.port !== "5000";
  var apiBase = window.WALLE_API_BASE || window.ECOMAP_API_BASE || (window.location.protocol === "file:" || localFrontend ? "http://127.0.0.1:5000" : "");
  var apiUrl = window.WALLE_API_URL || apiBase + "/api/walle/analisar";
  var widget = document.createElement("section");
  widget.className = "walle-widget";
  widget.setAttribute("aria-label", "Assistente WALL-E");
  widget.innerHTML = [
    '<div class="walle-backdrop" aria-hidden="true"></div>',
    '<div class="walle-greeting" role="status">Ola! Eu sou o WALL-E. Posso conversar sobre reciclagem, sustentabilidade e descarte consciente.</div>',
    '<div class="walle-panel" id="walle-panel">',
    '  <div class="walle-topbar"><span class="walle-topbrand">WALL-E <b>/</b> EcoMap</span><button class="walle-close" type="button" aria-label="Fechar WALL-E">&times;</button></div>',
    '  <div class="walle-layout">',
    '  <section class="walle-conversation">',
    '    <div class="walle-chat">',
    '      <div class="walle-chat-log" role="log" aria-live="polite"><p class="walle-chat-message is-walle">Ol&aacute;! Sou o WALL-E. Posso conversar com voc&ecirc; e identificar materiais recicl&aacute;veis.</p></div>',
    '      <div class="walle-preview" hidden><img alt="Previa da imagem selecionada"><span class="walle-preview-name"></span><button class="walle-analyze" type="button">Analisar imagem</button></div>',
    '      <div class="walle-attach-menu" hidden><button type="button" data-attach="camera">Tirar foto</button><button type="button" data-attach="gallery">Escolher imagem</button></div>',
    '      <input class="walle-camera" type="file" accept="image/*" capture="environment" hidden>',
    '      <input class="walle-gallery" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>',
    '      <form class="walle-chat-form"><button class="walle-attach-toggle" type="button" aria-label="Anexar imagem" aria-expanded="false">+</button><input type="text" placeholder="Digite sua mensagem aqui..." aria-label="Mensagem para o WALL-E"><button type="submit" aria-label="Enviar pergunta">&uarr;</button></form>',
    '    </div>',
    '  </section>',
    '  </div>',
    "</div>",
    '<button class="walle-trigger" type="button" aria-expanded="false" aria-controls="walle-panel" aria-label="Abrir WALL-E"><span class="walle-trigger-orbit"><img src="logo%20EcoMap/logo.jpeg" alt=""></span><span>WALL-E</span></button>'
  ].join("");

  document.body.appendChild(widget);

  var panel = widget.querySelector(".walle-panel");
  var trigger = widget.querySelector(".walle-trigger");
  var close = widget.querySelector(".walle-close");
  var backdrop = widget.querySelector(".walle-backdrop");
  var imageInputs = widget.querySelectorAll("input[type=file]");
  var preview = widget.querySelector(".walle-preview");
  var previewImage = preview.querySelector("img");
  var previewName = preview.querySelector(".walle-preview-name");
  var analyzeButton = widget.querySelector(".walle-analyze");
  var chatLog = widget.querySelector(".walle-chat-log");
  var chatForm = widget.querySelector(".walle-chat-form");
  var chatInput = chatForm.querySelector("input");
  var attachToggle = widget.querySelector(".walle-attach-toggle");
  var attachMenu = widget.querySelector(".walle-attach-menu");
  var selectedImage = null;
  window.setTimeout(function () {
    widget.querySelector(".walle-greeting").classList.add("is-hidden");
  }, 5000);

  function setOpen(open) {
    panel.classList.toggle("is-open", open);
    backdrop.classList.toggle("is-open", open);
    trigger.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("walle-modal-open", open);
    if (open) chatInput.focus();
  }

  trigger.addEventListener("click", function () {
    setOpen(!panel.classList.contains("is-open"));
  });
  close.addEventListener("click", function () { setOpen(false); });
  backdrop.addEventListener("click", function () { setOpen(false); });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape") setOpen(false); });

  async function analyzeImage() {
    if (!selectedImage) return;
    var image = selectedImage;
    selectedImage = null;
    var formData = new FormData();
    formData.append("imagem", image);
    preview.hidden = true;
    addChatMessage("Imagem enviada: " + image.name, "is-user");
    var typing = addTypingIndicator();

    try {
      var response = await fetch(apiUrl, { method: "POST", credentials: "include", body: formData });
      var data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data.erro || "Nao foi possivel analisar a imagem.");
      var recyclable = data.reciclavel === true ? "Sim, é reciclável." : data.reciclavel === false ? "Não é reciclável." : "Não foi possível confirmar se é reciclável.";
      var answer = [
        "Identificação: " + (data.objeto || "material não identificado"),
        "Categoria: " + (data.categoria || "indeterminada"),
        recyclable,
        "Preparo: " + (data.preparo || "Consulte um ponto de coleta local."),
        "Destino: " + (data.destino || "Consulte um ponto de coleta local."),
        data.observacao || ""
      ].filter(Boolean).join("\n");
      typing.remove();
      addChatMessage(answer, "is-walle");
    } catch (error) {
      typing.remove();
      addChatMessage(error.message || "Não foi possível conectar ao WALL-E para analisar a imagem.", "is-walle");
    }
  }

  imageInputs.forEach(function (input) {
    input.addEventListener("change", function () {
      if (!input.files.length) return;
      selectedImage = input.files[0];
      attachMenu.hidden = true;
      attachToggle.setAttribute("aria-expanded", "false");
      previewImage.src = URL.createObjectURL(selectedImage);
      previewName.textContent = selectedImage.name;
      preview.hidden = false;
    });
  });
  analyzeButton.addEventListener("click", analyzeImage);

  attachToggle.addEventListener("click", function () {
    attachMenu.hidden = !attachMenu.hidden;
    attachToggle.setAttribute("aria-expanded", String(!attachMenu.hidden));
  });
  widget.querySelectorAll("[data-attach]").forEach(function (button) {
    button.addEventListener("click", function () {
      var inputSelector = button.getAttribute("data-attach") === "camera" ? ".walle-camera" : ".walle-gallery";
      attachMenu.hidden = true;
      attachToggle.setAttribute("aria-expanded", "false");
      widget.querySelector(inputSelector).click();
    });
  });

  async function readJsonResponse(response) {
    var body = await response.text();
    if (!body.trim()) throw new Error("O servidor nao retornou uma resposta. Verifique se o backend esta online.");
    try {
      return JSON.parse(body);
    } catch (error) {
      throw new Error("O servidor retornou uma resposta invalida.");
    }
  }

  function addChatMessage(text, className) {
    var message = document.createElement("p");
    message.className = "walle-chat-message " + className;
    message.textContent = text;
    chatLog.appendChild(message);
    chatLog.scrollTop = chatLog.scrollHeight;
    return message;
  }

  function addTypingIndicator() {
    var message = document.createElement("p");
    message.className = "walle-chat-message is-walle is-typing";
    message.setAttribute("aria-label", "WALL-E está respondendo");
    message.innerHTML = '<span class="walle-sr-only">WALL-E está respondendo</span><span class="walle-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    chatLog.appendChild(message);
    chatLog.scrollTop = chatLog.scrollHeight;
    return message;
  }

  async function submitQuestion(question) {
    if (!question) return;
    addChatMessage(question, "is-user");
    var typing = addTypingIndicator();
    try {
      var response = await fetch(window.WALLE_CHAT_URL || apiBase + "/api/walle/pergunta", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pergunta: question }) });
      var data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data.erro || "Nao foi possivel responder agora.");
      typing.remove();
      addChatMessage(data.resposta, "is-walle");
    } catch (error) {
      typing.remove();
      addChatMessage(error.message || "Nao foi possivel conectar ao WALL-E. Inicie o backend Flask e verifique a chave da OpenAI.", "is-walle");
    }
  }

  chatForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var question = chatInput.value.trim();
    chatInput.value = "";
    submitQuestion(question);
  });
})();
