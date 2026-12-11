#!/usr/bin/env python3
"""Extrae de ICE-6G_C (VM5a) lo que necesita el mapa histórico: el hielo y las costas de cada época.

ICE-6G_C (Peltier, Argus y Drummond, 2015) reconstruye los casquetes de hielo de los últimos 26 000
años y la topografía de cada época: con el nivel del mar de entonces y con la corteza hundida bajo
el peso del hielo (o levantada al quitárselo). Hay dos versiones:

  - la de PMIP4: 48 archivos I6_C.VM5a_10min.<edad>.nc (rejilla de 10′), uno cada 500 años hasta
    hace 21 000 y uno cada 1000 años hasta hace 26 000, con Topo (altura con el fondo del mar),
    Orog (altura de la superficie; 0 en el mar), sftlf (tierra, %) y sftgif (hielo, %);
  - la de la página de Peltier: los mismos tiempos en rejilla de 1°, con stgit (espesor del hielo),
    Topo, Topo_Diff, orog, sftlf y stgif.

Este script entiende las dos (y elige la de rejilla más fina si están las dos).

Uso:
    pip install numpy netCDF4          (si netCDF4 da problemas, sirve h5py; para NetCDF clásico, scipy)
    python extraer_hielo.py ICE-6G_C.zip        (el zip tal cual, una carpeta o los .nc sueltos)

Deja junto a la entrada `hielo-ice6g.zip` con, para cada edad (en miles de años antes del presente):
    edades/<edad>/hielo.u8         hielo de cada celda, % (0 a 100; 255 = sin dato)
    edades/<edad>/tierra.u8        tierra de cada celda, % (sin el hielo que flota)
    edades/<edad>/altura_hielo.d16 altura de la superficie del hielo (m) donde lo hay; 0 en el resto
    edades/<edad>/dtopo.d16        cuánto más alta (o baja) estaba cada lugar respecto al mar de su
                                   época que hoy (m), en una rejilla de 30′; donde hay hielo (entonces
                                   u hoy) no cuenta y se rellena con el valor más cercano
    edades/<edad>/dtopo_valido.u8  1 donde dtopo sale de celdas sin hielo, 0 donde se ha rellenado
    edades/0/topo.d16              la topografía de hoy de ICE-6G (m), para comparar con ETOPO
    meta.json                      rejillas, edades, variables, atributos, huellas de los archivos y
                                   resúmenes por edad (superficie de hielo, nivel del mar aproximado…)
    vista-*.png                    tres vistas rápidas (máximo glacial, deshielo y hoy) para
                                   comprobar a simple vista que la extracción salió bien

Todas las matrices van fila a fila de norte a sur y, dentro de cada fila, de oeste a este empezando
en el meridiano 180° oeste. Las .u8 son bytes; las .d16 son enteros de 16 bits con signo
(little-endian) guardados como diferencias con el valor anterior de la fila (el primero de cada fila,
tal cual), que se comprimen mucho mejor: se reconstruyen con una suma acumulada por filas.

Si el zip pasa de 25 MB, se parte además en trozos (hielo-ice6g.zip.parte-00, -01…) para subirlos.
"""
import argparse
import datetime
import gzip
import hashlib
import json
import os
import re
import shutil
import struct
import sys
import tempfile
import zipfile
import zlib

try:
    import numpy as np
except ImportError:
    sys.exit('Falta numpy. Instálalo con:  pip install numpy netCDF4')

VERSION = '1'
SIN_DATO = 255
SIN_DTOPO = -32768
TROZO = 25 * 1024 * 1024
PASO_DTOPO = 0.5  # grados de la rejilla de dtopo (30′): el hundimiento y el rebote de la corteza varían despacio
# Variables que hacen falta (por nombre o por standard_name) y para qué.
BUSCAR = {
    'hielo': (('sftgif', 'stgif'), ('land_ice_area_fraction',)),
    'tierra': (('sftlf',), ('land_area_fraction',)),
    'topo': (('topo',), ()),
    'orog': (('orog',), ('surface_altitude',)),
    'topo_diff': (('topo_diff',), ()),
    'espesor': (('stgit',), ('land_ice_thickness',)),
}
EJES = {
    'latitud': ('lat', 'latitude', 'y', 'nav_lat', 'latitudes'),
    'longitud': ('lon', 'longitude', 'x', 'nav_lon', 'long', 'longitudes'),
}
INTERNOS = {'DIMENSION_LIST', 'REFERENCE_LIST', 'CLASS', 'NAME', '_Netcdf4Dimid', '_Netcdf4Coordinates', '_nc3_strict'}


