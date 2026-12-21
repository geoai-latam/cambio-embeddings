// Explorador de AlphaEarth: lee los COG de 64 bandas directo de Source Cooperative con geotiff.js, en una de sus
// vistas reducidas, y calcula en el navegador el cambio entre dos años, los colores comunes y el parecido.
import * as G from "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/+esm";
import { ZSTDDecoder } from "https://cdn.jsdelivr.net/npm/zstddec@0.1.0/+esm";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ANIOS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const EJEMPLOS = [
  ["San Vicente del Caguán", -74.77, 2.12, "deforestación"], ["Novo Progresso", -55.38, -7.05, "BR-163"],
  ["Madre de Dios", -70.0, -12.9, "minería de oro"], ["Chaco paraguayo", -60.5, -22.3, "desmonte"],
  ["Petén", -90.5, 17.4, "frontera agrícola"], ["Sabana de Bogotá", -74.15, 4.68, "ciudad que crece"],
];

// AlphaEarth viene comprimido con zstd, que geotiff.js no trae: se le enseña
const zstd = new ZSTDDecoder(); const listo = zstd.init();
class Zstd extends G.BaseDecoder {
  constructor(fd) { super(); this.n = (fd.TileWidth || fd.ImageWidth) * (fd.TileLength || fd.RowsPerStrip) * (fd.BitsPerSample[0] / 8) * (fd.PlanarConfiguration === 1 ? fd.SamplesPerPixel : 1); }
  decodeBlock(buf) { return zstd.decode(new Uint8Array(buf), this.n).buffer; }
}
G.addDecoder(50000, () => listo.then(() => Zstd));

// int8 a valor: (x/127,5)² con el signo de x; -128 es «sin dato»
const LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) { const x = i - 128; LUT[i] = x === -128 ? NaN : Math.sign(x) * (x / 127.5) ** 2; }

// ---------- UTM <-> grados (WGS84)
function utmAGrados(epsg, E, N) {
  const zona = epsg % 100, sur = epsg > 32700, a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2), x = E - 500000, y = sur ? N - 10000000 : N;
  const mu = y / k0 / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu);
  const C1 = ep2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2);
  const R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = x / (N1 * k0);
  const lat = p1 - (N1 * Math.tan(p1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1);
  return [(zona - 1) * 6 - 180 + 3 + lon * 180 / Math.PI, lat * 180 / Math.PI];
}
function gradosAUtm(epsg, lon, lat) {
  const zona = epsg % 100, sur = epsg > 32700, a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const fi = lat * Math.PI / 180, l0 = ((zona - 1) * 6 - 180 + 3) * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(fi) ** 2), T = Math.tan(fi) ** 2, C = ep2 * Math.cos(fi) ** 2, A = Math.cos(fi) * (lon * Math.PI / 180 - l0);
  const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * fi - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * fi) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * fi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * fi));
  const E = 500000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
  const Nn = k0 * (M + N * Math.tan(fi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
  return [E, sur ? Nn + 10000000 : Nn];
}

// ---------- índice por zona UTM
const indice = await (await fetch("aef/zonas.json")).json();
const zonasCargadas = {};
async function zona(epsg) { if (!zonasCargadas[epsg]) zonasCargadas[epsg] = fetch("aef/" + epsg + ".json").then((r) => r.ok ? r.json() : []); return zonasCargadas[epsg]; }
async function teselaEn(lon, lat) {
  const z = Math.floor((lon + 180) / 6) + 1;
  for (const epsg of [32600 + z, 32700 + z]) {
    if (!indice.zonas[epsg]) continue;
    const ts = await zona(epsg);
    for (const t of ts) {
      const [E, N] = gradosAUtm(epsg, lon, lat);
      if (E >= t.u[0] && E < t.u[2] && N >= t.u[1] && N < t.u[3]) return { epsg, ...t };
    }
  }
  return null;
}
const urlDe = (t, anio) => indice.base + anio + "/" + (t.epsg % 100) + (t.epsg > 32700 ? "S" : "N") + "/" + t.a[anio] + ".tiff";

// ---------- mapa
const mapa = new maplibregl.Map({ container: "mapa", center: [-66, -8], zoom: 3.2, dragRotate: false, attributionControl: { compact: true },
  style: { version: 8, glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
    sources: { esri: { type: "raster", tileSize: 256, maxzoom: 19, attribution: "Imagen: Esri, Maxar, Earthstar Geographics · Embeddings: AlphaEarth Foundations (Google DeepMind), CC BY 4.0",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"] } },
    layers: [{ id: "esri", type: "raster", source: "esri" }] } });
mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
const vacio = { type: "FeatureCollection", features: [] };
mapa.on("load", () => {
  mapa.addSource("marco", { type: "geojson", data: vacio });
  mapa.addLayer({ id: "marco", type: "line", source: "marco", paint: { "line-color": "#c8941a", "line-width": 2.5, "line-dasharray": [2, 1.2] } });
  mapa.addSource("punto", { type: "geojson", data: vacio });
  mapa.addLayer({ id: "punto", type: "circle", source: "punto", paint: { "circle-radius": 6, "circle-color": "#fff", "circle-stroke-color": "#0d1f15", "circle-stroke-width": 2.5 } });
  const q = new URLSearchParams(location.search);
  if (q.get("lon") && q.get("lat")) elegirLugar(Number(q.get("lon")), Number(q.get("lat")), q.get("nombre") || "");
});
const marcoGeo = (t) => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[t.u[0], t.u[3]], [t.u[2], t.u[3]], [t.u[2], t.u[1]], [t.u[0], t.u[1]], [t.u[0], t.u[3]]].map(([E, N]) => utmAGrados(t.epsg, E, N))] } });

