"use strict";
const $ = (id) => document.getElementById(id);
const fmt = (x, d = 3) => x.toLocaleString("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d });
const CAPAS = {
  "img": { nombre: "Imagen satelital de hoy (Esri)", archivo: null },
  "aef-2020": { nombre: "AlphaEarth 2020 (3 componentes en color)", archivo: "alphaearth_pca_2020.webp", tipo: "pca" },
  "aef-2024": { nombre: "AlphaEarth 2024 (3 componentes en color)", archivo: "alphaearth_pca_2024.webp", tipo: "pca" },
  "tes-2020": { nombre: "TESSERA 2020 (3 componentes en color)", archivo: "tessera_pca_2020.webp", tipo: "pca" },
  "tes-2024": { nombre: "TESSERA 2024 (3 componentes en color)", archivo: "tessera_pca_2024.webp", tipo: "pca" },
  "aef-dist": { nombre: "AlphaEarth: cuánto cambió cada píxel", archivo: "alphaearth_distancia.webp", tipo: "dist" },
  "tes-dist": { nombre: "TESSERA: cuánto cambió cada píxel", archivo: "tessera_distancia.webp", tipo: "dist" },
  "aef-sonda": { nombre: "AlphaEarth + sonda: probabilidad de pérdida", archivo: "alphaearth_sonda.webp", tipo: "prob" },
  "tes-sonda": { nombre: "TESSERA + sonda: probabilidad de pérdida", archivo: "tessera_sonda.webp", tipo: "prob" },
};
const LEYENDAS = {
  pca: "<b>Componentes principales.</b> Los dos años en los mismos colores: lo que no cambió conserva el color; lo que cambia de color, cambió.",
  dist: "<b>1 − coseno entre 2020 y 2024.</b><div class=\"rampa\" style=\"background:linear-gradient(90deg,#000004,#3b0f70,#8c2981,#de4968,#fe9f6d,#fcfdbf)\"></div><div class=\"ext\"><span>igual</span><span>muy distinto</span></div>",
  prob: "<b>Probabilidad de pérdida de bosque</b> que da la sonda (evaluada en bloques que no vio).<div class=\"rampa\" style=\"background:linear-gradient(90deg,#ffffcc,#feb24c,#f03b20,#800026)\"></div><div class=\"ext\"><span>0</span><span>1</span></div>",
  img: "<b>Imagen de fondo</b>: Esri World Imagery, la más reciente que publica.",
  sim: "<b>Parecido a tu punto en 2024</b> (coseno de AlphaEarth a 40 m).<div class=\"rampa\" style=\"background:linear-gradient(90deg,rgba(15,86,54,0),#2f6e78,#c8941a,#fff6c2)\"></div><div class=\"ext\"><span>distinto</span><span>igual</span></div>",
};

const ESTILO = { version: 8, sources: { esri: { type: "raster", tileSize: 256, maxzoom: 19, attribution: "Esri, Maxar, Earthstar Geographics",
  tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"] } },
  layers: [{ id: "esri", type: "raster", source: "esri" }] };

(async () => {
  const meta = await (await fetch("datos/meta.json")).json();
  const m = meta.metricas, A = m.modelos.alphaearth, T = m.modelos.tessera;
  $("ha").textContent = Math.round(m.cambio_real_ha).toLocaleString("es-CO") + " ha";
  $("cifras").innerHTML = [
    ["<span>" + fmt(A.distancia.auc) + "</span>", "AUC de AlphaEarth sin entrenar nada: solo la distancia entre 2020 y 2024"],
    ["<span>" + fmt(T.distancia.auc) + "</span>", "AUC de TESSERA en lo mismo, con el doble de dimensiones"],
    [fmt(A.sonda.auc) + " <small>/ " + fmt(T.sonda.auc) + "</small>", "con una sonda lineal y pocas etiquetas, los dos quedan casi iguales"],
    [fmt(A.distancia_por_anio["2024"]) + " <small>vs " + fmt(A.distancia_por_anio["2021"]) + "</small>", "lo talado en 2024 se ve menos que lo de 2021: el año apenas está en el embedding"],
  ].map(([n, p]) => "<div class=\"cifra\"><div class=\"n\">" + n + "</div><p>" + p + "</p></div>").join("");

  const c = meta.esquinas;
  const lons = c.map((p) => p[0]), lats = c.map((p) => p[1]);
  const limites = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
  const opts = { style: ESTILO, bounds: limites, fitBoundsOptions: { padding: 20 }, dragRotate: false, attributionControl: { compact: true } };
  const izq = new maplibregl.Map({ container: "mapa-izq", ...opts });
  const der = new maplibregl.Map({ container: "mapa-der", ...opts });
  der.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

  // los dos mapas se mueven juntos
  let moviendo = false;
  const sync = (a, b) => a.on("move", () => { if (moviendo) return; moviendo = true; b.jumpTo({ center: a.getCenter(), zoom: a.getZoom() }); moviendo = false; });
  sync(izq, der); sync(der, izq);

  const listos = (map) => new Promise((r) => map.on("load", r));
  await Promise.all([listos(izq), listos(der)]);
  for (const map of [izq, der]) {
    for (const [k, l] of Object.entries(CAPAS)) {
      if (!l.archivo) continue;
      map.addSource(k, { type: "image", url: "datos/" + l.archivo, coordinates: c });
      map.addLayer({ id: k, type: "raster", source: k, layout: { visibility: "none" }, paint: { "raster-fade-duration": 0, "raster-resampling": "nearest" } });
    }
    map.addSource("hansen", { type: "image", url: "datos/hansen_2021_2024.webp", coordinates: c });
    map.addLayer({ id: "hansen", type: "raster", source: "hansen", paint: { "raster-opacity": 0.55, "raster-fade-duration": 0 } });
    map.addSource("marco", { type: "geojson", data: { type: "Feature", geometry: { type: "Polygon", coordinates: [[...c, c[0]]] } } });
    map.addLayer({ id: "marco", type: "line", source: "marco", paint: { "line-color": "#f4f2ea", "line-width": 1.5, "line-dasharray": [3, 2] } });
  }
  for (const [sel, def] of [["izq", "aef-2020"], ["der", "aef-2024"]]) {
    $(sel).innerHTML = Object.entries(CAPAS).map(([k, l]) => "<option value=\"" + k + "\"" + (k === def ? " selected" : "") + ">" + l.nombre + "</option>").join("");
    $(sel).addEventListener("change", pintar);
  }
  $("hansen").addEventListener("change", pintar);
  let simActiva = false;
  function pintar() {
    for (const [map, sel] of [[izq, "izq"], [der, "der"]]) {
      for (const k of Object.keys(CAPAS)) if (CAPAS[k].archivo) map.setLayoutProperty(k, "visibility", $(sel).value === k ? "visible" : "none");
      map.setLayoutProperty("hansen", "visibility", $("hansen").checked ? "visible" : "none");
    }
    const tipos = [...new Set([CAPAS[$("izq").value].tipo || "img", CAPAS[$("der").value].tipo || "img"])];
    $("leyenda").innerHTML = (simActiva ? [LEYENDAS.sim] : []).concat(tipos.map((t) => LEYENDAS[t])).map((h) => "<div>" + h + "</div>").join("<hr style=\"border:0;border-top:1px solid rgba(28,51,40,.18);margin:2px 0\">") +
      ($("hansen").checked ? "<div><span style=\"display:inline-block;width:10px;height:10px;background:#b3261e;margin-right:6px\"></span>pérdida 2021-2024 (Hansen v1.12)</div>" : "");
  }
  pintar();

  // cortina
  const mapas = $("mapas"), cortina = $("cortina");
  const poner = (f) => { f = Math.max(0, Math.min(1, f)); cortina.style.left = f * 100 + "%"; $("mapa-der").style.clipPath = "inset(0 0 0 " + f * 100 + "%)"; cortina.setAttribute("aria-valuenow", String(Math.round(f * 100))); };
  let arrastrando = false;
  cortina.addEventListener("pointerdown", (e) => { arrastrando = true; cortina.setPointerCapture(e.pointerId); });
  cortina.addEventListener("pointermove", (e) => { if (arrastrando) { const r = mapas.getBoundingClientRect(); poner((e.clientX - r.left) / r.width); } });
  cortina.addEventListener("pointerup", () => { arrastrando = false; });
  cortina.addEventListener("keydown", (e) => { const v = Number(cortina.getAttribute("aria-valuenow")) / 100; if (e.key === "ArrowLeft") poner(v - 0.05); if (e.key === "ArrowRight") poner(v + 0.05); });

  // similitud: un clic, y el mapa se pinta por parecido al punto
  const s = meta.similitud;
  let emb = null;
  const cargarEmb = async () => emb || (emb = new Int8Array(await (await fetch("datos/" + s.archivo)).arrayBuffer()));
  // de lon/lat a fila/columna: interpolación bilineal inversa sobre las cuatro esquinas (el área es chica y casi un rectángulo)
  const [nw, ne, se, sw] = c;
  function aCelda(lon, lat) {
    const u = ((lon - nw[0]) / (ne[0] - nw[0]) + (lon - sw[0]) / (se[0] - sw[0])) / 2;
    const v = ((nw[1] - lat) / (nw[1] - sw[1]) + (ne[1] - lat) / (ne[1] - se[1])) / 2;
    return [Math.floor(v * s.alto), Math.floor(u * s.ancho)];
  }
  const desq = new Float32Array(256);
  for (let i = -128; i < 128; i++) desq[i & 255] = i === -128 ? NaN : Math.sign(i) * (i / 127.5) ** 2;
  async function similitud(lon, lat) {
    const [fi, co] = aCelda(lon, lat);
    if (fi < 0 || co < 0 || fi >= s.alto || co >= s.ancho) return;
    const e = await cargarEmb(), D = s.dim, n = s.alto * s.ancho;
    const ref = new Float32Array(D); let nr = 0;
    for (let k = 0; k < D; k++) { ref[k] = desq[e[(fi * s.ancho + co) * D + k] & 255]; nr += ref[k] * ref[k]; }
    nr = Math.sqrt(nr) || 1;
    const sim = new Float32Array(n);
    for (let p = 0; p < n; p++) {
      let dot = 0, nn = 0;
      for (let k = 0; k < D; k++) { const x = desq[e[p * D + k] & 255]; dot += x * ref[k]; nn += x * x; }
      sim[p] = dot / (nr * (Math.sqrt(nn) || 1));
    }
    const lienzo = document.createElement("canvas"); lienzo.width = s.ancho; lienzo.height = s.alto;
    const ctx = lienzo.getContext("2d"), img = ctx.createImageData(s.ancho, s.alto);
    const rampa = [[47, 110, 120], [200, 148, 26], [255, 246, 194]];
    for (let p = 0; p < n; p++) {
      const t = Math.max(0, Math.min(1, (sim[p] - 0.6) / 0.4));
      const seg = t < 0.5 ? 0 : 1, f = t < 0.5 ? t * 2 : (t - 0.5) * 2;
      for (let k = 0; k < 3; k++) img.data[p * 4 + k] = rampa[seg][k] + (rampa[seg + 1][k] - rampa[seg][k]) * f;
      img.data[p * 4 + 3] = Number.isNaN(sim[p]) ? 0 : Math.round(235 * t);
    }
    ctx.putImageData(img, 0, 0);
    const url = lienzo.toDataURL();
    for (const map of [izq, der]) {
      if (map.getSource("sim")) map.getSource("sim").updateImage({ url, coordinates: c });
      else {
        map.addSource("sim", { type: "image", url, coordinates: c });
        map.addLayer({ id: "sim", type: "raster", source: "sim", paint: { "raster-fade-duration": 0 } }, "marco");
        map.addSource("punto", { type: "geojson", data: { type: "Point", coordinates: [lon, lat] } });
        map.addLayer({ id: "punto", type: "circle", source: "punto", paint: { "circle-radius": 6, "circle-color": "#f4f2ea", "circle-stroke-color": "#0d1f15", "circle-stroke-width": 2 } });
      }
      map.getSource("punto").setData({ type: "Point", coordinates: [lon, lat] });
      map.setLayoutProperty("sim", "visibility", "visible"); map.setLayoutProperty("punto", "visibility", "visible");
    }
    simActiva = true; $("limpiar").hidden = false; pintar();
  }
  for (const map of [izq, der]) map.on("click", (e) => similitud(e.lngLat.lng, e.lngLat.lat));
  $("limpiar").addEventListener("click", () => {
    for (const map of [izq, der]) if (map.getLayer("sim")) { map.setLayoutProperty("sim", "visibility", "none"); map.setLayoutProperty("punto", "visibility", "none"); }
    simActiva = false; $("limpiar").hidden = true; pintar();
  });
})();