def limpio(valor):
    """Un atributo convertido a algo que JSON entienda (texto, número o lista corta)."""
    if isinstance(valor, bytes):
        return valor.decode('utf-8', errors='replace')
    if isinstance(valor, np.ndarray):
        if valor.size > 50:
            return f'<matriz {valor.dtype} {list(valor.shape)}>'
        return [limpio(v) for v in valor.tolist()]
    if isinstance(valor, (list, tuple)):
        return [limpio(v) for v in valor]
    if isinstance(valor, np.generic):
        return limpio(valor.item())
    if isinstance(valor, float) and not np.isfinite(valor):
        return str(valor)
    return valor if isinstance(valor, (str, int, float, bool)) or valor is None else str(valor)


def sin_relleno(datos, atributos):
    """Pasa a NaN los valores de relleno y aplica escala y desplazamiento (para lectores que no lo hacen solos)."""
    datos = np.asarray(datos, dtype='float64')
    for clave in ('_FillValue', 'missing_value'):
        if clave in atributos:
            for v in np.atleast_1d(atributos[clave]):
                datos[datos == float(v)] = np.nan
    if 'scale_factor' in atributos:
        datos = datos * float(np.atleast_1d(atributos['scale_factor'])[0])
    if 'add_offset' in atributos:
        datos = datos + float(np.atleast_1d(atributos['add_offset'])[0])
    return datos


class LectorNetCDF4:
    """Lector con la biblioteca netCDF4 (aplica sola los valores de relleno y la escala)."""
    nombre = 'netCDF4'

    def __init__(self, ruta):
        import netCDF4
        self.ds = netCDF4.Dataset(ruta)

    def variables(self):
        return {n: {'dims': list(v.dimensions), 'forma': list(v.shape), 'tipo': str(v.dtype)} for n, v in self.ds.variables.items()}

    def atributos(self, nombre=None):
        obj = self.ds if nombre is None else self.ds.variables[nombre]
        return {k: obj.getncattr(k) for k in obj.ncattrs()}

    def leer(self, nombre):
        return np.ma.filled(np.ma.asarray(self.ds.variables[nombre][...]).astype('float64'), np.nan)

    def cerrar(self):
        self.ds.close()


class LectorH5:
    """Lector con h5py: los NetCDF4 son archivos HDF5 por dentro."""
    nombre = 'h5py'

    def __init__(self, ruta):
        import h5py
        self.h5py = h5py
        self.f = h5py.File(ruta, 'r')

    def variables(self):
        res = {}

        def visitar(nombre, obj):
            if not isinstance(obj, self.h5py.Dataset):
                return
            dims = []
            try:
                for d in obj.dims:
                    dims.append(d.label or (d[0].name.rsplit('/', 1)[-1] if len(d) else ''))
            except Exception:
                dims = []
            res[nombre] = {'dims': dims, 'forma': list(obj.shape), 'tipo': str(obj.dtype)}
        self.f.visititems(visitar)
        return res

    def atributos(self, nombre=None):
        obj = self.f if nombre is None else self.f[nombre]
        return {k: v for k, v in obj.attrs.items() if k not in INTERNOS}

    def leer(self, nombre):
        ds = self.f[nombre]
        return sin_relleno(ds[...], dict(ds.attrs))

    def cerrar(self):
        self.f.close()


