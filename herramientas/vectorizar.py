"""De rejillas a polígonos con bordes suaves, para las capas físicas que vienen
como celdas (el hielo de ICE-6G_C, el de los biomas, las costas de cada época).

Una máscara de celdas dibujada tal cual sale en escalera. Aquí se difumina un
poco (más o menos una celda), se amplía varias veces con interpolación
lineal y se corta por la mitad: el contorno pasa entre las celdas y redondea
las esquinas, como lo haría una línea dibujada a mano sobre los mismos datos.
Después se simplifica y se quitan las piezas y los huecos minúsculos.

Necesita numpy, shapely y OpenCV (pip install opencv-python-headless).
"""

import math

import cv2
import numpy as np
import shapely
from shapely.geometry import Polygon


RADIO = 6371.0


def km2(geometria):
    """Superficie en km² de una forma en grados (en la proyección cilíndrica de áreas iguales, que la conserva)."""
    if geometria.is_empty:
        return 0.0
    igual = shapely.transform(geometria, lambda xy: np.column_stack([np.radians(xy[:, 0]) * RADIO, np.sin(np.radians(xy[:, 1])) * RADIO]))
    return float(igual.area)


def contornos(mascara, oeste, norte, paso, sigma=0.8, escala=4, tolerancia=None, minimo_km2=300.0, vuelta=True):
    """
    Polígonos (MultiPolygon en grados) de una máscara de celdas (True = dentro)
    de una rejilla regular: filas de norte a sur desde `norte` y columnas de
    oeste a este desde `oeste` (los bordes de la primera celda), de `paso`
    grados. `sigma`: difuminado previo, en celdas. `escala`: cuántas veces se
    amplía antes de cortar. `tolerancia`: simplificación, en grados (por
    defecto, un cuarto de celda). Con `vuelta`, la rejilla da la vuelta al
    mundo en longitud y el difuminado empalma el este con el oeste.
    """
    m = np.ascontiguousarray(mascara, dtype=np.float32)
    alto, ancho = m.shape
    if not m.any():
        return shapely.MultiPolygon()
    margen = int(math.ceil(3 * sigma)) + 2 if vuelta else 0
    if margen:
        m = np.concatenate([m[:, -margen:], m, m[:, :margen]], axis=1)
    if sigma > 0:
        m = cv2.GaussianBlur(m, (0, 0), sigma, borderType=cv2.BORDER_REPLICATE)
    grande = cv2.resize(m, (m.shape[1] * escala, alto * escala), interpolation=cv2.INTER_LINEAR)
    if margen:
        grande = grande[:, margen * escala:(margen + ancho) * escala]
    binaria = (grande >= 0.5).astype(np.uint8)
    # Un borde de un píxel vacío para que todos los contornos se cierren dentro de la imagen.
    binaria = np.pad(binaria, 1)
    cont, jerarquia = cv2.findContours(binaria, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if jerarquia is None:
        return shapely.MultiPolygon()
    jerarquia = jerarquia[0]
    fino = paso / escala

    def a_grados(c):
        xy = c.reshape(-1, 2).astype(np.float64) - 1  # quitar el borde añadido
        lon = oeste + (xy[:, 0] + 0.5) * fino
        lat = norte - (xy[:, 1] + 0.5) * fino
        # Los bordes de la imagen son los del mundo: que lleguen justo a ±180 y ±90.
        lon = np.where(xy[:, 0] <= 0, oeste, np.where(xy[:, 0] >= binaria.shape[1] - 3, oeste + ancho * paso, lon))
        lat = np.where(xy[:, 1] <= 0, norte, np.where(xy[:, 1] >= binaria.shape[0] - 3, norte - alto * paso, lat))
        return np.column_stack([lon, lat])

    piezas = []
    for i, c in enumerate(cont):
        if jerarquia[i][3] != -1 or len(c) < 3:  # solo los contornos exteriores; sus huecos van con ellos
            continue
        huecos = []
        hijo = jerarquia[i][2]
        while hijo != -1:
            if len(cont[hijo]) >= 3:
                huecos.append(a_grados(cont[hijo]))
            hijo = jerarquia[hijo][0]
        poligono = shapely.make_valid(Polygon(a_grados(c), huecos))
        if not poligono.is_empty:
            piezas.append(poligono)
    if not piezas:
        return shapely.MultiPolygon()
    forma = shapely.union_all(piezas)
    forma = forma.simplify(tolerancia if tolerancia is not None else paso / 4, preserve_topology=True)
    return limpiar(forma, minimo_km2)


def limpiar(forma, minimo_km2):
    """Solo los polígonos (sin líneas ni puntos sueltos), sin piezas ni huecos de menos de `minimo_km2`."""
    forma = shapely.make_valid(forma)
    poligonos = []
    for g in getattr(forma, 'geoms', [forma]):
        if g.geom_type == 'Polygon':
            poligonos.append(g)
        elif g.geom_type in ('MultiPolygon', 'GeometryCollection'):
            poligonos += [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']
    salida = []
    for p in poligonos:
        if km2(p) < minimo_km2:
            continue
        huecos = [h for h in p.interiors if km2(Polygon(h)) >= minimo_km2]
        salida.append(Polygon(p.exterior, huecos))
    return shapely.MultiPolygon(salida)
