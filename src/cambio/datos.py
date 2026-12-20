"""
Las tres capas en una misma rejilla: AlphaEarth (64 dim), TESSERA (128 dim) y la pérdida de bosque de Hansen.
Todo se lee abierto, sin cuenta: AlphaEarth desde Source Cooperative (COG, lectura por ventanas), TESSERA con
geotessera y Hansen desde el bucket público de la Universidad de Maryland.
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache

import numpy as np
import pyarrow.parquet as pq
import rasterio
from pyproj import CRS, Transformer
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import reproject

AEF_INDICE = "https://data.source.coop/tge-labs/aef/v1/annual/aef_index.parquet"
AEF_BASE = "https://data.source.coop/tge-labs/aef/"
HANSEN = "https://storage.googleapis.com/earthenginepartners-hansen/GFC-2024-v1.12/Hansen_GFC-2024-v1.12_{capa}_{tile}.tif"
ENTORNO = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES",
               CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.tiff,.vrt", VSI_CACHE="TRUE")


@dataclass
class Rejilla:
    """Rejilla común: UTM de la zona del área, 10 m."""
    crs: CRS
    transform: object
    ancho: int
    alto: int
    bbox: tuple[float, float, float, float]

    @classmethod
    def para(cls, bbox, resolucion=10.0) -> "Rejilla":
        lon = (bbox[0] + bbox[2]) / 2
        lat = (bbox[1] + bbox[3]) / 2
        zona = int((lon + 180) // 6) + 1
        crs = CRS.from_epsg((32600 if lat >= 0 else 32700) + zona)
        t = Transformer.from_crs(4326, crs, always_xy=True)
        xs, ys = t.transform([bbox[0], bbox[2], bbox[0], bbox[2]], [bbox[1], bbox[1], bbox[3], bbox[3]])
        x0, y1 = np.floor(min(xs) / resolucion) * resolucion, np.ceil(max(ys) / resolucion) * resolucion
        ancho = int(np.ceil((max(xs) - x0) / resolucion))
        alto = int(np.ceil((y1 - min(ys)) / resolucion))
        return cls(crs, from_origin(x0, y1, resolucion, resolucion), ancho, alto, tuple(bbox))


@lru_cache(maxsize=1)
def _indice_aef():
    import urllib.request, io
    datos = urllib.request.urlopen(AEF_INDICE, timeout=120).read()
    return pq.read_table(io.BytesIO(datos), columns=["path", "year", "wgs84_west", "wgs84_south", "wgs84_east", "wgs84_north"]).to_pylist()


def _desquantizar_aef(a: np.ndarray) -> np.ndarray:
    """AlphaEarth viene en int8: valor = (x/127,5)² con el signo de x; -128 es «sin dato»."""
    f = a.astype(np.float32)
    v = np.sign(f) * (f / 127.5) ** 2
    v[a == -128] = np.nan
    return v


def leer_aef(rejilla: Rejilla, anio: int) -> np.ndarray:
    """(alto, ancho, 64) float32 en la rejilla. Lee solo las ventanas que tocan el área."""
    w, s, e, n = rejilla.bbox
    archivos = [r["path"] for r in _indice_aef() if r["year"] == anio and r["wgs84_west"] < e and r["wgs84_east"] > w
                and r["wgs84_south"] < n and r["wgs84_north"] > s]
    if not archivos:
        raise ValueError(f"AlphaEarth no tiene {anio} en {rejilla.bbox}")
    salida = np.full((64, rejilla.alto, rejilla.ancho), -128, dtype=np.int8)
    with rasterio.Env(**ENTORNO):
        for ruta in archivos:
            url = "/vsicurl/" + AEF_BASE + ruta.split("tge-labs/aef/")[-1].lstrip("/")
            with rasterio.open(url) as src, WarpedVRT(src, crs=rejilla.crs, transform=rejilla.transform, width=rejilla.ancho,
                                                      height=rejilla.alto, resampling=Resampling.nearest, nodata=-128) as vrt:
                a = vrt.read()
            salida = np.where(a != -128, a, salida)
    return np.moveaxis(_desquantizar_aef(salida), 0, -1)


def leer_tessera(rejilla: Rejilla, anio: int, cache: str | None = None) -> np.ndarray:
    """(alto, ancho, 128) float32 en la rejilla, a partir de las teselas de 0,1° que tocan el área."""
    from geotessera import GeoTessera
    gt = GeoTessera(cache_dir=cache, embeddings_dir=cache)
    w, s, e, n = rejilla.bbox
    centros = sorted({(round(np.floor(x * 10) / 10 + 0.05, 2), round(np.floor(y * 10) / 10 + 0.05, 2))
                      for x in np.arange(w, e + 1e-9, 0.05) for y in np.arange(s, n + 1e-9, 0.05)})
    salida = np.full((128, rejilla.alto, rejilla.ancho), np.nan, dtype=np.float32)
    for _, _, _, emb, crs, transform in gt.fetch_embeddings([(anio, lon, lat) for lon, lat in centros]):
        destino = np.full_like(salida, np.nan)
        reproject(np.moveaxis(emb.astype(np.float32), -1, 0), destino, src_transform=transform, src_crs=crs,
                  dst_transform=rejilla.transform, dst_crs=rejilla.crs, resampling=Resampling.nearest, src_nodata=np.nan, dst_nodata=np.nan)
        salida = np.where(np.isnan(destino), salida, destino)
    return np.moveaxis(salida, 0, -1)


def _tile_hansen(lon: float, lat: float) -> str:
    n = int(np.ceil(lat / 10) * 10)
    o = int(np.floor(lon / 10) * 10)
    return f"{abs(n):02d}{'N' if n >= 0 else 'S'}_{abs(o):03d}{'W' if o < 0 else 'E'}"


def leer_hansen(rejilla: Rejilla, capa: str = "lossyear") -> np.ndarray:
    """lossyear: 0 = sin pérdida, 1..24 = año 2001..2024. treecover2000: % de dosel en 2000."""
    w, s, e, n = rejilla.bbox
    tile = _tile_hansen((w + e) / 2, (s + n) / 2)
    salida = np.zeros((rejilla.alto, rejilla.ancho), dtype=np.uint8)
    with rasterio.Env(**ENTORNO):
        with rasterio.open("/vsicurl/" + HANSEN.format(capa=capa, tile=tile)) as src, WarpedVRT(
                src, crs=rejilla.crs, transform=rejilla.transform, width=rejilla.ancho, height=rejilla.alto,
                resampling=Resampling.nearest) as vrt:
            salida[:] = vrt.read(1)
    return salida
