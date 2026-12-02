(function () {
  "use strict";
  var session = sessaoObter();
  var mapStatus = document.getElementById("map-status");
  var map = L.map("collector-map", Object.assign({ zoomControl: false }, window.ecomapStateMapOptions()));
  window.ecomapFitState(map);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  window.ecomapAddBaseMap(map, function () {
    mapStatus.textContent = "Mapa indisponível. Verifique a conexão e recarregue a página.";
  });

  var donations = [];
  var selected = null;
  var loadingDonations = false;
  var markers = L.layerGroup().addTo(map);

  function esc(value) {
    return String(value || "—").replace(/[&<>\"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }
  function address(item) {
    return [item.address, item.city, item.cep].filter(Boolean).join(", ");
  }
  function icon(accepted) {
    var color = accepted ? "#63a8f4" : "#55d99c";
    return L.divIcon({ className: "", html: '<span class="map-donation-marker" style="background:' + color + '"></span>', iconSize: [24, 24], iconAnchor: [12, 12] });
  }
  function renderList() {
    var accepted = donations.filter(function (item) { return item.status === "aceita" && String(item.collectorId) === String(session.id); });
    document.getElementById("accepted-count").textContent = accepted.length;
    document.getElementById("accepted-badge").textContent = accepted.length;
    var list = document.getElementById("accepted-list");
    if (!accepted.length) {
      list.innerHTML = '<div class="empty-data compact-empty"><span>✓</span><p>Nenhuma coleta aceita ainda.</p><small>Selecione um ponto para começar.</small></div>';
      return;
    }
    list.innerHTML = accepted.map(function (item) {
      return '<article class="history-item"><strong>' + esc(item.name) + '</strong><span>' + esc(item.type) + ' · ' + esc(item.quantity || "Quantidade não informada") + '</span><span>' + esc(address(item)) + '</span><span class="history-state">Aceita por você</span></article>';
    }).join("");
  }
  function selectDonation(item) {
    selected = item;
    var isMine = item.status === "aceita" && String(item.collectorId) === String(session.id);
    document.getElementById("selection-empty").hidden = true;
    var details = document.getElementById("selection-details");
    details.hidden = false;
    details.innerHTML = '<div class="detail-row"><span>Material</span><strong>' + esc(item.name) + '</strong></div>' +
      '<div class="detail-row"><span>Categoria</span><strong>' + esc(item.type) + '</strong></div>' +
      '<div class="detail-row"><span>Quantidade</span><strong>' + esc(item.quantity || "Não informada") + '</strong></div>' +
      '<div class="detail-row"><span>Endereço para retirada</span><strong>' + esc(address(item)) + '</strong></div>' +
      '<div class="detail-row"><span>Material limpo e separado</span><strong>' + (item.clean ? "Sim" : "Não informado") + '</strong></div>' +
      '<div class="detail-row"><span>Doador</span><strong>' + esc(item.ownerName || "Doador EcoMap") + '</strong></div>' +
      '<div class="detail-row"><span>Situação</span><strong>' + (isMine ? "Aceita por você" : "Disponível") + '</strong></div>';
    var button = document.getElementById("accept-collection");
    button.disabled = isMine;
    button.textContent = isMine ? "Coleta aceita" : "Aceitar coleta";
    document.getElementById("collector-status").textContent = "";
  }
  function renderMap() {
    markers.clearLayers();
    var visible = donations.filter(function (item) {
      return item.position && (item.status === "disponivel" || (item.status === "aceita" && String(item.collectorId) === String(session.id)));
    });
    visible.forEach(function (item) {
      var accepted = item.status === "aceita";
      var marker = L.marker(item.position, { icon: icon(accepted) }).addTo(markers);
      marker.bindPopup("<strong>" + esc(item.name) + "</strong><br>" + esc(item.type) + " · " + esc(item.quantity || "Quantidade não informada") + "<br>" + (accepted ? "Sua coleta" : "Disponível para retirada"));
      marker.on("click", function () { selectDonation(item); });
    });
    var count = donations.filter(function (item) { return item.status === "disponivel"; }).length;
    document.getElementById("available-count").textContent = count;
    mapStatus.textContent = count + (count === 1 ? " ponto ativo" : " pontos ativos");
  }

  async function loadDonations() {
    if (loadingDonations) return;
    loadingDonations = true;
    var selectedId = selected && selected.id;
    try {
      var response = await fetch(ecomapApiUrl("/api/doacoes"), { credentials: "include" });
      var result = await response.json();
      if (!response.ok) throw new Error(result.erro || "Não foi possível carregar os materiais.");
      donations = result.doacoes || [];
      renderMap();
      renderList();
      if (selectedId) {
        var refreshedSelection = donations.find(function (item) { return String(item.id) === String(selectedId); });
        if (refreshedSelection) selectDonation(refreshedSelection);
        else {
          selected = null;
          document.getElementById("selection-details").hidden = true;
          document.getElementById("selection-empty").hidden = false;
          document.querySelector("#selection-empty p").textContent = "Este ponto não está mais disponível.";
          document.querySelector("#selection-empty small").textContent = "Outra pessoa pode ter aceitado esta coleta.";
          document.getElementById("accept-collection").disabled = true;
        }
      }
    } catch (error) {
      mapStatus.textContent = "Não foi possível carregar os pontos. Entre novamente e recarregue.";
      console.error("Falha ao carregar pontos do EcoMap:", error);
    } finally {
      loadingDonations = false;
    }
  }

  document.getElementById("accept-collection").addEventListener("click", async function () {
    if (!selected) return;
    var button = document.getElementById("accept-collection");
    var status = document.getElementById("collector-status");
    button.disabled = true;
    status.textContent = "Confirmando coleta...";
    try {
      var response = await fetch(ecomapApiUrl("/api/doacoes/" + encodeURIComponent(selected.id) + "/aceitar"), {
        method: "POST", credentials: "include"
      });
      var result = await response.json();
      if (!response.ok) throw new Error(result.erro || "Não foi possível aceitar esta coleta.");
      var updated = result.doacao;
      donations = donations.map(function (item) { return String(item.id) === String(updated.id) ? updated : item; });
      renderMap();
      renderList();
      selectDonation(updated);
      status.textContent = "Coleta aceita e salva. Ela já aparece na sua lista.";
    } catch (error) {
      status.textContent = error.message || "Não foi possível aceitar esta coleta.";
      button.disabled = false;
    }
  });

  var menuToggle = document.querySelector(".menu-toggle"), navigation = document.querySelector(".topnav");
  menuToggle.addEventListener("click", function () {
    var open = menuToggle.classList.toggle("is-open");
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
    navigation.classList.toggle("is-open", open);
  });
  document.querySelectorAll("[data-scroll]").forEach(function (button) {
    button.addEventListener("click", function () {
      document.getElementById(button.dataset.scroll).scrollIntoView({ behavior: "smooth" });
      navigation.classList.remove("is-open");
      menuToggle.classList.remove("is-open");
      menuToggle.setAttribute("aria-expanded", "false");
    });
  });
  window.addEventListener("resize", function () { if (window.innerWidth > 760) navigation.classList.remove("is-open"); });

  loadDonations();
  window.setInterval(function () {
    if (document.visibilityState === "visible") loadDonations();
  }, 5000);
}());
