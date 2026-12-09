# Cómo se usa

## Abrir e instalar la app

La app está en `https://TU_USUARIO.github.io/mapa-historico/` (una vez activado GitHub Pages, ver [actualizaciones.md](actualizaciones.md)).

- **Windows y Linux (Chrome o Edge):** el icono de instalar en la barra de direcciones, o el menú ⋮ → *Instalar Mapa histórico*. Queda como una aplicación más, con su ventana y su icono.
- **Android (Chrome):** menú ⋮ → *Instalar aplicación* (o *Añadir a pantalla de inicio*).

Instalada o no, funciona sin conexión después de la primera visita.

## Conectar tus datos

Mientras no conectes tu repositorio de datos, la app muestra unos datos de ejemplo (lo indica la etiqueta *Ejemplo* junto al título). Para ver los tuyos, cada dispositivo necesita un token de GitHub de solo lectura:

1. En github.com: tu foto → *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → *Generate new token*. (En los ajustes de la app, el enlace *Crear un token* lleva directamente ahí.)
2. Nombre: por ejemplo «Mapa histórico – portátil». Caducidad: la que prefieras; *No expiration* también vale (GitHub borra los tokens que no se usan en un año).
3. *Repository access* → *Only select repositories* → `mapa-historico-datos`.
4. *Permissions* → *Repository permissions* → *Contents* → *Read-only*. Nada más.
5. *Generate token* y copia el token (empieza por `github_pat_`).
6. En la app: ⚙ → *Repositorio de datos*: `TU_USUARIO/mapa-historico-datos`; *Token de acceso*: pégalo; *Conectar*.

La app descarga los datos y desde entonces, cada vez que se abre con conexión, comprueba si hay cambios y descarga solo lo que cambió. El token se guarda solo en ese navegador; si pierdes un dispositivo, borra su token en GitHub y los demás siguen funcionando.

## El deslizador

- **Arrastrar** mueve el tiempo despacio (modo fino, ×0,1), para afinar.
- **Mantener pulsado medio segundo** y luego arrastrar sigue al dedo 1:1, para saltar lejos. Una barrita bajo la cabecera muestra cuándo se activa.
- **Rueda del ratón o pellizco** sobre la regla, o los botones − y +: zoom, desde unos cien mil años hasta unos pocos días. ↔ muestra todo el rango.
- Con el teclado, sobre la regla: flechas para moverse (con Mayúsculas, más deprisa) y + o − para el zoom.
- Las barras de colores bajo la regla indican dónde hay contenido.

La fecha de arriba se ajusta al zoom: con poco zoom se redondea y lleva ≈, porque un año exacto sería una precisión falsa.

## El mapa

- Los símbolos aparecen y se desvanecen con el tiempo. Su forma indica el tipo (círculo: evento; halo difuso: desarrollo; cuadrado redondeado: persona), su color e icono la categoría, y su tamaño el impacto.
- Si no caben todos, se ven los de más impacto; al acercar el mapa aparecen los demás.
- Con el ratón, al pasar por encima de un símbolo se ve un resumen. Un clic (o un toque) abre su panel.

## Los paneles

- Arriba, las fechas y, si aporta algo, la fecha en el calendario de la época.
- Los elementos con varias fases tienen flechas: al pasar de fase, el deslizador salta a ella; y al mover el deslizador con el panel abierto, la fase cambia sola.
- Los enlaces dentro del texto llevan a otros elementos del mapa.
- Las notas con fondo amarillo son tuyas, copiadas tal cual. En otro idioma aparecen traducidas, con un botón para ver tu original.
- Al final: relaciones con otros elementos, fuentes y quién redactó el texto.

## Idioma

⚙ → *Idioma*: español, inglés o alemán. Si a un texto le falta la traducción, se muestra en otro idioma y se avisa.
