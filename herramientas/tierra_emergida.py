"""La tierra que estaba al aire en la prehistoria y hoy es mar, para los importadores de fronteras.

Las costas de la prehistoria (base/costas/, de importar_costas.py) dejan al
aire plataformas que hoy son mar: el Doggerland, la Sonda, Sahul, Beringia,
el golfo Pérsico… Los mapas de historical-basemaps de esas épocas están
dibujados con las costas de hoy, así que sus entidades se quedaban en la costa
actual: en medio de la tierra de entonces, la frontera tenía un hueco donde
hoy está el mar (los neandertales de Gran Bretaña y los del continente).

Aquí se reparte esa tierra entre las entidades del mapa: cada lugar que
estaba al aire va a la forma del mapa más cercana de las que están unidas a
él por la tierra de entonces, y si esa forma es de una entidad, a ella (si no
es de ninguna, a nadie). El reparto se hace en una rejilla de Mercator (en
ella las distancias valen lo mismo en todas las direcciones, al menos en cada
latitud) y luego se vuelve a polígonos, suavizados. El mar de cada época, que
la app dibuja encima, tapa lo que entonces estaba bajo el agua.

Necesita base/costas/ (importar_costas.py), numpy, scipy, scikit-image,
shapely y OpenCV.
"""

import json
import math
from pathlib import Path

import cv2
import numpy as np
import shapely
from scipy import ndimage
from skimage.segmentation import watershed
from shapely.geometry import MultiPolygon, Polygon

import importar_costas
import vectorizar
from fronteras_comun import fisica

RAIZ = Path(__file__).resolve().parent.parent
COSTAS = RAIZ / 'base' / 'costas'
LADO = 4096                # píxeles de la rejilla de Mercator (de lado; unos 10 km en el ecuador, 5 a 60°)
LAT_MAX = 85.0511          # el borde de la proyección de Mercator (el de las teselas)
DESBORDE = 2               # píxeles que el reparto entra en el mar de entonces: lo tapa el mar, y así no queda hueco junto a la costa
MAX_KM = 1500              # más lejos de todas las formas del mapa, no se reparte
SUBPIXEL = 4               # bits de precisión al rasterizar (cv2.fillPoly)
MAX_ISLOTE_KM2 = 5000      # los huecos más pequeños que deja una isla de hoy en lo extendido se tapan
MAX_RENDIJA_KM2 = 1000     # los huecos más pequeños entre formas extendidas, en lo que hoy es mar, se tapan
VUELTA = 8                 # columnas del otro lado del mundo que se añaden a cada lado al vectorizar
MUNDO = shapely.box(-180, -90, 180, 90)


# ── La rejilla de Mercator ───────────────────────────────────────────────────

def a_pixeles(lon, lat):
    """Coordenadas (en píxeles, con decimales) de la rejilla de Mercator."""
    lat = np.clip(lat, -LAT_MAX, LAT_MAX)
    x = (np.asarray(lon) + 180) / 360 * LADO
    y = (1 - np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) / np.pi) / 2 * LADO
    return x, y


def a_grados(x, y):
    """Lo contrario de a_pixeles."""
    lon = np.asarray(x) / LADO * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * np.asarray(y) / LADO))))
    return lon, lat


def km_por_pixel():
    """Lo que mide un píxel en cada fila (km)."""
    _, lat = a_grados(np.zeros(LADO), np.arange(LADO) + 0.5)
    return 40075.0 / LADO * np.cos(np.radians(lat))


def rasterizar(forma, mascara=None, valor=1):
    """Pinta una forma (en grados) en la rejilla: los píxeles cuyo centro cae dentro (con agujeros)."""
    if mascara is None:
        mascara = np.zeros((LADO, LADO), np.uint8)
    escala = 1 << SUBPIXEL
    for p in getattr(forma, 'geoms', [forma]):
        if p.is_empty or p.geom_type != 'Polygon':
            continue
        anillos = []
        for a in [p.exterior] + list(p.interiors):
            xy = np.asarray(a.coords)
            x, y = a_pixeles(xy[:, 0], xy[:, 1])
            # El centro del píxel (i, j) está en (i + 0.5, j + 0.5): se desplaza medio píxel para que fillPoly, que
            # trabaja con los índices, pinte los píxeles cuyo centro cae dentro.
            anillos.append(np.round(np.column_stack([x - 0.5, y - 0.5]) * escala).astype(np.int32))
        cv2.fillPoly(mascara, anillos, valor, lineType=cv2.LINE_8, shift=SUBPIXEL)
    return mascara


