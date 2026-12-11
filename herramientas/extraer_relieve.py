#!/usr/bin/env python3
"""Reduce ETOPO 2022 (NOAA NCEI) o GEBCO a lo que necesita el mapa histórico: el relieve y las plataformas continentales.

ETOPO 2022 y GEBCO son modelos de la altura del terreno y del fondo del mar de todo el mundo (en el
mar, ETOPO 2022 usa GEBCO). Sirve cualquiera de los dos, en la versión con la superficie del hielo
de Groenlandia y la Antártida encima:

  - ETOPO 2022 de 60″ «ice surface elevation», en NetCDF (ETOPO_2022_v1_60s_N90W180_surface.nc,
    unos 480 MB) o en GeoTIFF (ETOPO_2022_v1_60s_N90W180_surface.tif);
  - GEBCO (por ejemplo, GEBCO_2026 Grid, «ice surface elevation»), el archivo mundial en NetCDF
    (GEBCO_2026.nc, unos 7 GB descomprimido; sus celdas son de 15″). Las teselas en GeoTIFF no
    sirven: el script necesita un solo archivo con todo el mundo.

Este script los reduce a unos 15-20 MB:

  - el relieve, en una rejilla de 2′ (unos 3,7 km; cada celda, la media de 2 × 2 de las de 60″),
    con el fondo del mar recortado a -400 m: del mar solo hacen falta con detalle las plataformas
    continentales, que quedaron al aire cuando el nivel del mar bajó en las glaciaciones;
  - el fondo del mar entero, en una rejilla de 10′, por si se quiere colorear según la profundidad.

Uso:
    pip install numpy netCDF4          (si netCDF4 da problemas, sirve h5py; para el GeoTIFF, tifffile e imagecodecs)
    python extraer_relieve.py ETOPO_2022_v1_60s_N90W180_surface.nc
    python extraer_relieve.py GEBCO_2026.nc

Lee el archivo por franjas, así que basta con 1-2 GB de memoria libre aunque el de GEBCO pese 7 GB
(tarda más: unos minutos). Deja junto al archivo de entrada `relieve-etopo2022.zip` (o
`relieve-gebco.zip`) con:
    elevacion.d16    la altura (m) en la rejilla de 2′, recortada por abajo a -400 m
    profundidad.d16  la altura (m) en la rejilla de 10′, sin recortar
    meta.json        rejillas, atributos del archivo, huella de la entrada y estadísticas
    vista.png        una vista rápida (colores según la altura y sombreado) para comprobar el resultado

Las matrices van fila a fila de norte a sur y, dentro de cada fila, de oeste a este empezando en el
meridiano 180° oeste. Las .d16 son enteros de 16 bits con signo (little-endian) guardados como
diferencias con el valor anterior de la fila (el primero de cada fila, tal cual), que se comprimen
mucho mejor: se reconstruyen con una suma acumulada por filas.

Si el zip pasa de 25 MB, se parte además en trozos (relieve-etopo2022.zip.parte-00, -01…) para subirlos.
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

VERSION = '2'
TROZO = 25 * 1024 * 1024
EJES = {
    'latitud': ('lat', 'latitude', 'y'),
    'longitud': ('lon', 'longitude', 'x'),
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
    nombre = 'netCDF4'

    def __init__(self, ruta):
        import netCDF4
        self.ds = netCDF4.Dataset(ruta)

    def variables(self):
        return {n: {'dims': list(v.dimensions), 'forma': list(v.shape), 'tipo': str(v.dtype)} for n, v in self.ds.variables.items()}

    def atributos(self, nombre=None):
        obj = self.ds if nombre is None else self.ds.variables[nombre]
        return {k: obj.getncattr(k) for k in obj.ncattrs()}

    def leer(self, nombre, indice=Ellipsis):
        return np.ma.filled(np.ma.asarray(self.ds.variables[nombre][indice]).astype('float64'), np.nan)


class LectorH5:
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


class LectorTiff:
    """GeoTIFF con tifffile: lee la banda entera de una vez (unos 1 GB de memoria a 60″)."""
    nombre = 'tifffile'

    def __init__(self, ruta):
        import tifffile
        self.tif = tifffile.TiffFile(ruta)
        pagina = self.tif.pages[0]
        etiquetas = {t.name: t.value for t in pagina.tags.values()}
        alto, ancho = pagina.shape[:2]
        escala = etiquetas.get('ModelPixelScaleTag')
        punto = etiquetas.get('ModelTiepointTag')
        if escala and punto:
            dx, dy = float(escala[0]), float(escala[1])
            x0, y0 = float(punto[3]) - float(punto[0]) * dx, float(punto[4]) + float(punto[1]) * dy
        else:  # sin georreferencia: se supone el mundo entero, de norte a sur y desde -180
            dx, dy, x0, y0 = 360.0 / ancho, 180.0 / alto, -180.0, 90.0
        self.lat = y0 - (np.arange(alto) + 0.5) * dy
        self.lon = x0 + (np.arange(ancho) + 0.5) * dx
        self.relleno = etiquetas.get('GDAL_NODATA')
        self.etiquetas = {k: limpio(v) for k, v in etiquetas.items() if k in ('GDAL_NODATA', 'ModelPixelScaleTag', 'ModelTiepointTag', 'ImageDescription', 'GDAL_METADATA')}
        print('Leyendo el GeoTIFF entero (puede tardar y necesita ~2 GB de memoria)…')
        self.datos = pagina.asarray()

    def variables(self):
        return {'z': {'dims': ['lat', 'lon'], 'forma': list(self.datos.shape), 'tipo': str(self.datos.dtype)},
                'lat': {'dims': ['lat'], 'forma': [len(self.lat)], 'tipo': 'float64'},
                'lon': {'dims': ['lon'], 'forma': [len(self.lon)], 'tipo': 'float64'}}

    def atributos(self, nombre=None):
        return self.etiquetas if nombre is None else {}

    def leer(self, nombre, indice=Ellipsis):
        if nombre == 'lat':
            return self.lat[indice]
        if nombre == 'lon':
            return self.lon[indice]
        datos = np.asarray(self.datos[indice], dtype='float64')
        if self.relleno not in (None, ''):
            datos[datos == float(self.relleno)] = np.nan
        return datos


def comprobar_completo(ruta):
    """Un NetCDF4 (HDF5) dice en su cabecera cuánto mide: si la descarga se cortó, mejor decirlo claro."""
    with open(ruta, 'rb') as f:
        cabecera = f.read(64)
    if not cabecera.startswith(b'\x89HDF\r\n\x1a\n'):
        return
    version = cabecera[8]
    try:
        if version in (2, 3):
            fin = struct.unpack('<Q', cabecera[28:36])[0]
        elif version in (0, 1) and cabecera[13] == 8:
            fin = struct.unpack('<Q', cabecera[40:48])[0]
        else:
            return
    except struct.error:
        return
    tam = os.path.getsize(ruta)
    if fin and tam < fin:
        sys.exit(f'El archivo está incompleto: mide {tam / 1e6:.1f} MB y, según su cabecera, debería medir '
                 f'{fin / 1e6:.1f} MB ({fin} bytes). La descarga se cortó: vuelve a descargarlo.')


def abrir(ruta, preferido=None):
    """Abre el archivo con el primer lector que funcione (o con el que se pida)."""
    if not ruta.lower().endswith(('.tif', '.tiff')):
        comprobar_completo(ruta)
    lectores = [('netCDF4', LectorNetCDF4), ('h5py', LectorH5)]
    if ruta.lower().endswith(('.tif', '.tiff')):
        lectores = [('tifffile', LectorTiff)]
    problemas = []
    for modulo, clase in lectores:
        if preferido and modulo != preferido:
            continue
        try:
            return clase(ruta)
        except ImportError:
            problemas.append(f'  {modulo}: no está instalado')
        except Exception as e:
            problemas.append(f'  {modulo}: {e}')
    sys.exit('No pude abrir el archivo con ningún lector:\n' + '\n'.join(problemas)
             + '\nPara el NetCDF: pip install netCDF4 (o h5py). Para el GeoTIFF: pip install tifffile imagecodecs.')


def coordenada(lector, variables, eje, dims, tam):
    nombres = [d for d in dims if d.rsplit('/', 1)[-1].lower() in EJES[eje]] + \
              [n for n in variables if n.rsplit('/', 1)[-1].lower() in EJES[eje]]
    for n in nombres:
        if n in variables and variables[n]['forma'] == [tam]:
            return lector.leer(n)
    sys.exit(f'No encuentro los valores de la {eje} (tamaño {tam}). Pásame la salida del script y lo ajusto.')


def media_bloques(bloque, f):
    """Media de cada f × f celdas (sin contar las que faltan)."""
    alto, ancho = bloque.shape
    b = bloque.reshape(alto // f, f, ancho // f, f)
    validos = np.isfinite(b)
    n = validos.sum(axis=(1, 3))
    s = np.where(validos, b, 0.0).sum(axis=(1, 3))
    with np.errstate(invalid='ignore', divide='ignore'):
        return np.where(n > 0, s / np.maximum(n, 1), np.nan)


def diferencias(m):
    """Enteros de 16 bits como diferencias con el anterior de la fila (el primero, tal cual)."""
    m32 = np.clip(np.rint(np.where(np.isfinite(m), m, 0)), -16000, 16000).astype(np.int32)
    d = np.empty_like(m32)
    d[:, 0] = m32[:, 0]
    d[:, 1:] = np.diff(m32, axis=1)
    return d.astype('<i2')


def png_rgb(rgb):
    alto, ancho, _ = rgb.shape
    crudo = b''.join(b'\x00' + rgb[y].tobytes() for y in range(alto))

    def trozo(tipo, datos):
        return struct.pack('>I', len(datos)) + tipo + datos + struct.pack('>I', zlib.crc32(tipo + datos) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + trozo(b'IHDR', struct.pack('>IIBBBBB', ancho, alto, 8, 2, 0, 0, 0))
            + trozo(b'IDAT', zlib.compress(crudo, 9)) + trozo(b'IEND', b''))


def vista(z):
    """Colores según la altura (azules en el mar, verdes, pardos y blancos en tierra) con un sombreado del noroeste."""
    z = np.where(np.isfinite(z), z, 0)
    paradas = [(-8000, (8, 30, 70)), (-4000, (30, 70, 130)), (-200, (80, 140, 200)), (-1, (150, 200, 235)),
               (0, (110, 150, 90)), (300, (160, 175, 110)), (1000, (190, 165, 120)), (2500, (150, 120, 95)), (5000, (245, 245, 245))]
    rgb = np.zeros(z.shape + (3,))
    xs = [p[0] for p in paradas]
    for c in range(3):
        rgb[..., c] = np.interp(z, xs, [p[1][c] for p in paradas])
    gy, gx = np.gradient(np.where(z > 0, z, 0))
    sombra = np.clip(1 + (gy - gx) / 400, 0.6, 1.25)[..., None]
    return png_rgb(np.ascontiguousarray(np.clip(rgb * sombra, 0, 255).astype(np.uint8)))


def huella(ruta):
    h = hashlib.sha256()
    with open(ruta, 'rb') as f:
        for bloque in iter(lambda: f.read(8 << 20), b''):
            h.update(bloque)
    return h.hexdigest()


def partir(ruta):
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
    p.add_argument('archivo', help='ETOPO_2022_v1_60s_N90W180_surface.nc (o .tif), o el NetCDF mundial de GEBCO')
    p.add_argument('-o', '--salida', help='zip de salida (por defecto relieve-etopo2022.zip o relieve-gebco.zip junto al archivo)')
    p.add_argument('--minutos', type=float, default=2, help='lado de las celdas del relieve, en minutos de arco (por defecto 2)')
    p.add_argument('--fondo', type=float, default=-400, help='por debajo de esta altura (m) el relieve se recorta (por defecto -400)')
    p.add_argument('--minutos-mar', type=float, default=10, help='lado de las celdas del fondo del mar (por defecto 10)')
    p.add_argument('--lector', choices=['netCDF4', 'h5py', 'tifffile'], help='forzar un lector (para probar)')
    args = p.parse_args()

    ruta = os.path.abspath(args.archivo)
    if not os.path.isfile(ruta):
        sys.exit(f'No existe {ruta}')
    fuente = 'gebco' if 'gebco' in os.path.basename(ruta).lower() else 'etopo2022'
    salida = os.path.abspath(args.salida or os.path.join(os.path.dirname(ruta), f'relieve-{fuente}.zip'))
    lector = abrir(ruta, args.lector)
    variables = lector.variables()
    print(f'Archivo: {ruta} ({os.path.getsize(ruta) / 1e6:.0f} MB), leído con {lector.nombre}')
    print('Variables del archivo:')
    for n, v in sorted(variables.items()):
        print(f'  {n:16} {v["tipo"]:8} {v["forma"]}  {v["dims"]}')
    candidatas = [n for n, v in variables.items() if len(v['forma']) == 2]
    nombre = next((n for n in candidatas if n.rsplit('/', 1)[-1].lower() in ('z', 'elevation', 'band1', 'altitude')), None) or \
        (candidatas[0] if len(candidatas) == 1 else None)
    if nombre is None:
        sys.exit(f'No sé cuál es la variable de la altura ({", ".join(candidatas)}). Pásame la salida del script y lo ajusto.')
    info = variables[nombre]
    dims = [d.rsplit('/', 1)[-1] for d in info['dims']] if info['dims'] else ['', '']
    eje_lat = 0 if (dims[0].lower() in EJES['latitud'] or not dims[0]) else 1
    alto, ancho = info['forma'][eje_lat], info['forma'][1 - eje_lat]
    lat = coordenada(lector, variables, 'latitud', [info['dims'][eje_lat]] if info['dims'] else [], alto)
    lon = coordenada(lector, variables, 'longitud', [info['dims'][1 - eje_lat]] if info['dims'] else [], ancho)
    paso = 180.0 / alto
    print(f'Altura en «{nombre}»: {alto} × {ancho} celdas de {paso * 3600:.0f}″; latitud {lat[0]:g} … {lat[-1]:g}, longitud {lon[0]:g} … {lon[-1]:g}')
    if abs(paso * ancho - 360) > 1e-6 * 360:
        sys.exit('La rejilla no es del mundo entero (o no tiene celdas cuadradas): usa la de 60″ global de ETOPO 2022.')
    f = max(1, int(round(args.minutos / 60 / paso)))
    fm = max(1, int(round(args.minutos_mar / 60 / paso)))
    if alto % f or ancho % f or alto % fm or ancho % fm:
        sys.exit(f'La rejilla ({alto} × {ancho}) no se divide en bloques de {f} y {fm}: prueba otros --minutos.')
    # Franjas de unos 150 MB (en números de 64 bits), con un número de filas que divida los dos bloques.
    filas_bloque = int(np.lcm(f, fm)) * max(1, int(150e6 / (ancho * 8)) // int(np.lcm(f, fm)))
    while alto % filas_bloque:
        filas_bloque -= int(np.lcm(f, fm))
    # De oeste a este desde -180 (por si las longitudes van de 0 a 360); de norte a sur al final.
    orden_columnas = np.argsort(((lon + 180.0) % 360.0) - 180.0, kind='stable')
    norte_abajo = lat[0] < lat[-1]

    elevacion = np.empty((alto // f, ancho // f), np.float32)
    profundidad = np.empty((alto // fm, ancho // fm), np.float32)
    minimo, maximo, faltan = np.inf, -np.inf, 0
    for i0 in range(0, alto, filas_bloque):
        indice = (slice(i0, i0 + filas_bloque), slice(None)) if eje_lat == 0 else (slice(None), slice(i0, i0 + filas_bloque))
        bloque = lector.leer(nombre, indice)
        if eje_lat == 1:
            bloque = bloque.T
        bloque = bloque[:, orden_columnas]
        faltan += int(np.count_nonzero(~np.isfinite(bloque)))
        if np.isfinite(bloque).any():
            minimo, maximo = min(minimo, float(np.nanmin(bloque))), max(maximo, float(np.nanmax(bloque)))
        elevacion[i0 // f:(i0 + filas_bloque) // f] = media_bloques(bloque, f)
        profundidad[i0 // fm:(i0 + filas_bloque) // fm] = media_bloques(bloque, fm)
        print(f'\r  leyendo filas {min(i0 + filas_bloque, alto)}/{alto}', end='', flush=True)
    print()
    if norte_abajo:
        elevacion, profundidad = elevacion[::-1], profundidad[::-1]
    recortadas = int(np.count_nonzero(elevacion < args.fondo))
    elevacion = np.maximum(elevacion, args.fondo)
    tierra = float(np.count_nonzero(elevacion > 0)) / elevacion.size

    print('Calculando la huella del archivo de entrada…')
    lat_norte = float(max(lat[0], lat[-1]))
    meta = {
        'script': {'nombre': 'extraer_relieve.py', 'version': VERSION,
                   'fecha': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')},
        'fuente': {'archivo': os.path.basename(ruta), 'bytes': os.path.getsize(ruta), 'sha256': huella(ruta), 'lector': lector.nombre},
        'variable': nombre,
        'rejilla_original': {'filas': alto, 'columnas': ancho, 'paso_grados': paso,
                             'latitud_primera': float(lat[0]), 'latitud_ultima': float(lat[-1]),
                             'longitud_primera': float(lon[0]), 'longitud_ultima': float(lon[-1])},
        'orden': 'filas de norte a sur; columnas de oeste a este desde -180',
        'elevacion': {'archivo': 'elevacion.d16', 'filas': alto // f, 'columnas': ancho // f, 'paso_grados': paso * f,
                      'norte': round(lat_norte + paso / 2, 6), 'oeste': -180.0,
                      'calculo': f'media de bloques de {f} × {f}; por debajo de {args.fondo:g} m, {args.fondo:g}',
                      'celdas_recortadas': recortadas, 'fraccion_sobre_el_mar': round(tierra, 4)},
        'profundidad': {'archivo': 'profundidad.d16', 'filas': alto // fm, 'columnas': ancho // fm, 'paso_grados': paso * fm,
                        'norte': round(lat_norte + paso / 2, 6), 'oeste': -180.0, 'calculo': f'media de bloques de {fm} × {fm}, sin recortar'},
        'codificacion': 'enteros de 16 bits con signo (little-endian), en metros, como diferencias con el anterior de la fila; '
                        'se reconstruyen con una suma acumulada por filas',
        'minimo_m': minimo, 'maximo_m': maximo, 'celdas_sin_dato': faltan,
        'atributos_variable': {k: limpio(v) for k, v in lector.atributos(nombre).items()} if lector.nombre != 'tifffile' else {},
        'atributos_globales': {k: limpio(v) for k, v in lector.atributos().items()},
        'variables_del_archivo': variables,
    }
    paso_vista = max(1, profundidad.shape[1] // 1080)
    with zipfile.ZipFile(salida, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        print('Comprimiendo…')
        for nombre_zip, matriz in (('elevacion.d16', elevacion), ('profundidad.d16', profundidad)):
            with z.open(nombre_zip, 'w') as g:  # por trozos, para no duplicar en memoria la matriz entera
                for i in range(0, matriz.shape[0], 500):
                    g.write(diferencias(matriz[i:i + 500]).tobytes())
        z.writestr('meta.json', json.dumps(meta, ensure_ascii=False, indent=1))
        z.writestr('vista.png', vista(profundidad[::paso_vista, ::paso_vista]))
    tam = os.path.getsize(salida)
    print(f'\nListo: {salida} ({tam / 1e6:.1f} MB)')
    print(f'  relieve: {alto // f} × {ancho // f} celdas de {args.minutos:g}′; de {minimo:.0f} a {maximo:.0f} m; {tierra * 100:.0f} % sobre el nivel del mar')
    print('Dentro va una vista rápida (vista.png) para comprobar que salió bien.')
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
