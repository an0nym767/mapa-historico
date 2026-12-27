"""Los pueblos de la Antigüedad (herramientas/pueblos.csv), con un territorio aproximado, para coserlos con las fronteras.

Uso:
    python3 herramientas/importar_pueblos.py

De un pueblo antiguo se sabe más o menos dónde vivía, no hasta dónde llegaba.
Cada fila de pueblos.csv dice por dónde (un punto o un eje: `eje`, en «longitud
latitud; …»), hasta cuántos km a los lados (`km`) y entre qué años. Con eso se
le da un territorio: lo que le queda más cerca que a sus vecinos de la misma
época, contando la distancia en proporción a los km de cada uno, con el borde
algo irregular y solo en su misma orilla (no salta un brazo de mar). La app no
dibuja ese borde: el pueblo va con una trama que se apaga hacia él.

`desde` y `hasta` son años de la historia (negativos, a. C.), `hasta` sin
incluir. Donde hay un estado manda el estado, así que `hasta` puede ser algo
posterior a la conquista. `pleiades` es el número del pueblo en Pleiades
(https://pleiades.stoa.org, CC BY 3.0), de donde sale su situación, que es la
del Barrington Atlas; los que no lo tienen están situados a mano.

Escribe tmp/pueblos.pkl, que usan importar_fronteras.py (lo que ocupan no lo
rellena historical-basemaps) y coser_fronteras.py. Tarda unos segundos.
"""

import csv
import json
import math
import pickle
import sys
from pathlib import Path

import cv2
import numpy as np
import shapely
from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fronteras_comun import CLASES, fisica  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
TMP = RAIZ / 'tmp'
PX = 40            # píxeles por grado de longitud (como la rejilla de coser_fronteras.py)
ALCANCE = 1.3, 8   # hasta dónde llega un pueblo sin vecinos: sus km por esto, más esto
RIZO = 0.16        # cuánto se riza el borde, en partes de esa distancia
MENOR = 0.08       # un trozo suelto más pequeño que esta parte del pueblo sobra
FINO = 0.03        # grados: cuánto se simplifica el contorno (la app no lo dibuja)


def astronomico(anio):
    """Año de la historia → astronómico (el 1 a. C. es el 0)."""
    return anio if anio > 0 else anio + 1


def leer_pueblos():
    pueblos = []
    with open(Path(__file__).with_name('pueblos.csv'), encoding='utf-8') as f:
        for fila in csv.DictReader(f):
            assert fila['clase'] in CLASES, fila
            desde, hasta = int(fila['desde']), int(fila['hasta'])
            assert desde < hasta, fila
            pueblos.append({'id': fila['id'], 'nombre': (fila['en'], fila['es'], fila['de']), 'clase': fila['clase'], 'desde': astronomico(desde), 'hasta': astronomico(hasta),
                            'pleiades': bool(fila['pleiades']), 'km': float(fila['km']), 'eje': [tuple(map(float, p.split())) for p in fila['eje'].split(';')]})
    assert len({p['id'] for p in pueblos}) == len(pueblos), 'pueblos.csv: dos filas con la misma id'
    return pueblos


def y_mercator(lat):
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * 180 / math.pi


def a_grados(c, oeste, y_norte):
    """Píxeles (con el centro en .5) → [lon, lat]."""
    y = y_norte - c[:, 1] / PX
    return np.column_stack([oeste + c[:, 0] / PX, np.degrees(2 * np.arctan(np.exp(np.radians(y))) - math.pi / 2)])


