"""Índice liviano de AlphaEarth para el explorador del navegador.

El índice oficial (aef_index.parquet, ~78 MB) es demasiado grande para una página. Este script lo baja una vez,
se queda con las teselas de América Latina y escribe un JSON por zona UTM en web/aef/ (marco UTM, marco en
grados y el nombre del archivo de cada año). La página carga solo la zona que necesita.

    python scripts/indice_aef_latam.py
"""
from __future__ import annotations

import collections
import io
import json
import urllib.request
from pathlib import Path

import pyarrow.parquet as pq

INDICE = "https://data.source.coop/tge-labs/aef/v1/annual/aef_index.parquet"
BASE = "https://data.source.coop/tge-labs/aef/v1/annual/"
LATAM = (-118.0, -56.0, -34.0, 33.0)  # oeste, sur, este, norte
SALIDA = Path(__file__).resolve().parents[1] / "web" / "aef"
COLUMNAS = ["path", "year", "crs", "utm_west", "utm_south", "utm_east", "utm_north",
            "wgs84_west", "wgs84_south", "wgs84_east", "wgs84_north"]


def main() -> None:
    datos = urllib.request.urlopen(INDICE, timeout=1800).read()
    filas = pq.read_table(io.BytesIO(datos), columns=COLUMNAS).to_pylist()
    w, s, e, n = LATAM
    teselas: dict[tuple, dict] = {}
    for r in filas:
        if not (r["wgs84_east"] > w and r["wgs84_west"] < e and r["wgs84_north"] > s and r["wgs84_south"] < n):
            continue
        clave = (r["crs"], int(r["utm_west"]), int(r["utm_south"]))
        t = teselas.setdefault(clave, {
            "u": [int(r["utm_west"]), int(r["utm_south"]), int(r["utm_east"]), int(r["utm_north"])],
            "b": [round(r[k], 4) for k in ("wgs84_west", "wgs84_south", "wgs84_east", "wgs84_north")],
            "a": {}})
        t["a"][str(r["year"])] = r["path"].split("/")[-1].removesuffix(".tiff")
    por_zona = collections.defaultdict(list)
    for (crs, *_), t in teselas.items():
        por_zona[int(crs.split(":")[1])].append(t)
    SALIDA.mkdir(parents=True, exist_ok=True)
    zonas = {}
    for epsg, ts in por_zona.items():
        (SALIDA / f"{epsg}.json").write_text(json.dumps(ts, separators=(",", ":")))
        zonas[epsg] = [min(t["b"][0] for t in ts), min(t["b"][1] for t in ts),
                       max(t["b"][2] for t in ts), max(t["b"][3] for t in ts), len(ts)]
    (SALIDA / "zonas.json").write_text(json.dumps({"base": BASE, "zonas": zonas}, separators=(",", ":")))
    print(f"{len(teselas)} teselas en {len(por_zona)} zonas UTM")


if __name__ == "__main__":
    main()
