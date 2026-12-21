# cambio-embeddings

**Cambio de bosque con embeddings satelitales: AlphaEarth y TESSERA lado a lado, en un municipio colombiano.**

[Abrir el visor](https://geoai-latam.github.io/cambio-embeddings/) · [![Abrir en Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/geoai-latam/cambio-embeddings/blob/main/cambio_caguan.ipynb) · Apache-2.0 (código) · CC BY 4.0 (capas)

![Cuánto cambió cada píxel entre 2020 y 2024: AlphaEarth a la izquierda, TESSERA a la derecha](docs/distancias.png)

Dos modelos abiertos resumen un año de imágenes satelitales en un vector por cada 10 metros: **AlphaEarth
Foundations** (Google DeepMind, 64 dimensiones, CC BY 4.0) y **TESSERA** (Universidad de Cambridge, 128
dimensiones, CC0). Si el vector de un lugar cambia mucho de un año a otro, algo pasó ahí. ¿Alcanza con eso
para ver la deforestación?

El piloto es un pedazo de 13 × 13 km de San Vicente del Caguán (Caquetá), el foco de pérdida de bosque
2021-2024 más grande que dio Hansen en la ventana revisada del piedemonte amazónico: **5.428 ha** en cuatro años,
un tercio del área. La referencia es la pérdida de bosque de Hansen et al. v1.12, medida en bloques de 1 km
que la sonda no vio.

| | AlphaEarth (64) | TESSERA (128) |
|---|---:|---:|
| Solo la distancia 2020→2024, sin entrenar (AUC) | **0,959** | 0,934 |
| Con una sonda lineal y 60.000 etiquetas (AUC) | **0,988** | 0,984 |
| F1 de la sonda (mismo número de marcas que de cambios reales) | 0,933 | 0,929 |
| Distancia: lo talado en 2021 / en 2024 (AUC) | 0,992 / 0,911 | 0,970 / 0,907 |

Lo que dicen las cifras:

- **Sin entrenar nada, AlphaEarth deja el cambio más a la vista** que TESSERA, con la mitad de dimensiones.
  Con una sonda lineal los dos quedan casi iguales: la información está en los dos.
- **Lo del último año se ve menos.** El embedding anual resume todo el año, y una tala de noviembre apenas lo mueve.
- **Es un foco de deforestación**: con un tercio del área cambiando, cualquier método se luce. En un paisaje
  donde cambia el 1 %, la precisión cae, y conviene mirar la curva de precisión y exhaustividad antes que el AUC.
- **Hansen también es un modelo.** Donde no coincide con AlphaEarth, hay que mirar la imagen antes de decidir
  quién se equivoca.

## El visor

[geoai-latam.github.io/cambio-embeddings](https://geoai-latam.github.io/cambio-embeddings/) pone dos capas
lado a lado con una cortina: los embeddings de cada año en color (tres componentes principales comunes a los
dos años), la distancia de cada modelo, la probabilidad de la sonda, la imagen satelital de hoy y la pérdida de
Hansen encima. Con un clic en cualquier punto, el mapa se pinta según cuánto se parece cada lugar al elegido
en 2024: la similitud se calcula en el navegador con los embeddings de AlphaEarth a 40 m.

![Clic en un potrero: el mapa marca todo lo que AlphaEarth ve parecido](docs/similitud.png)

## El explorador: cualquier lugar de América Latina

[geoai-latam.github.io/cambio-embeddings/explorar.html](https://geoai-latam.github.io/cambio-embeddings/explorar.html)
lee AlphaEarth directo de Source Cooperative **en el navegador** (geotiff.js con un decodificador zstd), sin
servidor ni cuenta. Eliges un lugar (búsqueda, ejemplos o un toque en el mapa), dos años de 2017 a 2025 y un
nivel: 320 m (≈3 MB por año) o 160 m (≈12 MB). La página calcula:

- **cuánto cambió** cada píxel (1 − coseno entre los dos años), con lo que no cambió transparente;
- **los dos años en color** con las mismas tres componentes principales;
- **el parecido** a un punto que tocas, para encontrar más de lo mismo;
- **todos los años**, de 2017 a 2025, con los mismos colores y una barra para recorrerlos.

Trabaja sobre la tesela de AlphaEarth que contiene el punto (≈82 × 82 km). A 320 o 160 m se pierde lo pequeño,
y la escala de color es relativa a cada cuadro: para medir de verdad está el estudio de 10 m de abajo. El
índice de teselas de América Latina (`web/aef/`, un JSON por zona UTM) lo genera
`python scripts/indice_aef_latam.py` a partir del índice oficial.

## Correrlo

El [notebook](cambio_caguan.ipynb) corre en Colab sin cuenta ni llave: lee AlphaEarth por ventanas desde
Source Cooperative, TESSERA con `geotessera` y Hansen desde el bucket público de la Universidad de Maryland.
La primera vez baja ~1 GB y tarda unos 10 minutos.

```bash
pip install -e .
python scripts/analizar.py     # cifras en resultados/metricas.json y capas del visor en web/datos/
```

Para otro lugar, cambia `AREA` (oeste, sur, este, norte en grados) y los años. La rejilla se arma sola en la
zona UTM que le toca. AlphaEarth cubre 2017-2025 y TESSERA 2017-2025, con huecos por zona: el script avisa si
falta un año.

## De dónde sale cada cosa

- AlphaEarth Foundations Satellite Embedding V1, copia en [Source Cooperative](https://source.coop/tge-labs/aef)
  (CC BY 4.0). Se desquantiza con `(x/127,5)² · signo(x)`.
- TESSERA v1.1 vía [geotessera](https://github.com/ucam-eo/geotessera) (CC0).
- [Global Forest Change 2000-2024 v1.12](https://storage.googleapis.com/earthenginepartners-hansen/GFC-2024-v1.12/download.html), Hansen et al. 2013 (CC BY 4.0).
- El municipio se confirmó con el Marco Geoestadístico Nacional 2025 del DANE (DIVIPOLA 18753).

Detalle de licencias en [LICENSE-DATA.md](LICENSE-DATA.md).

---

Un proyecto de [GeoAI LATAM](https://geoailatam.terrnova.com).
