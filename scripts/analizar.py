"""
El análisis completo del piloto: baja las capas, mide el cambio 2020→2024 con cada modelo contra Hansen y
escribe las cifras (resultados/metricas.json) y las capas de la página (web/datos/).

    python scripts/analizar.py            # ~10 min la primera vez (baja ~1 GB de ventanas); luego usa la caché
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from pyproj import Transformer
from sklearn.decomposition import PCA
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, f1_score, roc_auc_score

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "src"))
from cambio.datos import Rejilla, leer_aef, leer_hansen, leer_tessera  # noqa: E402

AREA = (-74.43, 1.15, -74.31, 1.27)  # San Vicente del Caguán (Caquetá), el foco de pérdida 2021-2024 de Hansen en la ventana revisada
ANTES, DESPUES = 2020, 2024
CACHE = RAIZ / "datos"
WEB = RAIZ / "web" / "datos"
BLOQUE = 100  # píxeles de 10 m: bloques de 1 km para separar entrenamiento y prueba


def cache(nombre, fn):
    p = CACHE / f"{nombre}.npy"
    if p.exists():
        return np.load(p)
    a = fn()
    CACHE.mkdir(exist_ok=True)
    np.save(p, a.astype(np.float16) if a.dtype.kind == "f" else a)
    return a


def normalizar(e):
    n = np.linalg.norm(e, axis=-1, keepdims=True)
    return e / np.where(n == 0, 1, n)


def distancia(a, b):
    """1 − coseno entre los dos años, por píxel."""
    return 1 - np.sum(normalizar(a.astype(np.float32)) * normalizar(b.astype(np.float32)), axis=-1)


def bloques_de_prueba(alto, ancho):
    """Tablero de ajedrez de bloques de 1 km: los vecinos de un píxel de prueba nunca están en el entrenamiento del mismo bloque."""
    i, j = np.indices((alto, ancho))
    return ((i // BLOQUE) + (j // BLOQUE)) % 2 == 1


def sonda(a, b, etiqueta, valido, prueba, n_max=60000, semilla=0):
    """Regresión logística sobre [antes, después, después − antes]: lo que aprende con pocas etiquetas."""
    X = np.concatenate([a, b, b - a], axis=-1).astype(np.float32)
    rng = np.random.default_rng(semilla)
    ent = np.flatnonzero((valido & ~prueba).ravel())
    ent = rng.choice(ent, size=min(n_max, ent.size), replace=False)
    Xf, yf = X.reshape(-1, X.shape[-1]), etiqueta.ravel()
    m = LogisticRegression(max_iter=2000)
    m.fit(Xf[ent], yf[ent])
    p = m.predict_proba(Xf)[:, 1].reshape(etiqueta.shape)
    return p


def metricas(puntaje, etiqueta, mascara):
    y, s = etiqueta[mascara], puntaje[mascara]
    umbral = np.quantile(s, 1 - y.mean())  # el mismo número de píxeles marcados que de cambios reales
    return {"auc": round(float(roc_auc_score(y, s)), 3), "ap": round(float(average_precision_score(y, s)), 3),
            "f1": round(float(f1_score(y, s >= umbral)), 3), "n": int(mascara.sum()), "positivos": round(float(y.mean()), 3)}


def a_png(valores, ruta, rampa, vmin, vmax, alfa=None):
    v = np.clip((np.nan_to_num(valores, nan=vmin) - vmin) / (vmax - vmin), 0, 1)
    rgb = (np.array(rampa(v))[..., :3] * 255).astype(np.uint8)
    a = np.full(v.shape, 255, np.uint8) if alfa is None else (alfa * 255).astype(np.uint8)
    Image.fromarray(np.dstack([rgb, a]), "RGBA").save(ruta, quality=82, method=6)


def pca_rgb(a, b, ruta_a, ruta_b):
    """Los dos años en los mismos tres componentes: lo que no cambió queda del mismo color."""
    m = np.isfinite(a[..., 0]) & np.isfinite(b[..., 0])
    muestra = np.concatenate([a[m][::17], b[m][::17]]).astype(np.float32)
    p = PCA(3, random_state=0).fit(muestra)
    za, zb = p.transform(a.reshape(-1, a.shape[-1]).astype(np.float32)), p.transform(b.reshape(-1, b.shape[-1]).astype(np.float32))
    lo, hi = np.percentile(np.concatenate([za, zb]), [2, 98], axis=0)
    for z, ruta in ((za, ruta_a), (zb, ruta_b)):
        rgb = (np.clip((z - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8).reshape(a.shape[0], a.shape[1], 3)
        Image.fromarray(rgb, "RGB").save(ruta, quality=82, method=6)


def main():
    import matplotlib
    from matplotlib import colormaps
    matplotlib.use("Agg")
    r = Rejilla.para(AREA)
    aef = {y: cache(f"aef_{y}", lambda y=y: leer_aef(r, y)) for y in (ANTES, DESPUES)}
    tes = {y: cache(f"tessera_{y}", lambda y=y: leer_tessera(r, y, str(CACHE / "tessera"))) for y in (ANTES, DESPUES)}
    perdida = cache("hansen_lossyear", lambda: leer_hansen(r, "lossyear"))
    dosel = cache("hansen_treecover2000", lambda: leer_hansen(r, "treecover2000"))

    cambio = (perdida >= 21) & (perdida <= 24)
    # fuera: la pérdida de 2020 (el embedding anual de 2020 la ve a medias) y lo que no tiene dato en algún modelo
    valido = (perdida != 20)
    for d in (aef, tes):
        for e in d.values():
            valido &= np.isfinite(e[..., 0].astype(np.float32))
    prueba = bloques_de_prueba(*perdida.shape)
    eval_mask = valido & prueba

    res = {"area": AREA, "antes": ANTES, "despues": DESPUES, "pixeles": int(valido.sum()), "resolucion_m": 10,
           "cambio_real_ha": round(float(cambio[valido].sum()) / 100, 1),
           "perdida_por_anio_ha": {str(2000 + k): round(float((perdida == k).sum()) / 100, 1) for k in range(21, 25)},
           "modelos": {}}
    capas = {}
    for nombre, d in (("alphaearth", aef), ("tessera", tes)):
        a, b = (d[ANTES].astype(np.float32), d[DESPUES].astype(np.float32))
        dist = distancia(a, b)
        prob = sonda(a, b, cambio, valido, prueba)
        res["modelos"][nombre] = {"dimensiones": a.shape[-1], "distancia": metricas(dist, cambio, eval_mask),
                                  "sonda": metricas(prob, cambio, eval_mask),
                                  # cada año de pérdida contra lo que no cambió: ¿ve igual lo de 2024 que lo de 2021?
                                  "distancia_por_anio": {str(2000 + k): metricas(dist, perdida == k, eval_mask & ((perdida == k) | ~cambio))["auc"]
                                                         for k in range(21, 25)}}
        capas[nombre] = (dist, prob)
        print(nombre, res["modelos"][nombre])

    (RAIZ / "resultados").mkdir(exist_ok=True)
    (RAIZ / "resultados" / "metricas.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")

    # ---- capas de la página
    WEB.mkdir(parents=True, exist_ok=True)
    magma, verde = colormaps["magma"], colormaps["YlOrRd"]
    for nombre, (dist, prob) in capas.items():
        a_png(dist, WEB / f"{nombre}_distancia.webp", magma, 0, float(np.nanpercentile(dist, 99)))
        a_png(prob, WEB / f"{nombre}_sonda.webp", verde, 0, 1, alfa=np.clip(prob * 1.4, 0, 1))
    alfa = np.where(cambio, 1.0, 0.0)
    a_png(perdida.astype(float), WEB / "hansen_2021_2024.webp", colormaps["Reds"], 18, 25, alfa=alfa)
    pca_rgb(aef[ANTES].astype(np.float32), aef[DESPUES].astype(np.float32), WEB / "alphaearth_pca_2020.webp", WEB / "alphaearth_pca_2024.webp")
    pca_rgb(tes[ANTES].astype(np.float32), tes[DESPUES].astype(np.float32), WEB / "tessera_pca_2020.webp", WEB / "tessera_pca_2024.webp")

    # esquinas en lon/lat para la capa de imagen de MapLibre
    t = Transformer.from_crs(r.crs, 4326, always_xy=True)
    x0, y1 = r.transform.c, r.transform.f
    x1, y0 = x0 + r.ancho * r.transform.a, y1 + r.alto * r.transform.e
    esquinas = [list(t.transform(x, y)) for x, y in ((x0, y1), (x1, y1), (x1, y0), (x0, y0))]

    # embeddings de AlphaEarth 2024 a 40 m, en int8 como los publica Google, para la búsqueda por similitud en el navegador
    f = 4
    sub = aef[DESPUES].astype(np.float32)[: r.alto // f * f, : r.ancho // f * f]
    sub = sub.reshape(r.alto // f, f, r.ancho // f, f, -1).mean(axis=(1, 3))
    q = np.where(np.isfinite(sub), np.sign(sub) * np.sqrt(np.abs(sub)) * 127.5, -128).round().clip(-128, 127).astype(np.int8)
    q.tofile(WEB / "alphaearth_2024_40m.i8")
    meta = {"esquinas": esquinas, "ancho": r.ancho, "alto": r.alto,
            "similitud": {"archivo": "alphaearth_2024_40m.i8", "ancho": sub.shape[1], "alto": sub.shape[0], "dim": 64, "paso_m": 40},
            "metricas": res}
    (WEB / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(res, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