class LectorScipy:
    """Lector con scipy, solo para NetCDF clásico (versión 3)."""
    nombre = 'scipy'

    def __init__(self, ruta):
        from scipy.io import netcdf_file
        self.f = netcdf_file(ruta, 'r', mmap=False)

    def variables(self):
        return {n: {'dims': list(v.dimensions), 'forma': list(v.shape), 'tipo': str(v.data.dtype)} for n, v in self.f.variables.items()}

    def atributos(self, nombre=None):
        obj = self.f if nombre is None else self.f.variables[nombre]
        return dict(obj._attributes)

    def leer(self, nombre):
        v = self.f.variables[nombre]
        return sin_relleno(np.array(v.data), dict(v._attributes))

    def cerrar(self):
        self.f.close()


LECTORES = {'netCDF4': LectorNetCDF4, 'h5py': LectorH5, 'scipy': LectorScipy}


def abrir(ruta, preferido=None):
    """Abre el archivo con el primer lector que funcione (o con el que se pida)."""
    problemas = []
    for modulo, clase in LECTORES.items():
        if preferido and modulo != preferido:
            continue
        try:
            return clase(ruta)
        except ImportError:
            problemas.append(f'  {modulo}: no está instalado')
        except Exception as e:  # el archivo no es del formato que entiende este lector
            problemas.append(f'  {modulo}: {e}')
    sys.exit(f'No pude abrir {os.path.basename(ruta)} con ningún lector:\n' + '\n'.join(problemas)
             + '\nInstala netCDF4 (pip install netCDF4) o h5py (pip install h5py) y vuelve a probar.')


def edad_de(nombre):
    """Edad en miles de años del nombre del archivo: I6_C.VM5a_10min.20.5.nc → 20.5; 21000 (años) → 21."""
    m = re.search(r'(\d+(?:\.\d+)?)\.nc(?:\.gz)?$', os.path.basename(nombre), re.IGNORECASE)
    if not m:
        return None
    edad = float(m.group(1))
    return edad / 1000 if edad > 200 else edad


def texto_edad(edad):
    return f'{edad:g}'


def entradas(rutas):
    """Los .nc de la entrada: (nombre, función que los deja en un archivo temporal, bytes, crc o None)."""
    lista = []
    for ruta in rutas:
        if os.path.isdir(ruta):
            for raiz, _, archivos in os.walk(ruta):
                for a in sorted(archivos):
                    if re.search(r'\.nc(\.gz)?$', a, re.IGNORECASE):
                        completa = os.path.join(raiz, a)
                        lista.append((os.path.relpath(completa, ruta), ('archivo', completa), os.path.getsize(completa), None))
        elif zipfile.is_zipfile(ruta):
            with zipfile.ZipFile(ruta) as z:
                for info in z.infolist():
                    if not info.is_dir() and re.search(r'\.nc(\.gz)?$', info.filename, re.IGNORECASE):
                        lista.append((info.filename, ('zip', ruta, info.filename), info.file_size, f'{info.CRC:08x}'))
        elif os.path.isfile(ruta):
            lista.append((os.path.basename(ruta), ('archivo', ruta), os.path.getsize(ruta), None))
        else:
            sys.exit(f'No existe {ruta}')
    return lista


def a_temporal(origen, carpeta):
    """Deja el .nc en un archivo temporal (sacándolo del zip o descomprimiéndolo si hace falta)."""
    destino = os.path.join(carpeta, 'actual.nc')
    if origen[0] == 'zip':
        with zipfile.ZipFile(origen[1]) as z, z.open(origen[2]) as f, open(destino, 'wb') as g:
            shutil.copyfileobj(gzip.GzipFile(fileobj=f) if origen[2].lower().endswith('.gz') else f, g, 8 << 20)
        return destino
    if origen[1].lower().endswith('.gz'):
        with gzip.open(origen[1]) as f, open(destino, 'wb') as g:
            shutil.copyfileobj(f, g, 8 << 20)
        return destino
    return origen[1]


def buscar_variables(lector, variables):
    """Qué variable del archivo es cada cosa (por nombre, sin distinguir mayúsculas, o por standard_name)."""
    elegidas = {}
    for clave, (nombres, estandar) in BUSCAR.items():
        for n in variables:
            if n.rsplit('/', 1)[-1].lower() in nombres:
                elegidas[clave] = n
                break
        else:
            for n in variables:
                try:
                    sn = limpio(lector.atributos(n).get('standard_name', ''))
                except Exception:
                    sn = ''
                if sn in estandar:
                    elegidas[clave] = n
                    break
    return elegidas


