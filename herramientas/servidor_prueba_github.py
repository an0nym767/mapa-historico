"""Imita la parte de la API de GitHub que usa la app, sirviendo un repositorio git local.

Sirve para probar la sincronización sin GitHub ni token real:

    python3 herramientas/servidor_prueba_github.py ../mapa-historico-datos --puerto 8766 --token prueba

y abrir la app con ?api=http://localhost:8766 en la dirección. En los ajustes de
la app, el repositorio es «prueba/datos» (o el que se pase con --repo) y el
token, el de --token. Cada commit nuevo en el repositorio local es una
actualización que la app descarga en la siguiente sincronización.

Solo usa la biblioteca estándar de Python y el comando git.
"""

import argparse
import json
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse


def git(repo, *args):
    return subprocess.run(['git', '-C', repo, *args], check=True, capture_output=True).stdout


class Manejador(BaseHTTPRequestHandler):
    repo_local = ''
    nombre_repo = ''
    token = ''
    peticiones = []  # registro de rutas pedidas, para las pruebas

    def cabeceras_cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Accept, X-GitHub-Api-Version')
        self.send_header('Access-Control-Allow-Methods', 'GET')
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
        if self.headers.get('Authorization') != f'Bearer {self.token}':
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
        except subprocess.CalledProcessError:
            return self.responder(404, {'message': 'Not Found'})
        return self.responder(404, {'message': 'Not Found'})

    def log_message(self, formato, *args):
        pass  # sin ruido en la consola


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('repo_local', help='carpeta del repositorio git de datos')
    parser.add_argument('--puerto', type=int, default=8766)
    parser.add_argument('--token', default='prueba')
    parser.add_argument('--repo', default='prueba/datos', help='nombre usuario/repositorio que se escribe en la app')
    args = parser.parse_args()
    Manejador.repo_local, Manejador.token, Manejador.nombre_repo = args.repo_local, args.token, args.repo
    print(f'API de prueba en http://localhost:{args.puerto} · repositorio {args.repo} · token {args.token}')
    ThreadingHTTPServer(('127.0.0.1', args.puerto), Manejador).serve_forever()


if __name__ == '__main__':
    main()
