(function () {
  "use strict";

  var saoPauloBounds = L.latLngBounds(window.ECOMAP_MAP_CONFIG.stateBounds);
  var materialColors = { plastico: "#e2b93b", papel: "#8ca6b5", metal: "#7b858c", vidro: "#4d9f83", eletronico: "#8066a8", textil: "#d47755" };
  var status = document.querySelector(".map-status");
  var donationMarkers = L.layerGroup();
  var map = L.map("donor-map", Object.assign({ zoomControl: false }, window.ecomapStateMapOptions()));
  window.ecomapFitState(map);
  donationMarkers.addTo(map);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  window.ecomapAddBaseMap(map, function () {
    status.textContent = "Mapa indisponível. Verifique a conexão e recarregue a página.";
  });

  function markerIcon(color) {
    return L.divIcon({ className: "", html: '<span class="map-donation-marker" style="background:' + color + '"></span>', iconSize: [24, 24], iconAnchor: [12, 12] });
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>\"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[character];
    });
  }
  function showDonation(donation) {
    if (!donation.position || donation.status === "concluida") return;
    var marker = L.marker(donation.position, { icon: markerIcon(materialColors[donation.type] || "#4d9f83") }).addTo(donationMarkers);
    marker.bindPopup("<strong>" + escapeHtml(donation.name) + "</strong><br>Tipo: " + escapeHtml(donation.type) +
      "<br>Quantidade: " + escapeHtml(donation.quantity || "Não informada") +
      "<br>Endereço: " + escapeHtml([donation.address, donation.city, donation.cep].filter(Boolean).join(", ")) +
      "<br>Status: " + (donation.status === "aceita" ? "Coleta aceita" : "Disponível"));
  }
  var savedDonations = [];
  var loadingDonations = false;
  document.querySelector(".map-status").textContent = "Carregando pontos...";

  async function carregarDoacoes() {
    if (loadingDonations) return;
    loadingDonations = true;
    try {
      await migrarDoacoesLocais();
      var response = await fetch(ecomapApiUrl("/api/doacoes"), { credentials: "include" });
      var result = await response.json();
      if (!response.ok) throw new Error(result.erro || "Não foi possível carregar os materiais.");
      savedDonations = result.doacoes || [];
      donationMarkers.clearLayers();
      savedDonations.forEach(showDonation);
      status.textContent = savedDonations.filter(function (item) { return item.status !== "concluida"; }).length + " pontos ativos";
    } catch (error) {
      status.textContent = "Não foi possível carregar os pontos. Entre novamente e tente recarregar.";
      console.error("Falha ao carregar pontos do EcoMap:", error);
    } finally {
      loadingDonations = false;
    }
  }

  async function migrarDoacoesLocais() {
    var session = sessaoObter();
    if (!session || session.tipo !== "doador") return;
    var flag = "ecomaps_migracao_doacoes_" + session.id;
    var migrated;
    try { migrated = JSON.parse(localStorage.getItem(flag) || "[]"); }
    catch (error) { migrated = []; }
    var legacy;
    try { legacy = JSON.parse(localStorage.getItem("ecomaps_doacoes") || "[]"); }
    catch (error) { legacy = []; }
    var owned = legacy.filter(function (item) {
      return String(item.ownerId) === String(session.id) && item.position && item.status === "disponivel" && migrated.indexOf(item.id) === -1;
    });
    for (var index = 0; index < owned.length; index += 1) {
      var item = owned[index];
      var response = await fetch(ecomapApiUrl("/api/doacoes"), {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item)
      });
      var result = await response.json();
      if (!response.ok) throw new Error(result.erro || "Não foi possível migrar um material antigo.");
      migrated.push(item.id);
      localStorage.setItem(flag, JSON.stringify(migrated));
    }
  }
  carregarDoacoes();
  window.setInterval(function () {
    if (document.visibilityState === "visible") carregarDoacoes();
  }, 5000);

  async function geocode(address, city, cep) {
    var response = await fetch(ecomapApiUrl("/api/geocodificar"), {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: address, city: city, cep: cep })
    });
    var result = await response.json();
    if (!response.ok) throw new Error(result.erro || "Não foi possível localizar esse endereço.");
    var position = result.position.map(Number);
    if (!saoPauloBounds.contains(position)) throw new Error("Esse endereço fica fora da área atendida em São Paulo.");
    return position;
  }

  var menuToggle = document.querySelector(".menu-toggle");
  var navigation = document.querySelector(".topnav");

  function closeNavigation() {
    menuToggle.classList.remove("is-open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Abrir menu");
    navigation.classList.remove("is-open");
  }

  menuToggle.addEventListener("click", function () {
    var isOpen = menuToggle.classList.toggle("is-open");
    menuToggle.setAttribute("aria-expanded", String(isOpen));
    menuToggle.setAttribute("aria-label", isOpen ? "Fechar menu" : "Abrir menu");
    navigation.classList.toggle("is-open", isOpen);
  });

  document.querySelectorAll("[data-scroll]").forEach(function (button) {
    button.addEventListener("click", function () {
      document.getElementById(button.dataset.scroll).scrollIntoView({ behavior: "smooth" });
      closeNavigation();
    });
  });

  window.addEventListener("resize", function () {
    if (window.innerWidth > 760) closeNavigation();
  });

  document.querySelector("#donation-form").addEventListener("submit", async function (event) {
    event.preventDefault();
    var name = document.querySelector("#material-name").value.trim();
    var type = document.querySelector("#material-type").value;
    var address = document.querySelector("#donation-address").value.trim();
    var city = document.querySelector("#donation-city").value.trim();
    var cep = document.querySelector("#donation-cep").value.trim();
    var formStatus = document.querySelector("#donation-status");
    if (!name || !type || !address || !city || !cep) return;
    if (!/^\d{5}-?\d{3}$/.test(cep)) {
      formStatus.textContent = "Informe um CEP valido no formato 00000-000.";
      return;
    }
    formStatus.textContent = "Localizando o ponto da sua disponibilizacao...";
    try {
      var position = await geocode(address, city, cep);
      var donation = {
        name: name, type: type, quantity: document.querySelector("#material-quantity").value.trim(),
        address: address, city: city, cep: cep, clean: document.querySelector("#material-clean").checked,
        position: position
      };
      var response = await fetch(ecomapApiUrl("/api/doacoes"), {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(donation)
      });
      var result = await response.json();
      if (!response.ok) throw new Error(result.erro || "Não foi possível publicar o material.");
      donation = result.doacao;
      savedDonations.unshift(donation);
      showDonation(donation);
      status.textContent = savedDonations.filter(function (item) { return item.status !== "concluida"; }).length + " pontos ativos";
      map.setView(position, 16);
      formStatus.textContent = "Material disponibilizado com sucesso.";
      document.querySelector("#donation-form").reset();
    } catch (error) { formStatus.textContent = error.message || "Nao foi possivel adicionar o material."; }
  });
})();
