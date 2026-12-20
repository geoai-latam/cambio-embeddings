"""Pruebas sin red de las piezas que no se ven: la desquantización, la rejilla y la tesela de Hansen."""
import numpy as np

from cambio.datos import Rejilla, _desquantizar_aef, _tile_hansen


def test_desquantizar_aef():
    v = _desquantizar_aef(np.array([-128, -127, 0, 64, 127], dtype=np.int8))
    assert np.isnan(v[0])
    assert v[2] == 0 and v[3] > 0 and v[1] < 0
    assert np.isclose(v[4], (127 / 127.5) ** 2)


def test_rejilla_cae_en_utm_18n_a_10_m():
    r = Rejilla.para((-74.43, 1.15, -74.31, 1.27))
    assert r.crs.to_epsg() == 32618
    assert r.transform.a == 10 and r.transform.e == -10
    assert 1300 < r.ancho < 1400 and 1300 < r.alto < 1400


def test_tesela_hansen():
    assert _tile_hansen(-74.37, 1.2) == "10N_080W"
    assert _tile_hansen(-60.0, -3.1) == "00N_060W"
    assert _tile_hansen(-70.6, -33.4) == "30S_080W"