// ---------- 1. dónde
let tesela = null, estado = null;
$("ejemplos").innerHTML = EJEMPLOS.map(([n, , , q], i) => "<button type=\"button\" data-i=\"" + i + "\" title=\"" + esc(q) + "\"><span class=\"geo\">" + esc(n) + "</span></button>").join("");
$("ejemplos").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { const [n, lon, lat] = EJEMPLOS[Number(b.dataset.i)]; elegirLugar(lon, lat, n); }));
mapa.on("click", (ev) => {
  if (estado && tesela && dentro(ev.lngLat)) { parecido(ev.lngLat); return; }
  elegirLugar(ev.lngLat.lng, ev.lngLat.lat, "");
});
function dentro(ll) { const [E, N] = gradosAUtm(tesela.epsg, ll.lng, ll.lat); return E >= tesela.u[0] && E < tesela.u[2] && N >= tesela.u[1] && N < tesela.u[3]; }

async function elegirLugar(lon, lat, nombre) {
  const t = await teselaEn(lon, lat);
  if (!t) { aviso("AlphaEarth no tiene datos en ese punto (o está fuera de América Latina)."); return; }
  tesela = t; estado = null; quitarCapa(); $("resultado").hidden = true;
  mapa.getSource("marco").setData(marcoGeo(t)); mapa.getSource("punto").setData(vacio);
  const g = marcoGeo(t).geometry.coordinates[0];
  mapa.fitBounds([[Math.min(...g.map((p) => p[0])), Math.min(...g.map((p) => p[1]))], [Math.max(...g.map((p) => p[0])), Math.max(...g.map((p) => p[1]))]], { padding: 40, duration: 900 });
  const anios = ANIOS.filter((y) => t.a[y]);
  for (const [id, def] of [["anio-a", anios.includes(2018) ? 2018 : anios[0]], ["anio-b", anios[anios.length - 1]]]) $(id).innerHTML = anios.map((y) => "<option" + (y === def ? " selected" : "") + ">" + y + "</option>").join("");
  const km = Math.round((t.u[2] - t.u[0]) / 1000);
  $("tesela").hidden = false;
  $("tesela").innerHTML = (nombre ? "<span class=\"geo\">" + esc(nombre) + "</span> · " : "") + "tesela de " + km + " × " + km + " km, zona UTM " + (t.epsg % 100) + (t.epsg > 32700 ? " sur" : " norte") + " · " + anios.length + " años con datos";
  $("ver").disabled = false; $("ver").textContent = "Ver el cambio";
}
function aviso(t) { $("aviso").hidden = !t; $("aviso").textContent = t || ""; if (t) setTimeout(() => { $("aviso").hidden = true; }, 4000); }

