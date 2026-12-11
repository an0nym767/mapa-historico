#!/usr/bin/env python3
"""Extrae los biomas del conjunto de Beyer, Krapp y Manica (2020) para el mapa histórico.

El archivo original (LateQuaternary_Environment.nc, unos 1,34 GB) trae el clima mensual,
variables bioclimáticas, productividad y biomas de los últimos 120 000 años en una rejilla
de 0,5°. Para el mapa solo hace falta la variable de biomas, que cabe en unos pocos MB.

Uso:
    pip install numpy netCDF4          (si netCDF4 da problemas, sirve también h5py)
    python extraer_biomas.py LateQuaternary_Environment.nc

Deja junto al archivo de entrada `biomas-beyer2020.zip` con:
    biomas.u8    la variable `biome` como bytes en orden tiempo × latitud × longitud
                 (un byte por celda; 255 = mar o sin dato)
    meta.json    coordenadas, atributos de la variable y del archivo, valores encontrados
                 y la lista de todas las variables del archivo
    vista-*.png  tres vistas rápidas (máximo glacial, Holoceno medio y preindustrial)
                 para comprobar a simple vista que la extracción salió bien

Solo lee la variable de biomas; el resto del archivo no se toca ni se copia.
"""
import argparse
import datetime
import hashlib
import json
import os
import struct
import sys
import zipfile
import zlib

try:
    import numpy as np
except ImportError:
    sys.exit('Falta numpy. Instálalo con:  pip install numpy netCDF4')

VERSION = '1'
SIN_DATO = 255
# Nombres con los que suelen aparecer los ejes en archivos NetCDF.
EJES = {
    'tiempo': ('time', 'year', 'years', 'time_bp', 't'),
    'latitud': ('latitude', 'lat', 'y'),
    'longitud': ('longitude', 'lon', 'long', 'x'),
}
# Atributos internos de HDF5/NetCDF4 que no aportan nada en meta.json.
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
        return valor.item()
    if isinstance(valor, float) and not np.isfinite(valor):
        return str(valor)
    return valor if isinstance(valor, (str, int, float, bool)) or valor is None else str(valor)


def sin_relleno(datos, atributos):
    """Pasa a NaN los valores de relleno y aplica escala y desplazamiento si los hay (para lectores que no lo hacen solos)."""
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
    """Lector con la biblioteca netCDF4 (la más cómoda: aplica sola los valores de relleno y la escala)."""
    nombre = 'netCDF4'

    def __init__(self, ruta):
        import netCDF4
        self.ds = netCDF4.Dataset(ruta)

    def variables(self):
        return {n: {'dims': list(v.dimensions), 'forma': list(v.shape), 'tipo': str(v.dtype)}
                for n, v in self.ds.variables.items()}

    def atributos(self, nombre=None):
        obj = self.ds if nombre is None else self.ds.variables[nombre]
        return {k: obj.getncattr(k) for k in obj.ncattrs()}

    def leer(self, nombre, indice=Ellipsis):
        datos = self.ds.variables[nombre][indice]
        return np.ma.filled(np.ma.asarray(datos).astype('float64'), np.nan)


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

    def leer(self, nombre, indice=Ellipsis):
        ds = self.f[nombre]
        return sin_relleno(ds[indice], dict(ds.attrs))


class LectorScipy:
    """Lector con scipy, solo para NetCDF clásico (versión 3)."""
    nombre = 'scipy'

    def __init__(self, ruta):
        from scipy.io import netcdf_file
        self.f = netcdf_file(ruta, 'r', mmap=True)

    def variables(self):
        return {n: {'dims': list(v.dimensions), 'forma': list(v.shape), 'tipo': str(v.data.dtype)}
                for n, v in self.f.variables.items()}

    def atributos(self, nombre=None):
        obj = self.f if nombre is None else self.f.variables[nombre]
        return dict(obj._attributes)

    def leer(self, nombre, indice=Ellipsis):
        v = self.f.variables[nombre]
        return sin_relleno(np.array(v.data[indice]), dict(v._attributes))


def abrir(ruta):
    """Abre el archivo con el primer lector que funcione."""
    problemas = []
    for clase, modulo in ((LectorNetCDF4, 'netCDF4'), (LectorH5, 'h5py'), (LectorScipy, 'scipy')):
        try:
            return clase(ruta)
        except ImportError:
            problemas.append(f'  {modulo}: no está instalado')
        except Exception as e:  # el archivo no es del formato que entiende este lector
            problemas.append(f'  {modulo}: {e}')
    sys.exit('No pude abrir el archivo con ningún lector:\n' + '\n'.join(problemas)
             + '\nInstala netCDF4 (pip install netCDF4) o h5py (pip install h5py) y vuelve a probar.')


def coordenada(lector, variables, eje, nombre_dim, tamano):
    """Los valores del eje: primero la variable con el nombre de la dimensión; si no, una con nombre típico y el tamaño justo."""
    candidatos = ([nombre_dim] if nombre_dim else []) + [n for n in variables if n.lower() in EJES[eje]]
    for n in candidatos:
        if n in variables and variables[n]['forma'] == [tamano]:
            return n, lector.leer(n)
    return None, np.arange(tamano, dtype='float64')