def poligonos_de(mascara):
    """
    La forma (en grados) de los píxeles marcados, simplificada y suavizada para
    que no salga en escalones. El mundo da la vuelta: se vectoriza con unas
    columnas del otro lado a cada lado y se recorta en el antimeridiano, así lo
    que lo cruza (Beringia) queda cortado justo por él, sin rendija ni borde.
    """
    m = mascara.astype(np.uint8)
    m = np.concatenate([m[:, -VUELTA:], m, m[:, :VUELTA]], axis=1)
    cont, jer = cv2.findContours(np.pad(m, 1), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if jer is None:
        return MultiPolygon()
    jer = jer[0]

    def anillo(c):
        xy = c.reshape(-1, 2).astype(np.float64) - 1 + 0.5  # el contorno pasa por los centros de los píxeles del borde
        xy[:, 0] -= VUELTA
        if len(xy) >= 4:
            xy = np.asarray(shapely.LinearRing(xy).simplify(0.6).coords)[:-1]
            if len(xy) >= 3:
                xy = importar_costas.chaikin(xy, 2)
        lon, lat = a_grados(xy[:, 0], xy[:, 1])
        return np.column_stack([lon, lat])

    partes = []
    for i, c in enumerate(cont):
        if jer[i][3] != -1 or len(c) < 3:
            continue
        huecos, hijo = [], jer[i][2]
        while hijo != -1:
            if len(cont[hijo]) >= 3:
                huecos.append(anillo(cont[hijo]))
            hijo = jer[hijo][0]
        p = shapely.make_valid(Polygon(anillo(c), huecos))
        if not p.is_empty:
            partes.append(p)
    return importar_costas.solo_poligonos(shapely.union_all(partes).intersection(MUNDO)) if partes else MultiPolygon()


# ── Las costas de la prehistoria ─────────────────────────────────────────────

class Costas:
    """Las costas de base/costas: qué tierra estaba al aire (y hoy es mar) en cada época, como máscara de la rejilla."""

    def __init__(self):
        self.indice = json.loads((COSTAS / 'indice.json').read_text(encoding='utf-8'))
        self.pasos = self.indice['pasos']
        self.hasta = self.indice['hasta']
        self.anillos = importar_costas.anillos_de_hoy()
        self.mar_hoy = rasterizar(fisica('oceano')).astype(bool)
        self.tierra_hoy = ~self.mar_hoy
        self._emergida = {}

    def formas_en(self, desde, hasta):
        """Los números de costa que la app enseña en algún año entre desde y hasta (la de la época más cercana)."""
        formas = set()
        for k, paso in enumerate(self.pasos):
            inicio = -math.inf if k == 0 else (self.pasos[k - 1]['anio'] + paso['anio']) / 2
            fin = self.hasta if k + 1 == len(self.pasos) else min(self.hasta, (paso['anio'] + self.pasos[k + 1]['anio']) / 2)
            if inicio < hasta and desde < fin:
                formas.add(paso['forma'])
        return formas

    def emergida(self, forma):
        """Máscara de la tierra que estaba al aire con la costa número `forma` y hoy es mar."""
        if forma not in self._emergida:
            datos = json.loads((COSTAS / f'costa-{forma}.json').read_text(encoding='utf-8'))
            mar = rasterizar(importar_costas.armar(datos['mar'], self.anillos)).astype(bool)
            self._emergida[forma] = np.packbits(self.mar_hoy & ~mar)
        return np.unpackbits(self._emergida[forma])[:LADO * LADO].reshape(LADO, LADO).astype(bool)

    def emergida_entre(self, desde, hasta):
        """Máscara de la tierra que estuvo al aire (y hoy es mar) en algún momento entre desde y hasta."""
        total = np.zeros((LADO, LADO), bool)
        for forma in self.formas_en(desde, hasta):
            total |= self.emergida(forma)
        return total


def extender(formas, desde, hasta, costas):
    """
    Extiende las entidades con nombre de un mapa (formas: dicts con 'geo' y
    'n', y 'd'/'h' si tienen fechas propias) por la tierra que estaba al aire
    mientras se ve el mapa (de desde a hasta). Cambia 'geo' y guarda la forma
    de antes en 'geo_hoy'. Devuelve cuántas se han extendido.

    Dos formas pueden ocupar el mismo sitio en años distintos (los neandertales
    y, después, Homo sapiens): cada una se extiende por la tierra que estaba al
    aire en sus años, y solo se aparta de las que se ven a la vez que ella.
    """
    if desde >= costas.hasta:
        return 0
    intervalo = [(f.get('d', desde), f.get('h', hasta)) for f in formas]
    def a_la_vez(j, k):
        return intervalo[j][0] < intervalo[k][1] and intervalo[k][0] < intervalo[j][1]

    # Las semillas: las formas del mapa, con nombre o sin él (que se salen un poco al mar). Lo que estaba al aire va a
    # la más cercana de las que están unidas a ello por la tierra de entonces (ver abajo); si es una entidad, es suyo.
    # La tierra de hoy que no es de ninguna forma (una isla que el mapa no dibuja, como Qeshm o Wrangel) no es
    # semilla: se reparte con lo de alrededor si estaba unida a ello (si no, entre dos entidades quedaba un hueco con
    # la forma de la isla). Los lagos, no.
    con_nombre = [k for k, f in enumerate(formas) if f['n'] >= 0]
    marcas = np.zeros((LADO, LADO), np.int32)  # el número de cada forma (más 1) en sus píxeles
    for k, f in enumerate(formas):
        marcas[rasterizar(f['geo']).astype(bool)] = k + 1
    semillas = marcas > 0
    sin_forma = costas.tierra_hoy & ~semillas & ~rasterizar(fisica('lagos')).astype(bool)
    islas, _ = ndimage.label(sin_forma, structure=np.ones((3, 3), int))
    dist = ndimage.distance_transform_edt(~semillas).astype(np.float32)
    lejos = dist * km_por_pixel()[:, None] > MAX_KM
    hechas = 0
    cuadro = np.ones((3, 3), np.uint8)
    repartos = {}  # (desde, hasta) → dónde se reparte y de quién es cada píxel (las formas de un mapa suelen tener los mismos años)
    for k in con_nombre:
        f = formas[k]
        d, h = max(desde, intervalo[k][0]), min(hasta, intervalo[k][1])
        if d >= min(h, costas.hasta):
            continue
        if (d, h) not in repartos:
            repartos[d, h] = None
            emergida = costas.emergida_entre(d, h)
            if emergida.any():
                # Lo que estaba al aire, más un poco de mar de entonces (lo tapa el mar; así no queda hueco junto a la
                # costa), y las islas de hoy que no son de ninguna forma y tocan ese mar.
                cerca = cv2.dilate(emergida.astype(np.uint8), np.ones((2 * DESBORDE + 1,) * 2, np.uint8)).astype(bool)
                unidas = np.unique(islas[cerca & sin_forma])
                dominio = (cerca & costas.mar_hoy) | np.isin(islas, unidas[unidas > 0])
                # Cada píxel, a la forma más cercana a la que está unido por ahí: se inunda desde todas las formas a
                # la vez, en orden de distancia (un banco o una isla al otro lado del mar se queda sin repartir, y un
                # rincón junto a una entidad no va a la de enfrente, al otro lado del mar).
                cuencas = watershed(dist, markers=marcas, mask=dominio | semillas, connectivity=2)
                repartos[d, h] = (dominio, cuencas)
        if repartos[d, h] is None:
            continue
        dominio, cuencas = repartos[d, h]
        propia = rasterizar(f['geo']).astype(bool)
        suya = dominio & (cuencas == k + 1) & ~lejos
        if not suya.any():
            continue
        # Un píxel más, que se mete un poco en lo de la vecina, y su propia tierra (para que se pegue a la forma de hoy
        # sin rendija). Luego se quita lo que ya es de otra forma que se ve a la vez (las de historical-basemaps se
        # salen un poco al mar, y las ya extendidas): así la línea entre dos es la misma, sin rendija ni solape, y los
        # bordes que ya compartían no cambian.
        region = (cv2.dilate(suya.astype(np.uint8), cuadro).astype(bool) & dominio) | propia
        ajenas = shapely.union_all([g['geo'] for j, g in enumerate(formas) if j != k and a_la_vez(j, k)])
        nueva = importar_costas.solo_poligonos(poligonos_de(region).difference(ajenas))
        if nueva.is_empty:
            continue
        f['geo_hoy'] = f['geo']
        f['geo'] = tapar_islotes(importar_costas.solo_poligonos(shapely.union_all([f['geo'], nueva])), f['geo_hoy'], ajenas)
        hechas += 1
    if hechas:
        tapar_rendijas(formas, intervalo, a_la_vez, costas)
    return hechas


def tapar_rendijas(formas, intervalo, a_la_vez, costas):
    """
    Donde se juntan tres formas extendidas (o dos en un estrecho), cada una
    suavizada por su lado, puede quedar entre ellas un hueco pequeño sin
    entidad, con su borde (con colores, una mancha del color de la tierra, como
    al este de Ormuz). En cada tramo de años en que se ven las mismas formas,
    cada hueco de lo que hoy es mar menor que MAX_RENDIJA_KM2 se da a la forma
    que lo rodea con más borde, si en ninguno de sus años lo ocupa otra.
    Devuelve cuántos se han tapado.
    """
    cortes = sorted({x for iv in intervalo for x in iv})
    todas = shapely.STRtree([f['geo'] for f in formas])
    tapados = 0
    for t0, t1 in zip(cortes, cortes[1:]):
        vis = {k for k, (d, h) in enumerate(intervalo) if d <= t0 and t1 <= h}
        union = shapely.union_all([formas[k]['geo'] for k in vis])
        for p in getattr(union, 'geoms', [union]):
            for anillo in getattr(p, 'interiors', []):
                hueco = Polygon(anillo)
                if hueco.is_empty or vectorizar.km2(hueco) > MAX_RENDIJA_KM2:
                    continue
                x, y = a_pixeles(*hueco.representative_point().coords[0])
                if not costas.mar_hoy[min(int(y), LADO - 1), min(int(x), LADO - 1)]:
                    continue  # un lago, o tierra de hoy sin entidad: no es de la extensión
                orla = hueco.buffer(0.002)  # unos 200 m alrededor: cuánto borde comparte con cada forma
                contacto = sorted(((formas[k]['geo'].intersection(orla).area, k) for k in todas.query(orla) if k in vis), reverse=True)
                for area, k in contacto:
                    if area <= 0:
                        break
                    if any(j != k and a_la_vez(j, k) and formas[j]['geo'].intersection(hueco).area > 0.01 * hueco.area for j in todas.query(hueco)):
                        continue
                    formas[k]['geo'] = importar_costas.solo_poligonos(shapely.union_all([formas[k]['geo'], hueco]))
                    tapados += 1
                    break
    return tapados


def tapar_islotes(forma, antes, ajenas):
    """
    Los huecos que deja en lo extendido una isla de hoy (se quita la tierra de
    hoy, y la isla de historical-basemaps no casa con la de Natural Earth): si
    son pequeños y están fuera de la forma de antes, se tapan, y luego se
    quita lo que es de otra forma que se ve a la vez (una isla que es de otra
    entidad queda dentro, justo por su borde). Si no, alrededor de cada islote
    quedaba una rendija sin entidad, con su borde (Baréin y Qeshm en el golfo
    Pérsico seco).
    """
    antes_lleno = shapely.union_all([Polygon(p.exterior) for p in getattr(antes, 'geoms', [antes]) if p.geom_type == 'Polygon'])
    partes = []
    for p in getattr(forma, 'geoms', [forma]):
        huecos = []
        for anillo in p.interiors:
            hueco = Polygon(anillo)
            nuevo = not antes_lleno.contains(hueco.representative_point())
            if not (nuevo and vectorizar.km2(hueco) < MAX_ISLOTE_KM2):
                huecos.append(anillo)
        partes.append(Polygon(p.exterior, huecos))
    return importar_costas.solo_poligonos(shapely.union_all(partes).difference(ajenas))


def tierra_antigua(costas):
    """
    Una función (lon, lat) → bool: si el punto está en tierra que estuvo al
    aire en alguna costa de la prehistoria (o junto a ella, en la orilla de
    hoy) y a más de DESBORDE + 1 píxeles del mar de entonces (para clasificar
    como frontera, y no como costa, las líneas que cruzan esas plataformas,
    también donde salen de la costa de hoy).
    """
    total = costas.emergida_entre(-math.inf, costas.hasta)
    cuadro = np.ones((3, 3), np.uint8)
    junto = cv2.dilate(total.astype(np.uint8), cuadro).astype(bool) & costas.tierra_hoy  # la orilla de hoy junto a esa tierra
    mar_entonces = costas.mar_hoy & ~total
    cerca_del_mar = cv2.dilate(mar_entonces.astype(np.uint8), np.ones((2 * DESBORDE + 3,) * 2, np.uint8)).astype(bool)
    # Los lagos de hoy (y su orilla) no: siguen siendo lagos, y su orilla, costa (un islote de una laguna del delta
    # del Nilo salía con borde de frontera).
    lagos = cv2.dilate(rasterizar(fisica('lagos')), cuadro).astype(bool)
    adentro = (total | junto) & ~cerca_del_mar & ~lagos

    def es(lon, lat):
        x, y = a_pixeles(np.asarray(lon), np.asarray(lat))
        xi = np.clip(x.astype(np.int64), 0, LADO - 1)
        yi = np.clip(y.astype(np.int64), 0, LADO - 1)
        return adentro[yi, xi]
    return es