// ---------- búsqueda de lugares (Photon sobre OpenStreetMap)
let tq = null;
$("q").addEventListener("input", () => {
  clearTimeout(tq); const q = $("q").value.trim();
  if (q.length < 3) { $("q-lista").hidden = true; return; }
  tq = setTimeout(async () => {
    try {
      const r = await (await fetch("https://photon.komoot.io/api/?limit=6&q=" + encodeURIComponent(q) + "&lat=-8&lon=-66")).json();
      const fs = (r.features || []).filter((f) => f.geometry);
      $("q-lista").innerHTML = fs.map((f, i) => "<li tabindex=\"0\" data-i=\"" + i + "\"><b>" + esc(f.properties.name || q) + "</b> <span>" + esc([f.properties.state, f.properties.country].filter(Boolean).join(", ")) + "</span></li>").join("") || "<li>Sin resultados</li>";
      $("q-lista").hidden = false;
      $("q-lista").querySelectorAll("li[data-i]").forEach((li) => { const ir = () => { const f = fs[Number(li.dataset.i)]; $("q-lista").hidden = true; $("q").value = f.properties.name || q; elegirLugar(f.geometry.coordinates[0], f.geometry.coordinates[1], f.properties.name || ""); }; li.addEventListener("click", ir); li.addEventListener("keydown", (k) => { if (k.key === "Enter") ir(); }); });
    } catch { $("q-lista").innerHTML = "<li>El buscador de lugares no respondió: toca el mapa</li>"; $("q-lista").hidden = false; }
  }, 350);
});

// ---------- nivel
let lado = 256;
$("niveles").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { $("niveles").querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b))); lado = Number(b.dataset.px); }));

// ---------- lectura de un año
const cache = new Map();
async function leerAnio(t, anio, px, alAvanzar) {
  const clave = t.a[anio] + "@" + px;
  if (cache.has(clave)) return cache.get(clave);
  const tif = await G.fromUrl(urlDe(t, anio), { cacheSize: 64 });
  const n = await tif.getImageCount();
  let im = null, im0 = await tif.getImage(0);
  for (let k = 0; k < n; k++) { const x = await tif.getImage(k); if (x.getWidth() === px) { im = x; break; } }
  if (!im) throw new Error("no hay vista de " + px + " px");
  const bandas = [];
  for (let b0 = 0; b0 < 64; b0 += 16) { // de a 16 bandas, para poder contar el avance
    const r = await im.readRasters({ samples: [...Array(16).keys()].map((i) => b0 + i) });
    for (const x of r) bandas.push(x);
    alAvanzar((b0 + 16) / 64);
  }
  // los COG de AlphaEarth van de sur a norte (escala de y positiva): se voltean para pintarlos
  const sur = (im0.fileDirectory.ModelTransformation || [0, 0, 0, 0, 0, -1])[5] > 0 || (im0.fileDirectory.ModelPixelScale || [0, -1])[1] < 0;
  const w = im.getWidth(), h = im.getHeight(), v = new Float32Array(w * h * 64);
  for (let y = 0; y < h; y++) {
    const yy = sur ? h - 1 - y : y;
    for (let x = 0; x < w; x++) { const o = (y * w + x) * 64, s = yy * w + x; for (let b = 0; b < 64; b++) v[o + b] = LUT[bandas[b][s] + 128]; }
  }
  const out = { w, h, v };
  cache.set(clave, out);
  return out;
}