def coordenadas(lector, variables, info):
    """Latitudes y longitudes de una variable 2D o 3D (con un eje de tiempo de tamaño 1) y en qué eje va cada una."""
    dims = [d.rsplit('/', 1)[-1].lower() for d in info['dims']] if info['dims'] else []
    forma = info['forma']
    ejes = {}
    for i, d in enumerate(dims):
        for eje, nombres in EJES.items():
            if d in nombres:
                ejes[eje] = i
    unidim = {n.rsplit('/', 1)[-1].lower(): n for n, v in variables.items() if len(v['forma']) == 1}
    if len(ejes) < 2:  # sin nombres de dimensión fiables: por tamaño
        for eje, nombres in EJES.items():
            if eje in ejes:
                continue
            tamanos = {variables[unidim[n]]['forma'][0] for n in nombres if n in unidim}
            for i, t in enumerate(forma):
                if t in tamanos and t > 1 and i not in ejes.values():
                    ejes[eje] = i
                    break
    if len(ejes) < 2:
        sys.exit(f'No reconozco los ejes (dimensiones {info["dims"]}, forma {forma}). Pásame la salida del script y lo ajusto.')
    valores = {}
    for eje, nombres in EJES.items():
        tam = forma[ejes[eje]]
        candidatos = ([info['dims'][ejes[eje]]] if info['dims'] else []) + [unidim[n] for n in nombres if n in unidim]
        for n in candidatos:
            if n in variables and variables[n]['forma'] == [tam]:
                valores[eje] = lector.leer(n)
                break
        else:
            sys.exit(f'No encuentro los valores de la {eje} (tamaño {tam}). Pásame la salida del script y lo ajusto.')
    return ejes, valores['latitud'], valores['longitud']


def capa(lector, nombre, info, ejes):
    """La variable como matriz latitud × longitud (quitando un eje de tiempo de tamaño 1)."""
    datos = lector.leer(nombre)
    sobran = [i for i in range(datos.ndim) if i not in ejes.values()]
    for i in sorted(sobran, reverse=True):
        if datos.shape[i] != 1:
            sys.exit(f'{nombre} tiene {datos.shape[i]} valores en un eje que no es ni latitud ni longitud: '
                     'pásame la salida del script y lo ajusto.')
        datos = datos.take(0, axis=i)
    quedan = sorted(ejes.values())
    if quedan.index(ejes['latitud']) > quedan.index(ejes['longitud']):
        datos = datos.T
    return datos


def porcentaje(datos):
    """Una fracción (0-1) o un porcentaje (0-100) como bytes de 0 a 100; lo que falta, SIN_DATO."""
    validos = np.isfinite(datos)
    escala = 100.0 if validos.any() and np.nanmax(datos) <= 1.5 else 1.0
    salida = np.full(datos.shape, SIN_DATO, np.uint8)
    salida[validos] = np.clip(np.rint(datos[validos] * escala), 0, 100).astype(np.uint8)
    return salida


def diferencias(m):
    """Enteros de 16 bits como diferencias con el anterior de la fila (el primero, tal cual)."""
    m32 = m.astype(np.int32)
    d = np.empty_like(m32)
    d[:, 0] = m32[:, 0]
    d[:, 1:] = np.diff(m32, axis=1)
    if np.abs(d).max(initial=0) > 32767:
        sys.exit('Una diferencia no cabe en 16 bits (¿valores raros en los datos?). Pásame la salida del script.')
    return d.astype('<i2')


def a_entero(datos, minimo=-32767, maximo=32767):
    return np.clip(np.rint(np.where(np.isfinite(datos), datos, 0)), minimo, maximo).astype(np.int32)


