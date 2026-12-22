"""Imita la parte de la API de GitHub que usa la app, sirviendo un repositorio git local.

Sirve para probar la sincronización sin GitHub ni token real:

    python3 herramientas/servidor_prueba_github.py ../mapa-historico-datos --puerto 8766 --token prueba

y abrir la app con ?api=http://localhost:8766 en la dirección. En los ajustes de
la app, el repositorio es «prueba/datos» (o el que se pase con --repo) y el
token, el de --token. Cada commit nuevo en el repositorio local es una
actualización que la app descarga en la siguiente sincronización.

También acepta subidas de archivos (PUT /contents/…, como la API de GitHub):
cada una es un commit. Con --aplicar RUTA/aplicar_paquete.py, después de
subir algo a paquetes/entrada/ hace lo que haría la GitHub Action (aplicar
los paquetes y hacer el commit), a los --retraso segundos. Con
--token-lectura, ese otro token puede leer pero no escribir (como un token de
solo lectura).

Solo usa la biblioteca estándar de Python y el comando git.
"""

import argparse
import base64
import json
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse


def git(repo, *args):
    return subprocess.run(['git', '-C', repo, *args], check=True, capture_output=True).stdout


class Manejador(BaseHTTPRequestHandler):
    repo_local = ''
    nombre_repo = ''
    token = ''
    token_lectura = None
    aplicar = None  # ruta de aplicar_paquete.py, para imitar la GitHub Action
    retraso = 2.0
    cerrojo = threading.Lock()  # un commit (o una «Action») a la vez
    peticiones = []  # registro de rutas pedidas, para las pruebas

    def cabeceras_cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Accept, X-GitHub-Api-Version, Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'GET, PUT')
        self.send_header('Access-Control-Expose-Headers', 'x-ratelimit-remaining')

    def responder(self, estado, cuerpo, tipo='application/json'):
        datos = cuerpo if isinstance(cuerpo, bytes) else json.dumps(cuerpo).encode()
        self.send_response(estado)
        self.cabeceras_cors()
        self.send_header('Content-Type', tipo)
        self.send_header('Content-Length', str(len(datos)))
        self.send_header('x-ratelimit-remaining', '4999')
        self.end_headers()
        self.wfile.write(datos)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cabeceras_cors()
        self.end_headers()

    def do_GET(self):
        ruta = urlparse(self.path).path
        Manejador.peticiones.append(ruta)
        if self.headers.get('Authorization') not in (f'Bearer {self.token}', f'Bearer {self.token_lectura}'):
            return self.responder(401, {'message': 'Bad credentials'})
        prefijo = f'/repos/{self.nombre_repo}'
        if not ruta.startswith(prefijo):
            return self.responder(404, {'message': 'Not Found'})
        resto = ruta[len(prefijo):]
        try:
            if resto == '':
                return self.responder(200, {'full_name': self.nombre_repo, 'private': True})
            if resto.startswith('/commits/'):
                rama = resto[len('/commits/'):]
                sha = git(self.repo_local, 'rev-parse', rama).decode().strip()
                arbol = git(self.repo_local, 'rev-parse', f'{sha}^{{tree}}').decode().strip()
                fecha = git(self.repo_local, 'show', '-s', '--format=%cI', sha).decode().strip()
                return self.responder(200, {'sha': sha, 'commit': {'tree': {'sha': arbol}, 'committer': {'date': fecha}}})
            if resto.startswith('/git/trees/'):
                arbol = resto[len('/git/trees/'):]
                entradas = []
                for linea in git(self.repo_local, 'ls-tree', '-r', '-t', '-l', arbol).decode().splitlines():
                    info, camino = linea.split('\t', 1)
                    modo, tipo, sha, tam = info.split()
                    entrada = {'path': camino, 'mode': modo, 'type': tipo, 'sha': sha}
                    if tipo == 'blob':
                        entrada['size'] = int(tam)
                    entradas.append(entrada)
                return self.responder(200, {'sha': arbol, 'tree': entradas, 'truncated': False})
            if resto.startswith('/git/blobs/'):
                sha = resto[len('/git/blobs/'):]
                return self.responder(200, git(self.repo_local, 'cat-file', 'blob', sha), 'application/octet-stream')
            if resto.startswith('/contents/'):
                camino = unquote(resto[len('/contents/'):]).rstrip('/')
                # Una carpeta: la lista de lo que tiene, en JSON, como la API de GitHub.
                if git(self.repo_local, 'cat-file', '-t', f'HEAD:{camino}').decode().strip() == 'tree':
                    nombres = git(self.repo_local, 'ls-tree', '--name-only', f'HEAD:{camino}').decode().splitlines()
                    return self.responder(200, [{'name': n, 'path': f'{camino}/{n}'} for n in nombres])
                # El archivo tal cual (como con «Accept: application/vnd.github.raw+json»), del último commit.
                return self.responder(200, git(self.repo_local, 'show', f'HEAD:{camino}'), 'application/octet-stream')
        except subprocess.CalledProcessError:
            return self.responder(404, {'message': 'Not Found'})
        return self.responder(404, {'message': 'Not Found'})

    def do_PUT(self):
        ruta = urlparse(self.path).path
        Manejador.peticiones.append(f'PUT {ruta}')
        autorizacion = self.headers.get('Authorization')
        if self.token_lectura and autorizacion == f'Bearer {self.token_lectura}':
            return self.responder(403, {'message': 'Resource not accessible by personal access token'})
        if autorizacion != f'Bearer {self.token}':
            return self.responder(401, {'message': 'Bad credentials'})
        prefijo = f'/repos/{self.nombre_repo}/contents/'
        if not ruta.startswith(prefijo):
            return self.responder(404, {'message': 'Not Found'})
        camino = unquote(ruta[len(prefijo):])
        cuerpo = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
        destino = Path(self.repo_local) / camino
        if '..' in Path(camino).parts or not cuerpo.get('content') or not cuerpo.get('message'):
            return self.responder(422, {'message': 'Invalid request.'})
        with self.cerrojo:
            if destino.exists() and not cuerpo.get('sha'):
                return self.responder(422, {'message': '"sha" was not supplied.'})
            destino.parent.mkdir(parents=True, exist_ok=True)
            destino.write_bytes(base64.b64decode(cuerpo['content']))
            git(self.repo_local, 'add', camino)
            git(self.repo_local, '-c', 'user.name=Prueba', '-c', 'user.email=prueba@example.com', 'commit', '-q', '-m', cuerpo['message'])
            sha = git(self.repo_local, 'rev-parse', 'HEAD').decode().strip()
        if self.aplicar and camino.startswith('paquetes/entrada/'):
            threading.Timer(self.retraso, imitar_action).start()
        return self.responder(201, {'content': {'path': camino}, 'commit': {'sha': sha}})

    def log_message(self, formato, *args):
        pass  # sin ruido en la consola