// ---------- cálculo
function normalizar(v, n) { const u = new Float32Array(n * 64); for (let i = 0; i < n; i++) { let s = 0; for (let b = 0; b < 64; b++) s += v[i * 64 + b] ** 2; s = Math.sqrt(s); for (let b = 0; b < 64; b++) u[i * 64 + b] = s > 0 ? v[i * 64 + b] / s : NaN; } return u; }
function cambio(A, B, n) { const d = new Float32Array(n); for (let i = 0; i < n; i++) { let c = 0; for (let b = 0; b < 64; b++) c += A[i * 64 + b] * B[i * 64 + b]; d[i] = 1 - c; } return d; }
function pca3(arrs, n) {
  // covarianza de una muestra de los años juntos, y tres vectores propios por potencia con deflación
  const paso = Math.max(1, Math.floor(n / 6000)), media = new Float64Array(64); let m = 0;
  for (const X of arrs) for (let i = 0; i < n; i += paso) { if (isNaN(X[i * 64])) continue; for (let b = 0; b < 64; b++) media[b] += X[i * 64 + b]; m++; }
  for (let b = 0; b < 64; b++) media[b] /= m;
  const C = new Float64Array(64 * 64);
  for (const X of arrs) for (let i = 0; i < n; i += paso) { if (isNaN(X[i * 64])) continue; for (let a = 0; a < 64; a++) { const da = X[i * 64 + a] - media[a]; for (let b = a; b < 64; b++) C[a * 64 + b] += da * (X[i * 64 + b] - media[b]); } }
  for (let a = 0; a < 64; a++) for (let b = a; b < 64; b++) C[b * 64 + a] = C[a * 64 + b];
  const vecs = [];
  for (let k = 0; k < 3; k++) {
    let v = new Float64Array(64).map((_, i) => Math.sin(i * 7.3 + k));
    for (let it = 0; it < 80; it++) {
      const w = new Float64Array(64);
      for (let a = 0; a < 64; a++) { let s = 0; for (let b = 0; b < 64; b++) s += C[a * 64 + b] * v[b]; w[a] = s; }
      for (const u of vecs) { let d = 0; for (let b = 0; b < 64; b++) d += w[b] * u[b]; for (let b = 0; b < 64; b++) w[b] -= d * u[b]; }
      const nn = Math.hypot(...w); v = w.map((x) => x / nn);
    }
    vecs.push(v);
  }
  return { media, vecs };
}
function proyectar(X, n, P) { const o = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { let s = 0; for (let b = 0; b < 64; b++) s += (X[i * 64 + b] - P.media[b]) * P.vecs[k][b]; o[i * 3 + k] = s; } return o; }
function cuantil(arr, q) { const s = Array.from(arr).filter((x) => !isNaN(x)).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; }
const MAGMA = [[0, 0, 4], [59, 15, 112], [140, 41, 129], [222, 73, 104], [254, 159, 109], [252, 253, 191]];
const rampa = (t, R) => { t = Math.max(0, Math.min(1, t)) * (R.length - 1); const i = Math.floor(t), f = t - i, a = R[i], b = R[Math.min(i + 1, R.length - 1)]; return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])]; };
const SIM = [[47, 110, 120], [200, 148, 26], [255, 246, 194]];

function lienzo(w, h, pintar) { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const ctx = cv.getContext("2d"), img = ctx.createImageData(w, h); for (let i = 0; i < w * h; i++) { const c = pintar(i); if (c) { img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = c[3] ?? 255; } } ctx.putImageData(img, 0, 0); return cv.toDataURL("image/png"); }
function rgbDe(Y, n, lim) { return (i) => isNaN(Y[i * 3]) ? null : [0, 1, 2].map((k) => 255 * Math.max(0, Math.min(1, (Y[i * 3 + k] - lim[k][0]) / (lim[k][1] - lim[k][0])))); }

// ---------- pintar en el mapa
function quitarCapa() { if (mapa.getLayer("capa")) mapa.removeLayer("capa"); if (mapa.getSource("capa")) mapa.removeSource("capa"); }
function ponerCapa(url) {
  const t = tesela, esq = [[t.u[0], t.u[3]], [t.u[2], t.u[3]], [t.u[2], t.u[1]], [t.u[0], t.u[1]]].map(([E, N]) => utmAGrados(t.epsg, E, N));
  quitarCapa();
  mapa.addSource("capa", { type: "image", url, coordinates: esq });
  mapa.addLayer({ id: "capa", type: "raster", source: "capa", paint: { "raster-opacity": Number($("opacidad").value) / 100 } }, "marco");
}
$("opacidad").addEventListener("input", () => { if (mapa.getLayer("capa")) mapa.setPaintProperty("capa", "raster-opacity", Number($("opacidad").value) / 100); });