def ejes_de(info, variables):
    """Qué eje de la variable es el tiempo, la latitud y la longitud (por nombre y, si no, por tamaño)."""
    ejes = {}
    for i, d in enumerate(info['dims']):
        for eje, nombres in EJES.items():
            if d and d.lower() in nombres:
                ejes[eje] = i
    if len(ejes) < 3:
        # Sin nombres fiables: emparejar por tamaño con las variables de coordenadas.
        for eje, nombres in EJES.items():
            if eje in ejes:
                continue
            tamanos = {variables[n]['forma'][0] for n in variables if n.lower() in nombres and len(variables[n]['forma']) == 1}
            for i, t in enumerate(info['forma']):
                if t in tamanos and i not in ejes.values():
                    ejes[eje] = i
                    break
    if len(ejes) < 3 or len(info['forma']) != 3:
        sys.exit(f'No reconozco los ejes de la variable (dimensiones {info["dims"]}, forma {info["forma"]}). '
                 'Pásame la salida de este script y lo ajusto.')
    return ejes


def a_bytes(datos):
    """Valores de bioma a un byte por celda; lo que falta o no es un código razonable pasa a SIN_DATO."""
    malos = ~np.isfinite(datos) | (datos < 0) | (datos > 254)
    redondos = np.rint(np.where(malos, 0, datos))
    no_enteros = int(np.count_nonzero(~malos & (np.abs(np.where(malos, 0, datos) - redondos) > 1e-3)))
    salida = redondos.astype(np.uint8)
    salida[malos] = SIN_DATO
    return salida, no_enteros


# Colores aproximados de las 28 clases de BIOME4 (solo para las vistas rápidas; la app usará los suyos).
PALETA_VISTA = {
    0: (150, 150, 150),
    1: (28, 92, 36), 2: (46, 122, 50), 3: (92, 150, 60),
    4: (70, 140, 80), 5: (40, 100, 90), 6: (60, 130, 70), 7: (80, 130, 90), 8: (50, 105, 100),
    9: (70, 110, 110), 10: (60, 100, 120), 11: (90, 120, 130),
    12: (200, 180, 80), 13: (190, 160, 90), 14: (190, 175, 120), 15: (150, 150, 70), 16: (170, 170, 90),
    17: (130, 150, 110), 18: (140, 160, 130),
    19: (215, 200, 110), 20: (205, 195, 130),
    21: (235, 215, 170),
    22: (180, 170, 150), 23: (165, 170, 160), 24: (175, 180, 175), 25: (190, 190, 185), 26: (205, 205, 200),
    27: (220, 215, 205), 28: (240, 248, 255),
}


def png_paleta(filas):
    """PNG indexado (sin dependencias) de una matriz uint8; SIN_DATO queda transparente y en azul claro."""
    alto, ancho = filas.shape
    paleta = bytearray()
    for i in range(256):
        paleta += bytes(PALETA_VISTA.get(i, (200, 225, 240) if i == SIN_DATO else (255, 0, 255)))
    transparencia = bytes(255 if i != SIN_DATO else 70 for i in range(256))
    crudo = b''.join(b'\x00' + filas[y].tobytes() for y in range(alto))

    def trozo(tipo, datos):
        return struct.pack('>I', len(datos)) + tipo + datos + struct.pack('>I', zlib.crc32(tipo + datos) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + trozo(b'IHDR', struct.pack('>IIBBBBB', ancho, alto, 8, 3, 0, 0, 0))
            + trozo(b'PLTE', bytes(paleta)) + trozo(b'tRNS', transparencia)
            + trozo(b'IDAT', zlib.compress(crudo, 9)) + trozo(b'IEND', b''))