def imitar_action():
    """Lo que hace la GitHub Action «Aplicar paquetes»: aplica paquetes/entrada/ y guarda el resultado con un commit."""
    repo = Manejador.repo_local
    with Manejador.cerrojo, tempfile.TemporaryDirectory() as tmp:
        mensaje = Path(tmp) / 'mensaje.txt'
        subprocess.run([sys.executable, Manejador.aplicar, '--entrada', '--repo', repo, '--mensaje', str(mensaje)], capture_output=True)
        git(repo, 'add', '-A')
        if subprocess.run(['git', '-C', repo, 'diff', '--cached', '--quiet']).returncode:
            git(repo, '-c', 'user.name=Action', '-c', 'user.email=action@example.com', 'commit', '-q', '-F', str(mensaje))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('repo_local', help='carpeta del repositorio git de datos')
    parser.add_argument('--puerto', type=int, default=8766)
    parser.add_argument('--token', default='prueba')
    parser.add_argument('--repo', default='prueba/datos', help='nombre usuario/repositorio que se escribe en la app')
    parser.add_argument('--token-lectura', help='otro token, que puede leer pero no escribir')
    parser.add_argument('--aplicar', help='ruta de aplicar_paquete.py: tras subir un paquete, imita la GitHub Action')
    parser.add_argument('--retraso', type=float, default=2.0, help='segundos que tarda la «Action» en empezar')
    args = parser.parse_args()
    Manejador.repo_local, Manejador.token, Manejador.nombre_repo = args.repo_local, args.token, args.repo
    Manejador.token_lectura, Manejador.aplicar, Manejador.retraso = args.token_lectura, args.aplicar, args.retraso
    print(f'API de prueba en http://localhost:{args.puerto} · repositorio {args.repo} · token {args.token}')
    ThreadingHTTPServer(('127.0.0.1', args.puerto), Manejador).serve_forever()


if __name__ == '__main__':
    main()
