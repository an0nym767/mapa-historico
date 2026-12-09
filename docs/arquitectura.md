# Arquitectura

La app es una web estática sin servidor propio: todo el trabajo lo hace el navegador. Se instala como PWA y guarda los datos en el dispositivo para funcionar sin conexión. Este documento describe el diseño acordado; se irá completando a medida que exista el código.

## Módulos

| Módulo | Qué hace |
| --- | --- |
| Datos | Descarga del repositorio privado los archivos que cambiaron, los guarda en el dispositivo y los lee (CSV, Markdown y GeoJSON) |
| Configuración e idiomas | Carga `config/` y da a cada parte de la app sus textos en el idioma elegido |
| Fechas | Lee las fechas con su precisión, las convierte en años decimales y las escribe en cada idioma y calendario |
| Motor de tiempo | Para el año del deslizador, decide qué se ve y con qué opacidad (gestación, núcleo y repercusión) |
| Deslizador | La regla de tiempo: zoom de días a cien mil años, modo fino y modo directo |
| Mapa | MapLibre GL JS: capa base con fechas, iconos, líneas, áreas y manchas difusas |
| Paneles | Muestra los paneles de un elemento (Markdown, imágenes y esquemas Mermaid) y sus relaciones |

## Sincronización

1. Al arrancar, la app pide a la API de GitHub el último commit del repositorio de datos.
2. Si es el mismo que la última vez, no descarga nada.
3. Si cambió, pide la lista de archivos con la huella de cada uno (git identifica cada archivo por una huella de su contenido) y descarga solo los que tienen una huella nueva.
4. Lo guarda todo en el dispositivo. Sin conexión, usa esa copia.

El token es de solo lectura y solo da acceso al repositorio de datos. Se guarda en el navegador de cada dispositivo y solo se usa para hablar con GitHub.

## Decisiones

- **PWA en vez de app nativa:** un solo código para Windows, Linux y Android, y lo mejor para mapas y texto enriquecido.
- **MapLibre GL JS:** libre, sin claves de API, dibuja con la GPU y tiene vista de globo.
- **Sin mapas de fondo de terceros:** traerían nombres y fronteras actuales.
- **Código y datos en repositorios separados:** el código puede ser público sin exponer los datos.
- **Sin paso de compilación:** los archivos del repositorio son exactamente los que ejecuta el navegador.