def huella(ruta):
    """SHA-256 del archivo de entrada, para saber más adelante de qué versión salieron los datos."""
    h = hashlib.sha256()
    with open(ruta, 'rb') as f:
        for bloque in iter(lambda: f.read(8 << 20), b''):
            h.update(bloque)
    return h.hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('archivo', help='LateQuaternary_Environment.nc')
    p.add_argument('-o', '--salida', help='zip de salida (por defecto biomas-beyer2020.zip junto al archivo)')
    p.add_argument('--variable', default='biome', help='variable que extraer (por defecto biome)')
    args = p.parse_args()

    ruta = os.path.abspath(args.archivo)
    if not os.path.isfile(ruta):
        sys.exit(f'No existe {ruta}')
    salida = os.path.abspath(args.salida or os.path.join(os.path.dirname(ruta), 'biomas-beyer2020.zip'))
    lector = abrir(ruta)
    variables = lector.variables()
    print(f'Archivo: {ruta} ({os.path.getsize(ruta) / 1e9:.2f} GB), leído con {lector.nombre}')
    print('Variables del archivo:')
    for n, v in sorted(variables.items()):
        print(f'  {n:24} {v["tipo"]:8} {v["forma"]}  {v["dims"]}')
    if args.variable not in variables:
        sys.exit(f'\nNo encuentro la variable «{args.variable}». Si los biomas tienen otro nombre, '
                 f'vuelve a ejecutarlo con --variable NOMBRE.')

    info = variables[args.variable]
    ejes = ejes_de(info, variables)
    dims = info['dims'] if len(info['dims']) == 3 else [''] * 3
    nt, ny, nx = (info['forma'][ejes[e]] for e in ('tiempo', 'latitud', 'longitud'))
    var_t, tiempo = coordenada(lector, variables, 'tiempo', dims[ejes['tiempo']], nt)
    var_y, latitud = coordenada(lector, variables, 'latitud', dims[ejes['latitud']], ny)
    var_x, longitud = coordenada(lector, variables, 'longitud', dims[ejes['longitud']], nx)
    print(f'\nBiomas: {nt} pasos de tiempo × {ny} latitudes × {nx} longitudes')
    print(f'  tiempo: {tiempo[0]:g} … {tiempo[-1]:g}  ({var_t or "sin variable de coordenadas"})')
    print(f'  latitud: {latitud[0]:g} … {latitud[-1]:g}   longitud: {longitud[0]:g} … {longitud[-1]:g}')

    # Paso a paso para no cargar más memoria de la necesaria.
    biomas = np.empty((nt, ny, nx), dtype=np.uint8)
    no_enteros = 0
    for t in range(nt):
        indice = [slice(None)] * 3
        indice[ejes['tiempo']] = t
        capa = lector.leer(args.variable, tuple(indice))
        # Tras quitar el eje del tiempo quedan latitud y longitud en el orden del archivo.
        if ejes['latitud'] > ejes['longitud']:
            capa = capa.T
        biomas[t], n = a_bytes(capa)
        no_enteros += n
        print(f'\r  leyendo paso {t + 1}/{nt}', end='', flush=True)
    print()

    valores, recuentos = np.unique(biomas, return_counts=True)
    con_dato = [int(np.count_nonzero(biomas[t] != SIN_DATO)) for t in range(nt)]
    print('  valores encontrados (código: celdas):',
          ', '.join(f'{v}: {c}' for v, c in zip(valores.tolist(), recuentos.tolist())))
    print(f'  celdas con dato por paso: de {min(con_dato)} a {max(con_dato)}')
    if no_enteros:
        print(f'  ojo: {no_enteros} valores no eran enteros y se redondearon')

    # Vistas rápidas: el paso más cercano a 21 000, 6 000 y 0 años antes del presente.
    vistas = {}
    norte_arriba = latitud[0] < latitud[-1]
    for objetivo in (21000, 6000, 0):
        t = int(np.argmin(np.abs(np.abs(tiempo) - objetivo)))
        filas = biomas[t][::-1] if norte_arriba else biomas[t]
        vistas[f'vista-{abs(int(round(tiempo[t])))}.png'] = png_paleta(np.ascontiguousarray(filas))

    print('Calculando la huella del archivo de entrada…')
    meta = {
        'script': {'nombre': 'extraer_biomas.py', 'version': VERSION,
                   'fecha': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')},
        'fuente': {'archivo': os.path.basename(ruta), 'bytes': os.path.getsize(ruta), 'sha256': huella(ruta),
                   'lector': lector.nombre},
        'variable': args.variable,
        'dims_en_el_archivo': info['dims'],
        'forma': [nt, ny, nx],
        'orden': ['tiempo', 'latitud', 'longitud'],
        'sin_dato': SIN_DATO,
        'tiempo': {'variable': var_t, 'valores': [float(v) for v in tiempo],
                   'atributos': {k: limpio(v) for k, v in (lector.atributos(var_t) if var_t else {}).items()}},
        'latitud': {'variable': var_y, 'valores': [float(v) for v in latitud]},
        'longitud': {'variable': var_x, 'valores': [float(v) for v in longitud]},
        'atributos_variable': {k: limpio(v) for k, v in lector.atributos(args.variable).items()},
        'atributos_globales': {k: limpio(v) for k, v in lector.atributos().items()},
        'valores': {str(v): int(c) for v, c in zip(valores.tolist(), recuentos.tolist())},
        'celdas_con_dato_por_paso': con_dato,
        'valores_redondeados': no_enteros,
        'variables_del_archivo': variables,
    }
    with zipfile.ZipFile(salida, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.writestr('biomas.u8', biomas.tobytes())
        z.writestr('meta.json', json.dumps(meta, ensure_ascii=False, indent=1))
        for nombre, png in vistas.items():
            z.writestr(nombre, png)
    print(f'\nListo: {salida} ({os.path.getsize(salida) / 1e6:.1f} MB)')
    print('Dentro van tres vistas (vista-*.png) para comprobar que los mapas tienen sentido. Súbeme ese zip.')


if __name__ == '__main__':
    main()