def media_por_bloques(valores, validos, f):
    """Media de cada bloque de f × f celdas, solo con las válidas; y cuántas lo eran."""
    ny, nx = valores.shape
    v = np.where(validos, valores, 0.0)[:ny - ny % f, :nx - nx % f].reshape(ny // f, f, nx // f, f)
    n = validos[:ny - ny % f, :nx - nx % f].reshape(ny // f, f, nx // f, f).sum(axis=(1, 3))
    s = v.sum(axis=(1, 3))
    with np.errstate(invalid='ignore', divide='ignore'):
        return np.where(n > 0, s / np.maximum(n, 1), np.nan), n


def rellenar_cercano(m):
    """Rellena los NaN con el valor válido más cercano (crece por vecinos; en longitud, da la vuelta al mundo)."""
    m = m.copy()
    faltan = ~np.isfinite(m)
    vueltas = 0
    while faltan.any() and vueltas < max(m.shape):
        suma = np.zeros_like(m)
        cuenta = np.zeros(m.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            vecino = np.roll(m, dx, axis=1)
            if dy:
                vecino = np.roll(vecino, dy, axis=0)
                if dy > 0:
                    vecino[0] = np.nan
                else:
                    vecino[-1] = np.nan
            ok = np.isfinite(vecino)
            suma[ok] += vecino[ok]
            cuenta[ok] += 1
        nuevos = faltan & (cuenta > 0)
        if not nuevos.any():
            break
        m[nuevos] = suma[nuevos] / cuenta[nuevos]
        faltan = ~np.isfinite(m)
        vueltas += 1
    m[~np.isfinite(m)] = 0
    return m


def png_rgb(rgb):
    """PNG en color (sin dependencias) de una matriz alto × ancho × 3 de bytes."""
    alto, ancho, _ = rgb.shape
    crudo = b''.join(b'\x00' + rgb[y].tobytes() for y in range(alto))

    def trozo(tipo, datos):
        return struct.pack('>I', len(datos)) + tipo + datos + struct.pack('>I', zlib.crc32(tipo + datos) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + trozo(b'IHDR', struct.pack('>IIBBBBB', ancho, alto, 8, 2, 0, 0, 0))
            + trozo(b'IDAT', zlib.compress(crudo, 9)) + trozo(b'IEND', b''))


def vista(hielo, tierra):
    """Vista rápida: mar azul, tierra parda, hielo blanco (el que flota, gris azulado)."""
    paso = max(1, hielo.shape[1] // 1080)
    h, t = hielo[::paso, ::paso], tierra[::paso, ::paso]
    rgb = np.empty(h.shape + (3,), np.uint8)
    rgb[:] = (120, 160, 205)
    con_tierra = (t != SIN_DATO) & (t >= 50)
    con_hielo = (h != SIN_DATO) & (h >= 50)
    rgb[con_tierra] = (196, 178, 140)
    rgb[con_hielo & ~con_tierra] = (205, 215, 225)
    rgb[con_hielo & con_tierra] = (250, 252, 255)
    rgb[(h == SIN_DATO) | (t == SIN_DATO)] = (255, 0, 255)
    return png_rgb(np.ascontiguousarray(rgb))


def area_celdas(latitudes, ny, nx):
    """km² de cada celda de una fila, según su latitud (las celdas son de paso constante)."""
    dlat = 180.0 / ny
    radio = 6371.0
    return (np.radians(dlat) * radio) * (np.radians(360.0 / nx) * radio) * np.cos(np.radians(latitudes))


def huella(ruta):
    h = hashlib.sha256()
    with open(ruta, 'rb') as f:
        for bloque in iter(lambda: f.read(8 << 20), b''):
            h.update(bloque)
    return h.hexdigest()


def partir(ruta):
    """Parte el zip en trozos de 25 MB (para subirlos); devuelve sus nombres."""
    trozos = []
    with open(ruta, 'rb') as f:
        for i, bloque in enumerate(iter(lambda: f.read(TROZO), b'')):
            nombre = f'{ruta}.parte-{i:02d}'
            with open(nombre, 'wb') as g:
                g.write(bloque)
            trozos.append(nombre)
    return trozos


def main():
    # Una consola que no sea UTF-8 (la de Windows, a veces) no debe parar el script por un carácter raro.
    for flujo in (sys.stdout, sys.stderr):
        try:
            flujo.reconfigure(errors='replace')
        except (AttributeError, ValueError):
            pass
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('entrada', nargs='+', help='el zip de ICE-6G_C, una carpeta o los .nc')
    p.add_argument('-o', '--salida', help='zip de salida (por defecto hielo-ice6g.zip junto a la entrada)')
    p.add_argument('--lector', choices=sorted(LECTORES), help='forzar un lector (para probar)')
    args = p.parse_args()

    rutas = [os.path.abspath(r) for r in args.entrada]
    base = rutas[0] if os.path.isdir(rutas[0]) else os.path.dirname(rutas[0])
    salida = os.path.abspath(args.salida or os.path.join(base, 'hielo-ice6g.zip'))
    lista = entradas(rutas)
    if not lista:
        sys.exit('No encuentro ningún archivo .nc en la entrada.')
    print(f'{len(lista)} archivos .nc en la entrada')

    with tempfile.TemporaryDirectory() as tmp:
        # 1. Un vistazo a cada archivo: su edad y la forma de su rejilla (puede haber dos versiones mezcladas).
        archivos, saltados = [], []
        for nombre, origen, tam, crc in lista:
            edad = edad_de(nombre)
            if edad is None:
                print(f'  {nombre}: no sé de qué edad es (por el nombre); lo salto')
                saltados.append({'nombre': nombre, 'bytes': tam, 'motivo': 'sin edad en el nombre'})
                continue
            ruta = a_temporal(origen, tmp)
            lector = abrir(ruta, args.lector)
            variables = lector.variables()
            elegidas = buscar_variables(lector, variables)
            if 'hielo' not in elegidas:
                print(f'  {nombre}: sin variable de hielo ({", ".join(sorted(variables))}); lo salto')
                saltados.append({'nombre': nombre, 'bytes': tam, 'motivo': 'sin variable de hielo', 'variables': variables})
                lector.cerrar()
                continue
            info = variables[elegidas['hielo']]
            ejes, lat, lon = coordenadas(lector, variables, info)
            archivos.append({'nombre': nombre, 'origen': origen, 'bytes': tam, 'crc32': crc, 'edad': edad,
                             'forma': (len(lat), len(lon)), 'lector': lector.nombre, 'variables': variables,
                             'elegidas': elegidas})
            lector.cerrar()
        if not archivos:
            sys.exit('Ningún archivo tiene una variable de hielo (sftgif o stgif).')
        formas = {}
        for a in archivos:
            formas.setdefault(a['forma'], []).append(a)
        forma = max(formas, key=lambda f: (len(formas[f]), f[0] * f[1]))
        if len(formas) > 1:
            print('Hay varias rejillas: ' + ', '.join(f'{f[0]}×{f[1]} ({len(v)} archivos)' for f, v in formas.items())
                  + f'; uso la de {forma[0]}×{forma[1]}')
        usados = {}
        for a in formas[forma]:
            usados.setdefault(a['edad'], a)  # si una edad está repetida, la primera
        edades = sorted(usados)
        ny, nx = forma
        print(f'Rejilla {ny}×{nx} ({180 / ny * 60:.0f}′), {len(edades)} edades: {", ".join(texto_edad(e) for e in edades)} (miles de años)')
        print('Variables: ' + ', '.join(f'{k} = {v}' for k, v in usados[edades[0]]['elegidas'].items()))

        f = max(1, int(round(PASO_DTOPO / (180.0 / ny))))
        referencia = edades[0]
        if referencia != 0:
            print(f'  ojo: no está la edad 0; dtopo se calcula respecto a la de {texto_edad(referencia)} mil años')

        por_edad, vistas, atributos_vars = [], {}, {}
        topo0 = hielo0 = None
        latitudes = orden_filas = orden_columnas = longitudes = None
        objetivos_vista = {min(edades, key=lambda e: abs(e - x)) for x in (21, 12, 0)}
        with zipfile.ZipFile(salida, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for i, edad in enumerate(edades):
                a = usados[edad]
                print(f'\r  edad {texto_edad(edad):>5} ({i + 1}/{len(edades)})', end='', flush=True)
                ruta = a_temporal(a['origen'], tmp)
                lector = abrir(ruta, args.lector)
                variables, elegidas = a['variables'], a['elegidas']
                info = variables[elegidas['hielo']]
                ejes, lat, lon = coordenadas(lector, variables, info)
                if orden_filas is None:
                    # De norte a sur y de oeste a este desde -180 (las longitudes pueden venir de 0 a 360).
                    orden_filas = np.argsort(-lat, kind='stable')
                    lon180 = ((lon + 180.0) % 360.0) - 180.0
                    orden_columnas = np.argsort(lon180, kind='stable')
                    latitudes, longitudes = lat[orden_filas], lon180[orden_columnas]
                    atributos_vars = {k: {kk: limpio(vv) for kk, vv in lector.atributos(v).items()} for k, v in elegidas.items()}
                    atributos_globales = {k: limpio(v) for k, v in lector.atributos().items()}

                def leer(clave):
                    if clave not in elegidas:
                        return None
                    m = capa(lector, elegidas[clave], variables[elegidas[clave]], ejes)
                    return m[np.ix_(orden_filas, orden_columnas)]

                hielo = porcentaje(leer('hielo'))
                tierra_cruda = leer('tierra')
                topo = leer('topo')
                orog = leer('orog')
                topo_diff = leer('topo_diff')
                lector.cerrar()
                if tierra_cruda is None:
                    # Sin máscara de tierra: tierra donde la altura (con el fondo del mar) es positiva.
                    tierra_cruda = np.where(np.isfinite(topo), (topo > 0) * 100.0, np.nan) if topo is not None else np.full(hielo.shape, np.nan)
                tierra = porcentaje(tierra_cruda)
                superficie = orog if orog is not None else topo
                hay_hielo = (hielo != SIN_DATO) & (hielo > 0)
                altura = np.where(hay_hielo, a_entero(superficie if superficie is not None else np.zeros(hielo.shape)), 0)

                carpeta = f'edades/{texto_edad(edad)}/'
                z.writestr(carpeta + 'hielo.u8', hielo.tobytes())
                z.writestr(carpeta + 'tierra.u8', tierra.tobytes())
                z.writestr(carpeta + 'altura_hielo.d16', diferencias(altura).tobytes())

                # dtopo: cuánto más alto (respecto al mar de su época) estaba cada lugar que en la edad de referencia.
                resumen = {'edad_ka': edad, 'archivo': a['nombre']}
                if edad == referencia:
                    topo0, hielo0 = topo, hay_hielo
                    if topo is not None:
                        z.writestr(carpeta + 'topo.d16', diferencias(a_entero(topo)).tobytes())
                if topo is not None and topo0 is not None:
                    dtopo = topo - topo0
                elif topo_diff is not None:
                    dtopo = topo_diff
                else:
                    dtopo = None
                if dtopo is not None:
                    validos = np.isfinite(dtopo) & ~hay_hielo & (~hielo0 if hielo0 is not None else True)
                    media, n = media_por_bloques(dtopo, validos, f)
                    # Nivel del mar aproximado: el cambio de los fondos marinos lejos del hielo (entre 40° S y 40° N).
                    mar = (tierra == 0) & validos
                    lejos = mar & (np.abs(latitudes)[:, None] < 40)
                    if lejos.any():
                        resumen['nivel_mar_aprox_m'] = round(-float(np.median(dtopo[lejos])), 1) + 0.0
                    z.writestr(carpeta + 'dtopo.d16', diferencias(a_entero(rellenar_cercano(media))).tobytes())
                    z.writestr(carpeta + 'dtopo_valido.u8', (n > 0).astype(np.uint8).tobytes())
                    resumen['dtopo_m'] = [round(float(np.nanmin(media)), 1), round(float(np.nanmax(media)), 1)] if np.isfinite(media).any() else None
                areas = area_celdas(latitudes, ny, nx)[:, None]
                resumen['hielo_km2'] = round(float((areas * (np.where(hielo == SIN_DATO, 0, hielo) / 100.0)).sum()))
                resumen['tierra_km2'] = round(float((areas * (np.where(tierra == SIN_DATO, 0, tierra) / 100.0)).sum()))
                resumen['sin_dato'] = int(np.count_nonzero((hielo == SIN_DATO) | (tierra == SIN_DATO)))
                por_edad.append(resumen)
                if edad in objetivos_vista:
                    vistas[f'vista-{texto_edad(edad)}ka.png'] = vista(hielo, tierra)
            print()

            print('Calculando las huellas de la entrada…')
            fuente = []
            for r in rutas:
                if os.path.isfile(r):
                    fuente.append({'archivo': os.path.basename(r), 'bytes': os.path.getsize(r), 'sha256': huella(r)})
                else:
                    fuente.append({'carpeta': os.path.basename(r)})
            meta = {
                'script': {'nombre': 'extraer_hielo.py', 'version': VERSION,
                           'fecha': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')},
                'fuente': fuente,
                'archivos': [{'nombre': a['nombre'], 'bytes': a['bytes'], 'crc32': a['crc32'], 'edad_ka': a['edad'],
                              'rejilla': list(a['forma']), 'lector': a['lector'], 'usado': usados.get(a['edad']) is a,
                              'variables': a['variables']} for a in archivos],
                'saltados': saltados,
                'edades_ka': edades,
                'referencia_dtopo_ka': referencia,
                'variables_usadas': usados[edades[0]]['elegidas'],
                'atributos_variables': atributos_vars,
                'atributos_globales': atributos_globales,
                'rejilla': {'filas': ny, 'columnas': nx, 'orden': 'filas de norte a sur; columnas de oeste a este desde -180',
                            'latitudes': [round(float(v), 6) for v in latitudes],
                            'longitudes': [round(float(v), 6) for v in longitudes]},
                'rejilla_dtopo': {'filas': ny // f, 'columnas': nx // f, 'factor': f,
                                  'nota': f'media de bloques de {f} × {f} celdas de la rejilla principal, sin las que tienen hielo'},
                'codificacion': {
                    '.u8': 'un byte por celda',
                    '.d16': 'enteros de 16 bits con signo (little-endian) como diferencias con el anterior de la fila; '
                            'se reconstruyen con una suma acumulada por filas',
                    'sin_dato_u8': SIN_DATO,
                },
                'capas': {
                    'hielo.u8': 'hielo de la celda (%), incluido el que flota',
                    'tierra.u8': 'tierra de la celda (%), sin el hielo que flota',
                    'altura_hielo.d16': 'altura de la superficie (m) donde hay hielo; 0 en el resto',
                    'dtopo.d16': 'altura respecto al mar de su época menos la de la referencia (m); positiva = más al aire',
                    'dtopo_valido.u8': '1 si el bloque tiene celdas sin hielo (entonces y en la referencia); 0 si se rellenó',
                    'topo.d16': 'solo en la referencia: la topografía con el fondo del mar (m)',
                },
                'por_edad': por_edad,
            }
            z.writestr('meta.json', json.dumps(meta, ensure_ascii=False, indent=1))
            for nombre, png in vistas.items():
                z.writestr(nombre, png)

    tam = os.path.getsize(salida)
    print(f'\nListo: {salida} ({tam / 1e6:.1f} MB)')
    print('Resumen (edad: hielo, nivel del mar aproximado):')
    for r in por_edad:
        if r['edad_ka'] in objetivos_vista or r['edad_ka'] in (26, 21, 12, 0):
            print(f"  {texto_edad(r['edad_ka']):>5} mil años: {r['hielo_km2'] / 1e6:5.1f} millones de km² de hielo"
                  + (f", mar a {r['nivel_mar_aprox_m']:+.0f} m" if 'nivel_mar_aprox_m' in r else ''))
    print('Dentro van tres vistas (vista-*.png) para comprobar que los mapas tienen sentido.')
    if tam > TROZO:
        trozos = partir(salida)
        print(f'Pesa más de 25 MB, así que lo he partido en {len(trozos)} trozos:')
        for t in trozos:
            print(f'  {os.path.basename(t)}')
        print('Súbeme los trozos (no hace falta el zip entero).')
    else:
        print('Súbeme ese zip.')


if __name__ == '__main__':
    main()