const LEY = {
  cambio: (a, b) => "<b>1 − coseno entre " + a + " y " + b + "</b>, píxel por píxel.<div class=\"rampa\" style=\"background:linear-gradient(90deg,#000004,#3b0f70,#8c2981,#de4968,#fe9f6d,#fcfdbf)\"></div><div class=\"ext\"><span>igual</span><span>lo que más cambió en este cuadro</span></div>",
  a: (a) => "<b>" + a + " en color</b>: tres componentes principales, los mismos colores que «después». Lo que conserva el color no cambió.",
  b: (a, b) => "<b>" + b + " en color</b>, con los colores de " + a + ".",
  sim: (a, b) => "<b>Parecido al punto que tocaste</b>, en " + b + ".<div class=\"rampa\" style=\"background:linear-gradient(90deg,#2f6e78,#c8941a,#fff6c2)\"></div><div class=\"ext\"><span>algo parecido</span><span>casi igual</span></div>",
};
let capaActual = "cambio";
function mostrar(c) {
  capaActual = c;
  $("capas").querySelectorAll("button").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.c === c)));
  $("leyenda").innerHTML = LEY[c](estado.a, estado.b);
  ponerCapa(estado.imgs[c]);
}
$("capas").querySelectorAll("button").forEach((x) => x.addEventListener("click", () => mostrar(x.dataset.c)));

// ---------- ver el cambio
$("ver").addEventListener("click", async () => {
  const t = tesela, a = Number($("anio-a").value), b = Number($("anio-b").value);
  if (a === b) { aviso("Elige dos años distintos"); return; }
  $("ver").disabled = true; detenerPeli();
  const avance = { [a]: 0, [b]: 0 };
  const pintarAvance = () => { const p = (avance[a] + avance[b]) / 2; $("progreso").innerHTML = "Leyendo AlphaEarth " + a + " y " + b + "… " + Math.round(p * 100) + " %<div class=\"barra\"><span style=\"width:" + Math.round(p * 100) + "%\"></span></div>"; };
  pintarAvance();
  try {
    const [A, B] = await Promise.all([leerAnio(t, a, lado, (p) => { avance[a] = p; pintarAvance(); }), leerAnio(t, b, lado, (p) => { avance[b] = p; pintarAvance(); })]);
    $("progreso").textContent = "Calculando…";
    await new Promise((r) => setTimeout(r, 30));
    const n = A.w * A.h, An = normalizar(A.v, n), Bn = normalizar(B.v, n), d = cambio(An, Bn, n);
    const p99 = cuantil(d, 0.99) || 1;
    const P = pca3([An, Bn], n), YA = proyectar(An, n, P), YB = proyectar(Bn, n, P);
    const lim = [0, 1, 2].map((k) => { const v = new Float32Array(n * 2); for (let i = 0; i < n; i++) { v[i] = YA[i * 3 + k]; v[n + i] = YB[i * 3 + k]; } return [cuantil(v, 0.02), cuantil(v, 0.98)]; });
    estado = { a, b, w: A.w, h: A.h, n, An, Bn, P, lim, imgs: {
      // lo que casi no cambió queda transparente: se ve la imagen debajo y resalta solo el cambio
      cambio: lienzo(A.w, A.h, (i) => { if (isNaN(d[i])) return null; const t = Math.min(1, d[i] / p99); return [...rampa(0.25 + 0.75 * t, MAGMA), Math.round(255 * Math.min(1, Math.max(0, (t - 0.15) / 0.45)))]; }),
      a: lienzo(A.w, A.h, rgbDe(YA, n, lim)), b: lienzo(A.w, A.h, rgbDe(YB, n, lim)) } };
    // cifras: qué parte del cuadro cambió más que la mediana del cuadro por tres
    const validos = Array.from(d).filter((x) => !isNaN(x)), med = cuantil(d, 0.5);
    const fuerte = validos.filter((x) => x > 3 * med).length / validos.length;
    const km2 = ((t.u[2] - t.u[0]) * (t.u[3] - t.u[1])) / 1e6;
    $("cifras").innerHTML = "<div><b>" + Math.round(fuerte * 100) + " %</b><span>del cuadro cambió más de tres veces lo típico de este cuadro</span></div><div><b>≈" + Math.round(fuerte * km2).toLocaleString("es-CO") + " km²</b><span>de " + Math.round(km2).toLocaleString("es-CO") + " km² del cuadro, a " + Math.round((t.u[2] - t.u[0]) / A.w) + " m por píxel</span></div>";
    $("tab-a").textContent = a; $("tab-b").textContent = b; $("tab-sim").hidden = true;
    $("resultado").hidden = false; $("progreso").textContent = "";
    mostrar("cambio");
  } catch (e) {
    $("progreso").textContent = "No se pudo leer AlphaEarth desde el navegador (" + e.message + "). Prueba de nuevo o con la vista rápida.";
  } finally { $("ver").disabled = false; }
});

