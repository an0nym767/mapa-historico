"""De rejillas a polígonos con bordes suaves, para las capas físicas que vienen
como celdas (el hielo de ICE-6G_C, el de los biomas, las costas de cada época).

Una máscara de celdas dibujada tal cual sale en escalera. Aquí se difumina un
poco (más o menos una celda), se amplía varias veces con interpolación
lineal y se corta por la mitad: el contorno pasa entre las celdas y redondea
las esquinas, como lo haría una línea dibujada a mano sobre los mismos datos.
Después se simplifica y se quitan las piezas y los huecos minúsculos.

El hielo pide más: sus celdas de verdad son de 1° (más de 100 km), y con ese
arreglo le quedaban los escalones a la vista. Para él, contorno_suave().

Los lagos de otras épocas (importar_aguas.py) usan las demás funciones.

Necesita numpy, shapely y OpenCV (pip install opencv-python-headless); y, menos
contornos(), contourpy (pip install contourpy).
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


def contorno_suave(mascara, lat, lon, sigma_km, minimo_km2):
    """
    Polígonos (MultiPolygon en grados) de bordes suaves de una máscara de celdas
    grandes. `lat` y `lon` son los centros de las celdas de una rejilla regular de
    norte a sur, hasta los dos polos, y de oeste a este, con la vuelta al mundo.

    Cada mancha se difumina con una campana de `sigma_km` igual de ancha en todas
    las direcciones (en longitud, más celdas cuanto más cerca del polo), y su borde
    es la línea donde vale la mitad, sin ajustarla a ninguna celda: ni escalones
    ni esquinas. Se queda a menos de una celda grande del de la máscara. Una
    mancha pequeña o estrecha desaparecería con esa campana: lleva una menor, según
    su anchura, y su borde es la línea que le conserva la superficie. Las de menos
    de `minimo_km2` no salen.
    """
    paso_lat, paso_lon = abs(lat[1] - lat[0]), lon[1] - lon[0]
    alto, ancho = 111.2 * paso_lat, 111.2 * paso_lon * np.cos(np.radians(lat))  # los lados de una celda, en km
    n, etiquetas = cv2.connectedComponents(np.ascontiguousarray(mascara, np.uint8), connectivity=8)
    otra = np.arange(n)  # las que siguen al otro lado de los 180° son la misma
    for a, b in zip(etiquetas[:, 0], etiquetas[:, -1]):
        if a and b and otra[a] != otra[b]:
            otra[otra == otra[b]] = otra[a]
    etiquetas = otra[etiquetas]
    area = np.bincount(etiquetas.ravel(), np.repeat(alto * ancho, len(lon)), n)
    # El contorno de cada una, para su anchura: los lados de sus celdas que dan a otra cosa.
    vuelta = np.concatenate([etiquetas, etiquetas[:, :1]], axis=1)
    largo = np.zeros(n)
    for uno, otro, lado in ((vuelta[:, :-1], vuelta[:, 1:], np.full(len(lat), alto)), (etiquetas[:-1], etiquetas[1:], ancho[1:])):
        filas, columnas = np.nonzero(uno != otro)
        for x in (uno, otro):
            np.add.at(largo, x[filas, columnas], lado[filas])
    formas = []
    grandes = []
    for i in np.unique(etiquetas)[1:]:
        if area[i] < minimo_km2:
            continue
        sigma = 0.6 * 2 * area[i] / largo[i]
        if sigma >= sigma_km:
            grandes.append(i)
        else:
            sigma = max(sigma, 20)
            filas = np.nonzero((etiquetas == i).any(axis=1))[0]
            margen = math.ceil(4 * sigma / alto)
            trozo = slice(max(0, filas[0] - margen), filas[-1] + 1 + margen)
            campo = difuminar(etiquetas[trozo] == i, lat[trozo], paso_lon, sigma)
            orden = np.argsort(-campo, axis=None)
            acumulada = np.cumsum(np.repeat((alto * ancho)[trozo], len(lon))[orden])
            formas.append((campo, lat[trozo], campo.ravel()[orden[min(len(orden) - 1, np.searchsorted(acumulada, area[i]))]]))
    if grandes:
        formas.insert(0, (difuminar(np.isin(etiquetas, grandes), lat, paso_lon, sigma_km), lat, 0.5))
    salida = []
    for campo, suyas, nivel in formas:
        # Unas columnas de más a cada lado y una fila más allá de cada polo, para que todo cierre fuera del mundo.
        m = 6
        x = np.concatenate([lon[-m:] - 360, lon, lon[:m] + 360])
        y = np.concatenate([[suyas[0] + paso_lat], suyas, [suyas[-1] - paso_lat]])
        z = np.concatenate([campo[:, -m:], campo, campo[:, :m]], axis=1)
        z = np.concatenate([z[:1], z, z[-1:]]).round(7)  # lo que no cambia de un mapa a otro, igual en los dos
        salida.append(curva_de_nivel(z, x, y, nivel))
    if not salida:
        return shapely.MultiPolygon()
    return limpiar(shapely.set_precision(shapely.clip_by_rect(shapely.union_all(salida), -180, -90, 180, 90), 1e-5), min(minimo_km2, 400))


def curva_de_nivel(campo, x, y, nivel):
    """Los polígonos donde un campo (una rejilla, con los centros de sus columnas en `x` y los de sus filas en `y`) vale `nivel` o más. Su borde va por donde vale justo eso, interpolado: no a saltos de celda."""
    import contourpy
    puntos, cortes = contourpy.contour_generator(x, y, campo, fill_type='OuterOffset').filled(float(nivel), np.inf)
    return shapely.union_all([shapely.make_valid(Polygon(p[c[0]:c[1]], [p[a:b] for a, b in zip(c[1:], c[2:])])) for p, c in zip(puntos, cortes)]) if puntos else shapely.MultiPolygon()


def encoger(forma, parte):
    """
    Una forma (en grados) encogida desde su borde hasta quedarse con esa parte de
    su superficie: un lago poco hondo que se seca por sus orillas. Lo estrecho
    desaparece antes, y puede partirse en varias.
    """
    oeste, sur, este, norte = forma.bounds
    k = math.cos(math.radians((sur + norte) / 2))
    celda = max((este - oeste) * k, norte - sur) / 400  # en grados de latitud
    x = np.arange(oeste - 4 * celda / k, este + 5 * celda / k, celda / k)
    y = np.arange(norte + 4 * celda, sur - 5 * celda, -celda)
    dentro = shapely.contains_xy(forma, *np.meshgrid(x, y)).astype(np.uint8)
    hondo = cv2.GaussianBlur(cv2.distanceTransform(dentro, cv2.DIST_L2, 5), (0, 0), 4)
    nivel = np.sort(hondo, axis=None)[::-1][round(parte * int(dentro.sum()))]
    encogida = curva_de_nivel(hondo, x, y, nivel).simplify(celda / 2)
    trozos = [p for p in getattr(encogida, 'geoms', [encogida])]
    return shapely.MultiPolygon([p for p in trozos if p.area > 0.03 * encogida.area])


def redondear_esquinas(forma, vueltas=3):
    """Una forma dibujada a mano con pocos puntos, sin esquinas (Chaikin)."""
    def anillo(a):
        xy = np.asarray(a.coords)[:-1, :2]
        for _ in range(vueltas):
            otro = np.roll(xy, -1, axis=0)
            xy = np.stack([0.75 * xy + 0.25 * otro, 0.25 * xy + 0.75 * otro], axis=1).reshape(-1, 2)
        return xy
    return shapely.MultiPolygon([Polygon(anillo(p.exterior), [anillo(h) for h in p.interiors]) for p in getattr(forma, 'geoms', [forma])]).simplify(0.001)


def difuminar(mascara, lat, paso_lon, sigma_km):
    """Una máscara con una campana de sigma_km a lo largo y a lo ancho."""
    paso_lat = abs(lat[1] - lat[0])
    r = math.ceil(4 * sigma_km / 111.2 / paso_lat)
    campana = np.exp(-0.5 * (np.arange(-r, r + 1) * paso_lat * 111.2 / sigma_km) ** 2)
    m = np.pad(mascara.astype(np.float64), ((r, r), (0, 0)), mode='edge')
    m = cv2.sepFilter2D(m, -1, np.ones(1), campana / campana.sum(), borderType=cv2.BORDER_REPLICATE)[r:-r]
    # En longitud da la vuelta al mundo, y cada fila lleva la suya: con la transformada de Fourier.
    ancho = sigma_km / 111.2 / np.maximum(np.cos(np.radians(lat)), 0.02)
    f = np.fft.rfftfreq(m.shape[1], paso_lon)
    return np.fft.irfft(np.fft.rfft(m, axis=1) * np.exp(-2 * (math.pi * f[None] * ancho[:, None]) ** 2), m.shape[1], axis=1)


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