class Lienzo:
    """La rejilla de Mercator en la que caben todos los pueblos."""

    def __init__(self, pueblos):
        margen = max(p['km'] for p in pueblos) * ALCANCE[0] / 60
        xs, ys = ([c[i] for p in pueblos for c in p['eje']] for i in (0, 1))
        self.oeste, self.y_norte = min(xs) - margen, y_mercator(max(ys) + margen / 2)
        self.ancho = int((max(xs) + margen - self.oeste) * PX)
        self.alto = int((self.y_norte - y_mercator(min(ys) - margen / 2)) * PX)
        lat = a_grados(np.column_stack([np.zeros(self.alto), np.arange(self.alto) + 0.5]), self.oeste, self.y_norte)[:, 1]
        self.km = (111.32 * np.cos(np.radians(lat)) / PX).astype(np.float32)  # lo que mide un píxel en cada fila
        # El borde de los territorios, algo irregular: un ruido suave, siempre el mismo.
        nudos = np.random.default_rng(3).normal(0, RIZO, (self.alto // PX + 2, self.ancho // PX + 2)).astype(np.float32)
        self.ruido = cv2.resize(nudos, (self.ancho, self.alto), interpolation=cv2.INTER_CUBIC)

    def distancia(self, pueblo):
        """(ventana, distancia al eje en cada píxel de ella, en partes del alcance del pueblo)."""
        eje = np.array([[(x - self.oeste) * PX, (self.y_norte - y_mercator(y)) * PX] for x, y in pueblo['eje']])
        alcance = pueblo['km'] * ALCANCE[0] + ALCANCE[1]
        radio = 1.6 * alcance / self.km[int(eje[:, 1].mean())]
        x0, y0 = np.maximum(np.floor(eje.min(axis=0) - radio), 0).astype(int)
        x1, y1 = np.minimum(np.ceil(eje.max(axis=0) + radio), [self.ancho, self.alto]).astype(int)
        lienzo = np.ones((y1 - y0, x1 - x0), np.uint8)
        puntos = np.round(eje - (x0, y0)).astype(np.int32)
        cv2.polylines(lienzo, [np.vstack([puntos, puntos[-1:]])], False, 0, 1)  # (el último, dos veces: así también se pinta un punto solo)
        d = cv2.distanceTransform(lienzo, cv2.DIST_L2, 5) * self.km[y0:y1, None] / alcance
        ventana = np.s_[y0:y1, x0:x1]
        return ventana, d + self.ruido[ventana]


def contornos(mascara, x0, y0, lienzo):
    """Una máscara → su forma en grados."""
    lista, jerarquia = cv2.findContours(mascara.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    formas = []
    for i, c in enumerate(lista):
        if jerarquia[0][i][3] >= 0 or len(c) < 4:  # un agujero (los tapa el mismo pueblo) o una punta suelta
            continue
        formas.append(shapely.make_valid(Polygon(a_grados(c[:, 0, :] + 0.5 + (x0, y0), lienzo.oeste, lienzo.y_norte)).simplify(FINO)))
    return unary_union(formas) if formas else Polygon()


def en_su_orilla(forma, eje, tierra):
    """Lo que cae en la tierra en la que vive (o en una isla que es buena parte de lo suyo)."""
    x0, y0, x1, y1 = forma.bounds
    suelo = shapely.intersection(forma, shapely.intersection(tierra, box(x0, y0, x1, y1)))
    partes = [g for g in getattr(suelo, 'geoms', [suelo]) if g.geom_type == 'Polygon']
    total = sum(g.area for g in partes)
    suyas = [g for g in partes if any(g.distance(Point(p)) < 0.05 for p in eje) or g.area > 0.2 * total]
    return unary_union([g for g in suyas if g.area > MENOR * total])


def main():
    pueblos = leer_pueblos()
    lienzo, tierra = Lienzo(pueblos), fisica('tierra')
    distancias = [lienzo.distancia(p) for p in pueblos]
    fechas = sorted({t for p in pueblos for t in (p['desde'], p['hasta'])})
    formas, abiertas = [], {}
    for desde, hasta in zip(fechas, fechas[1:]):
        vivos = [i for i, p in enumerate(pueblos) if p['desde'] <= desde < p['hasta']]
        mejor = np.ones((lienzo.alto, lienzo.ancho), np.float32)
        quien = np.full(mejor.shape, -1, np.int16)
        for i in vivos:
            ventana, d = distancias[i]
            gana = d < mejor[ventana]
            mejor[ventana][gana] = d[gana]
            quien[ventana][gana] = i
        for i in vivos:
            ventana, _ = distancias[i]
            suya = quien[ventana] == i
            clave = suya.tobytes()
            if i in abiertas and abiertas[i]['hasta'] == desde and abiertas[i]['clave'] == clave:
                abiertas[i]['hasta'] = hasta  # con los mismos vecinos, el mismo territorio
                continue
            p = pueblos[i]
            forma = en_su_orilla(contornos(suya, ventana[1].start, ventana[0].start, lienzo), p['eje'], tierra)
            if forma.is_empty:
                sys.exit(f'{p["id"]}: sin territorio en {desde} (¿el eje cae en el mar o encima de otro?)')
            abiertas[i] = {'id': p['id'], 'nombre': p['nombre'], 'clase': p['clase'], 'pleiades': p['pleiades'], 'desde': desde, 'hasta': hasta, 'forma': forma, 'clave': clave}
            formas.append(abiertas[i])
    # Varias piezas de un pueblo (en distintos años): la primera lleva su id, y las demás, con el año en que empiezan.
    vistas = set()
    for f in sorted(formas, key=lambda f: f['desde']):
        del f['clave']
        if f['id'] in vistas:
            f['id'] += f'-{f["desde"]}' if f['desde'] > 0 else f'-{1 - f["desde"]}ac'
        vistas.add(f['id'])
    TMP.mkdir(exist_ok=True)
    (TMP / 'pueblos.pkl').write_bytes(pickle.dumps(formas))
    print(f'{len(pueblos)} pueblos, {len(formas)} formas entre {len(fechas)} fechas; {sum(len(shapely.get_coordinates(f["forma"])) for f in formas)} puntos')
    print(json.dumps({c: sum(p['clase'] == c for p in pueblos) for c in CLASES if any(p['clase'] == c for p in pueblos)}))


if __name__ == '__main__':
    main()