// ---------- parecido a un punto
function parecido(ll) {
  const t = tesela, [E, N] = gradosAUtm(t.epsg, ll.lng, ll.lat);
  const x = Math.floor((E - t.u[0]) / (t.u[2] - t.u[0]) * estado.w), y = Math.floor((t.u[3] - N) / (t.u[3] - t.u[1]) * estado.h);
  const i0 = y * estado.w + x, B = estado.Bn;
  if (isNaN(B[i0 * 64])) { aviso("Ese punto no tiene dato"); return; }
  const s = new Float32Array(estado.n);
  for (let i = 0; i < estado.n; i++) { let c = 0; for (let b = 0; b < 64; b++) c += B[i * 64 + b] * B[i0 * 64 + b]; s[i] = c; }
  const q = cuantil(s, 0.9);
  estado.imgs.sim = lienzo(estado.w, estado.h, (i) => isNaN(s[i]) || s[i] < q ? null : [...rampa((s[i] - q) / (1 - q + 1e-9), SIM), 230]);
  mapa.getSource("punto").setData({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [ll.lng, ll.lat] } });
  $("tab-sim").hidden = false; mostrar("sim");
}

// ---------- todos los años
let peli = null, peliEstado = null;
function detenerPeli() { if (peli) { clearInterval(peli); peli = null; $("peli-play").textContent = "Reproducir"; } }
$("peli").addEventListener("click", async () => {
  const t = tesela, anios = ANIOS.filter((y) => t.a[y]);
  $("peli").disabled = true; let hechos = 0;
  $("progreso").textContent = "Leyendo " + anios.length + " años a 320 m (≈" + anios.length * 3 + " MB)…";
  try {
    const datos = [];
    for (const y of anios) { datos.push(await leerAnio(t, y, 256, () => {})); hechos++; $("progreso").textContent = "Leídos " + hechos + " de " + anios.length + " años…"; }
    const n = datos[0].w * datos[0].h, N = datos.map((D) => normalizar(D.v, n));
    const P = pca3([N[0], N[N.length - 1]], n), Ys = N.map((X) => proyectar(X, n, P));
    const lim = [0, 1, 2].map((k) => { const v = new Float32Array(n * 2); for (let i = 0; i < n; i++) { v[i] = Ys[0][i * 3 + k]; v[n + i] = Ys[Ys.length - 1][i * 3 + k]; } return [cuantil(v, 0.02), cuantil(v, 0.98)]; });
    peliEstado = { anios, imgs: Ys.map((Y) => lienzo(datos[0].w, datos[0].h, rgbDe(Y, n, lim))) };
    $("peli-anio").min = anios[0]; $("peli-anio").max = anios[anios.length - 1]; $("peli-anio").value = anios[0];
    $("peli-ctl").hidden = false; $("progreso").textContent = ""; cuadro(anios[0]);
  } catch (e) { $("progreso").textContent = "No se pudieron leer todos los años (" + e.message + ")."; }
  finally { $("peli").disabled = false; }
});
function cuadro(y) {
  const i = peliEstado.anios.indexOf(Number(y)); if (i < 0) return;
  $("peli-txt").textContent = y; $("peli-anio").value = y;
  $("leyenda").innerHTML = "<b>" + y + " en color</b>: los mismos colores todos los años. Lo que cambia de color, cambió.";
  $("capas").querySelectorAll("button").forEach((x) => x.setAttribute("aria-selected", "false"));
  ponerCapa(peliEstado.imgs[i]);
}
$("peli-anio").addEventListener("input", () => { detenerPeli(); cuadro($("peli-anio").value); });
$("peli-play").addEventListener("click", () => {
  if (peli) { detenerPeli(); return; }
  $("peli-play").textContent = "Pausa";
  peli = setInterval(() => { const a = peliEstado.anios, i = (a.indexOf(Number($("peli-anio").value)) + 1) % a.length; cuadro(a[i]); if (i === a.length - 1) detenerPeli(); }, 900);
});
