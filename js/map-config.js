(function () {
  "use strict";
  var config = {
    tiles: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    maxZoom: 19,
    minZoom: 6,
    // Extremos oficiais do estado de São Paulo: N, S, L e O (IBGE).
    stateBounds: [[-25.31222, -53.11], [-19.77972, -44.16139]]
  };

  window.ECOMAP_MAP_CONFIG = config;
  window.ecomapStateMapOptions = function () {
    return {
      maxBounds: config.stateBounds,
      maxBoundsViscosity: 1,
      minZoom: config.minZoom,
      zoomSnap: 0.25
    };
  };
  window.ecomapFitState = function (map) {
    map.fitBounds(config.stateBounds, { padding: [16, 16], maxZoom: 7 });
  };

  window.ecomapAddBaseMap = function (map, onTileError) {
    var layer = L.tileLayer(config.tiles, {
      attribution: config.attribution,
      maxZoom: config.maxZoom,
      // Let the browser use the provider's normal cache headers.
      updateWhenIdle: true,
      keepBuffer: 2
    });
    if (onTileError) layer.on("tileerror", onTileError);
    return layer.addTo(map);
  };
}());
