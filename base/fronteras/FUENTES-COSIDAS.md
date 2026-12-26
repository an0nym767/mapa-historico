# Fronteras del 3400 a. C. a 1800, cosidas

- Qué es: `cosidas.json`, las fronteras de todas las fuentes de esos años encajadas en un solo mosaico: 89350 líneas, cada una con los años en que se ve (entre 568 fechas en que cambia algo) y con lo que hay a cada lado. Lo escribe `herramientas/coser_fronteras.py`.
- De dónde sale:
  - **Cliopatria** (9461 piezas: sus filas, algunas partidas desde 1649 donde OpenHistoricalMap ocupa su sitio solo unos años): ver `FUENTES-CLIOPATRIA.md`.
  - **historical-basemaps** (8932 piezas), donde Cliopatria no tiene nada: ver `FUENTES.md`.
  - **OpenHistoricalMap** (198 versiones de 67 estados), de 1649 a 1800 y solo en Europa: ver `FUENTES-OHM.md`.
- Licencia: como `cosidas.json` es obra derivada de historical-basemaps, se distribuye con la **GPL-3.0** (ver `LICENSE.txt`), y hay que citar también a Cliopatria (CC BY 4.0, ver `LICENSE-CLIOPATRIA.txt`). OpenHistoricalMap es de dominio público.

## Qué se ha hecho

- **Coser.** En las fuentes, muchos contornos no casan: entre dos vecinos hay un hueco o se pisan. Cada año en que cambia algo se pintan todas las formas, de mayor a menor, en una rejilla de Mercator de 40 píxeles por grado (2,8 km en el ecuador, 1,8 a 50° de latitud), y se reparte lo que queda entre ellas: la tierra sin estado de menos de 50 km de ancho entre dos estados, o entre uno y el mar, pasa al más cercano (si está a menos de 35 km), y también las bolsas de menos de 12 000 km² que tocan a alguno. Los trozos sueltos de menos de 100 km² que quedan donde se cruzan dos contornos pasan a lo que tengan al lado, salvo los que ya venían sueltos (una ciudad, una isla). Las líneas se trazan después en la rejilla, así que entre dos vecinos hay siempre una sola y todas cierran. Los huecos más grandes se quedan: ahí ninguna fuente tiene un estado.
- **Costa.** La de Natural Earth, con los cambios de cada época (`../aguas/FUENTES.md`): cada estado llega justo hasta el mar.
- **Suavizar.** Las formas de Cliopatria salen de imágenes con píxeles de unos 8 km, y sus líneas van a escalones. Cada línea se suaviza con una media de Gauss de 7 km; ningún punto se mueve más de 6,5 km, menos de lo que mide uno de esos píxeles. Los sitios donde se juntan tres estados no se mueven. Las de OpenHistoricalMap no se suavizan nunca.
- **Ríos.** Una frontera que va a menos de 16 km de un río de la capa base durante al menos 60 km (y de media, con su signo, a menos de 7) pasa a ir por él; y entre dos tramos así, también donde se aparta hasta 40 km, si en una orilla sigue el mismo estado. No, si en las dos orillas acaba habiendo lo mismo: entonces el estado ocupa una franja a lo largo del río, como en el valle del Nilo. La app dibuja esas líneas encima del río, y el color del estado llega hasta él aunque en la otra orilla no haya ninguno. Pasa en 108 ríos; en los que más años, Danubio, Mekong, Panj, Amu Daria, Río Amarillo, Rin, Salween, Río Rojo, Nilo, Pamir, Paraná, Ergun.
- **OpenHistoricalMap en Europa, de 1649 a 1800.** Sus líneas son exactas y van tal cual; lo que se adapta a ellas es lo que tienen al lado. Está en `herramientas/ohm_antes_de_1800.csv`, con los motivos. Fuera de Europa no se usa antes de 1800, porque ahí tiene estados con uno o dos siglos de adelanto (el reino de Imerina en todo Madagascar en 1650, territorios británicos en el Ártico) y otros con fronteras que nadie controlaba (un virreinato del Perú de 14 millones de km²). Los miembros del Sacro Imperio siguen siendo los de Cliopatria. Los estados que también están en Cliopatria llevan su nombre y su color; solo de OpenHistoricalMap son: Condado de Novellara y Bagnolo, Ducado de Guastalla, Ducado de Mantua, Ducado de Massa y Carrara, Ducado de Mirandola, Ducado de Módena y Reggio, Ducado de Parma y Plasencia, Ducado de Schleswig-Holstein-Gottorp, Guernsey, Jersey, Malta (Francia), Malta (Orden de San Juan), Principado de Neuchâtel, Principado de Piombino, Principado-obispado de Montenegro, Reino anglo-corso, Reino de Cerdeña, Reino de Irlanda, Reino de Sicilia, República Cispadana, República Partenopea, República Transpadana, República de Ginebra, República de Lucca, República de Mulhouse, República de Noli, República del Valais, Tres Ligas (Grisones).
- **Encima de OpenHistoricalMap**, con la forma de Cliopatria (`herramientas/encima_de_ohm.csv`), los que ahí no están separados:
  - Principado de Moldavia, dentro de Imperio otomano: vasallo del Imperio otomano: OHM no lo tiene aparte.
  - Principado de Transilvania, dentro de Imperio otomano: vasallo del Imperio otomano hasta 1699.
  - Principado de la Alta Hungría, dentro de Imperio otomano: el principado de Imre Thököly, vasallo del Imperio otomano.
  - Condado Venaissino, dentro de Estados Pontificios: en OHM va con los Estados Pontificios, de los que dependía.
  - Principado de Mónaco, dentro de Reino de Cerdeña o Casa de Saboya o República de Génova: OHM no lo tiene aparte.
  - España austracista, dentro de Reino de España: los territorios del archiduque Carlos en la guerra de Sucesión.
  - Polonia prosueca, dentro de República de las Dos Naciones: la Polonia de Estanislao Leszczyński, en la gran guerra del Norte.
- **Menos puntos.** Las líneas suavizadas se simplifican a unos 300 m; las de los ríos, a unos 120; las de OpenHistoricalMap se quedan como vienen (unos 500 m). Las coordenadas van a unos 40 m.

## Lo que no arregla

Coser no añade información: un estado que falta en las fuentes sigue faltando, y una frontera mal puesta sigue en su sitio (menos esos pocos km). Las de antes de 1500 son aproximadas en todas las fuentes, y la app las dibuja difuminadas.
