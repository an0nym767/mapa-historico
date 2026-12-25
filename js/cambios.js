/**
 * Cambios hechos en este dispositivo sobre tus elementos, puestos por encima
 * de los datos sin tocarlos. Aquí está lo que se calcula (sin pantalla ni
 * almacenamiento, que están en editor.js y cambios-almacen.js).
 *
 * Todo gira alrededor de la instantánea de un elemento: lo que tiene, en
 * objetos sencillos ({fila, paneles, textos, relaciones, fuentes, imagenes,
 * formas}; las formas del mapa, como filas: ver formas.js).
 * Un cambio guarda dos: `base`, el elemento como estaba en los datos cuando se
 * editó (null si es nuevo), y `ahora`, como lo has dejado. Con las dos y con
 * los datos de hoy:
 *
 *   - fusionar() junta tu cambio con lo que haya cambiado en los datos desde
 *     entonces (en otro dispositivo, o con un paquete de Claude). Lo que solo
 *     tocó uno de los dos queda como lo dejó ese; lo que tocaron los dos, de
 *     forma distinta, es un choque y se pregunta.
 *   - Un cambio desaparece solo cuando los datos ya lo tienen (`absorbido`):
 *     al subirlo desde aquí, a mano en github.com o desde otro dispositivo.
 *   - filasEntre() da las filas de un paquete que llevan de una a otra. Con
 *     ellas se aplican aquí (aplicarCapa) y se suben (empaquetar), así que lo
 *     que se ve en el dispositivo es lo que quedará en los datos.
 */

import { filasACsv } from './csv.js';
import { fusionarTextos } from './diferencias.js';
import { comoGeoJson, esDeEsquema13, filaDeForma, rasgosEntre } from './formas.js';
import { Aplicacion, FuenteSuperpuesta, TABLAS } from './paquete.js';

/**
 * La versión del esquema que pide un paquete: la 14 si trae los textos de una fuente o de una imagen por idiomas; la 13,
 * si trae una ruta con puntos sin fecha o una forma que pasa de los 180°; la 12, si marca textos por traducir (o usa algo
 * de lo que llegó con ella); la 11, con otras formas.
 */
const ESQUEMA_POR_IDIOMAS = 14, ESQUEMA_RUTAS = 13, ESQUEMA_POR_TRADUCIR = 12, ESQUEMA_FORMAS = 11, ESQUEMA_BASICO = 5;
/** El archivo que llevan los paquetes descargados para poder seguir con los cambios en otro dispositivo. */
const ARCHIVO_CAMBIOS = 'cambios.json';
// Columnas que se deciden solas si chocan (gana lo de este dispositivo): no merece la pena preguntar por ellas.
const SIN_PREGUNTAR = new Set(['orden', 'origen', 'revisado', 'por_traducir']);

const lista = texto => (texto ? String(texto).split('|').map(s => s.trim()).filter(Boolean) : []);

// ── Instantáneas ────────────────────────────────────────────────────────────

const limpia = ({ _fila, ...fila }) => Object.fromEntries(Object.entries(fila).filter(([, v]) => v !== '' && v != null).map(([c, v]) => [c, String(v)]));
const normal = texto => String(texto ?? '').replace(/\r\n?/g, '\n').trim();
const sinColumna = (columna, { [columna]: _, ...resto }) => resto;

/** El elemento `id` tal como está en unos datos (una Aplicacion), o null si no está. */
export async function instantanea(datos, id, idiomas) {
  const de = async (tabla, condicion) => (await datos.cargarTabla(tabla)).filas.filter(condicion).map(limpia);
  const [fila] = await de('elementos', f => f.id === id);
  if (!fila) return null;
  const porOrden = (a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0);
  const suyo = f => f.elemento_id === id;
  const paneles = (await de('paneles', suyo)).sort(porOrden);
  const textos = {};
  for (const { panel_id } of paneles) {
    for (const idioma of idiomas) {
      const texto = normal(await datos.leer(`contenido/textos/${id}/${panel_id}.${idioma}.md`));
      if (texto) textos[`${panel_id}.${idioma}`] = texto;
    }
  }
  return {
    fila, paneles: paneles.map(p => sinColumna('elemento_id', p)), textos,
    relaciones: await de('relaciones', f => f.origen === id || f.destino === id),
    fuentes: (await de('fuentes', suyo)).sort(porOrden).map(f => sinColumna('elemento_id', f)),
    imagenes: (await de('imagenes', suyo)).map(f => sinColumna('elemento_id', f)),
    formas: (await datos.cargarFeatures('geometrias')).filter(f => f.properties?.elemento_id === id).map(filaDeForma),
  };
}

/**
 * Una instantánea con sus formas. Las de antes de la 0.19 (un cambio guardado,
 * un borrador, una copia de otro dispositivo) no las llevan: entonces no se
 * podían tocar, así que son las que haya en los datos (`formas`).
 */
export const conFormas = (inst, formas) => (inst && !inst.formas ? { ...inst, formas: formas || [] } : inst);

/** Lo que identifica una relación: de quién, a quién y qué. */
export const claveRelacion = r => `${r.origen}|${r.destino}|${r.tipo}`;

/** Una instantánea (o una parte) como texto, siempre igual para lo mismo: sin celdas vacías y con las claves en orden. */
function firma(x) {
  if (Array.isArray(x)) return `[${x.map(firma).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).filter(k => x[k] !== '' && x[k] != null).sort().map(k => `${k}:${firma(x[k])}`).join(',')}}`;
  return JSON.stringify(x ?? null);
}

/** Si dos instantáneas dicen lo mismo (las relaciones, las imágenes y las formas, en cualquier orden). */
export function iguales(a, b) {
  const ordenada = i => i && { ...i, ...Object.fromEntries(['relaciones', 'imagenes', 'formas'].map(t => [t, (i[t] || []).map(firma).sort()])) };
  return firma(ordenada(a)) === firma(ordenada(b));
}

export const copia = x => (x == null ? x : JSON.parse(JSON.stringify(x)));

// ── Fusión: lo tuyo y lo que haya cambiado en los datos ─────────────────────

/** Las columnas que son una sola cosa se deciden juntas: el lugar (lat y lon), una fecha con su precisión y su ≈, y el dibujo de una ruta con la fecha de cada punto. */
export const unidadDe = columna => (columna === 'lat' || columna === 'lon' ? 'lugar' : columna === 'tiempos' ? 'geometria' : columna.replace(/^(inicio|fin|desde|hasta)_(precision|aprox)$/, '$1'));
const esTexto = columna => /^(titulo|resumen|fecha_epoca|nota)_|^texto:/.test(columna);
/** Los paneles de una instantánea por su id, cada uno con sus textos como si fueran celdas («texto:es»). */
const panelesDe = i => new Map((i?.paneles || []).map(p => [p.panel_id, {
  ...p, ...Object.fromEntries(Object.entries(i.textos).filter(([k]) => k.startsWith(`${p.panel_id}.`)).map(([k, t]) => [`texto:${k.slice(p.panel_id.length + 1)}`, t])),
}]));

/**
 * Las marcas de «por traducir» de una fila (una lista de idiomas), idioma a
 * idioma, con las mismas reglas que las demás celdas. Salvo que, si los datos
 * ya tienen los textos que has cambiado y la marca no está, es que ya se
 * tradujo (un paquete que traía tu cambio con sus traducciones), y se va.
 */
function fusionarMarcas(deVistas, mia, suya) {
  const tuyos = Object.keys(mia).filter(c => esTexto(c) && deVistas.some(f => (mia[c] || '') !== (f?.[c] || '')));
  const yaEstan = tuyos.length > 0 && tuyos.every(c => (suya[c] || '') === mia[c]);
  const [vistas, m, s] = [deVistas.map(f => lista(f?.por_traducir)), lista(mia.por_traducir), lista(suya.por_traducir)];
  // Primero los de los datos, en su orden: los mismos idiomas en otro orden no son un cambio.
  return [...new Set([...s, ...m])].filter(idioma => {
    const [enMia, enSuya] = [m.includes(idioma), s.includes(idioma)];
    if (enMia === enSuya) return enMia;
    if (enMia && yaEstan) return false;
    const vistos = vistas.map(l => l.includes(idioma));
    return !vistos.includes(enSuya) && enMia === vistos[0] ? enSuya : enMia;
  }).join('|');
}

/** La fila de un elemento con los textos sueltos de sus relaciones, sus formas, sus fuentes y sus imágenes, juntos por idiomas (nota_es, nota_en…). */
function filaConNotas(inst) {
  const fila = { ...inst?.fila };
  const sueltos = [...(inst?.relaciones || []).map(r => [claveRelacion(r), r, ['nota']]), ...(inst?.formas || []).map(f => [f.id, f, ['etiqueta']]),
    ...(inst?.fuentes || []).map(f => [`fuente ${f.url || f.referencia || ''}`, f, TABLAS.fuentes.comunes]), ...(inst?.imagenes || []).map(f => [f.archivo, f, TABLAS.imagenes.comunes])];
  for (const [clave, celdas, columnas] of sueltos.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    for (const [c, texto] of Object.entries(celdas)) {
      const columna = columnas.find(x => c.startsWith(`${x}_`)), nota = columna && `nota_${c.slice(columna.length + 1)}`;
      if (nota && texto) fila[nota] = `${fila[nota] || ''}${clave}: ${texto}\n`;
    }
  }
  return fila;
}

/**
 * Junta un cambio de este dispositivo con el elemento tal como está hoy en los
 * datos.
 *
 * `conocidos`: otras versiones que ya han salido de aquí (la que se subió, las
 * que se descargaron en un archivo). Si en los datos está una de ellas, no es
 * que alguien haya cambiado algo: es la tuya, y mandan los cambios que hayas
 * hecho después.
 *
 * @param {{base, ahora, conocidos?, archivos?}} cambio
 * @param datos       la instantánea de hoy, o null si el elemento no está
 * @param elecciones  id del choque → 'mio' o 'suyo' (sin elegir, lo tuyo)
 * @returns {{resultado, choques: object[], absorbido: boolean}}
 *   Cada choque: {id, clase: 'celda'|'texto'|'fila'|'elemento', tabla, clave, columna, base, mio, suyo}; en una celda,
 *   las tres versiones son trozos de fila ({lat, lon}, {inicio, inicio_precision, inicio_aprox}…); en un texto, van en
 *   `trozos`, una terna por cada sitio en que chocan
 */
export function fusionar({ base: deBase, ahora: deAhora, conocidos = [], archivos = {} }, datos, elecciones = new Map()) {
  const [base, ahora] = [deBase, deAhora].map(i => conFormas(i, datos?.formas));
  const choques = [];
  const elegir = (choque, mio, suyo) => {
    choques.push(choque);
    return elecciones.get(choque.id) === 'suyo' ? suyo : mio;
  };
  if (!datos) {
    // Nuevo (aún no está en los datos), o borrado de ellos mientras lo cambiabas: se puede volver a poner, sin las
    // imágenes que se borraron con él (de aquí solo se tienen las que añadiste tú).
    const resultado = base ? elegir({ id: 'elemento', clase: 'elemento', tabla: 'elementos', base: '', mio: '', suyo: '' }, soloImagenes(ahora, archivos), null) : ahora;
    return { resultado, choques, absorbido: resultado === null };
  }
  const vistas = [base, ...conocidos.filter(Boolean).map(i => conFormas(i, datos.formas))]; // lo que se sabe de este dispositivo; la primera, de donde salió el cambio

  /** Una fila (un objeto de celdas) que está en los dos sitios. `deVistas`: la misma fila en cada versión vista. */
  const fusionarFila = (tabla, clave, deVistas, mia, suya, callada) => {
    const fila = {};
    const unidades = new Map();
    for (const c of new Set([...Object.keys(suya), ...Object.keys(mia)])) unidades.set(unidadDe(c), [...(unidades.get(unidadDe(c)) || []), c]);
    for (const [unidad, columnas] of unidades) {
      if (unidad === 'por_traducir') { fila[unidad] = fusionarMarcas(deVistas, mia, suya); continue; }
      const parte = f => Object.fromEntries(columnas.map(c => [c, f?.[c] || '']));
      const junto = f => columnas.map(c => f?.[c] || '').join('\n');
      const [mio, suyo, vistos] = [junto(mia), junto(suya), deVistas.map(junto)];
      let gana;
      if (mio === suyo || vistos.includes(suyo)) gana = parte(mia);
      else if (mio === vistos[0]) gana = parte(suya);
      else if (callada || SIN_PREGUNTAR.has(unidad)) gana = parte(mia);
      else {
        const base = { id: `${tabla}|${clave}|${unidad}`, tabla, clave, columna: unidad };
        const esPagina = unidad.startsWith('texto:');
        if (esPagina) {
          // Dos cambios en párrafos distintos de un texto caben los dos; solo se elige en los párrafos que chocan.
          const texto = fusionarTextos(vistos.filter(Boolean).pop() || '', mio, suyo);
          const con = quien => ({ [unidad]: normal(texto[quien]) });
          gana = texto.choques.length ? elegir({ ...base, clase: 'texto', trozos: texto.choques }, con('mio'), con('suyo')) : con('mio');
        } else gana = elegir({ ...base, clase: 'celda', base: parte(deVistas[0]), mio: parte(mia), suyo: parte(suya) }, parte(mia), parte(suya));
      }
      for (const [c, valor] of Object.entries(gana)) if (valor) fila[c] = valor;
    }
    return fila;
  };

  /** Una tabla por su clave: Map clave → fila. `callada`: sin preguntar nunca (gana lo tuyo). */
  const fusionarTabla = (tabla, deVistas, mias, suyas, callada = false) => {
    const contenido = f => f && firma(Object.fromEntries(Object.entries(f).filter(([c]) => !SIN_PREGUNTAR.has(c))));
    const salida = new Map();
    for (const clave of new Set([...suyas.keys(), ...mias.keys()])) {
      const [mia, suya] = [mias.get(clave), suyas.get(clave)];
      const antes = deVistas.map(v => v.get(clave));
      if (mia && suya) { salida.set(clave, fusionarFila(tabla, clave, antes, mia, suya, callada)); continue; }
      // Solo está en un sitio: o es nueva ahí, o la ha quitado el otro. Si la quitó uno y el otro no la había tocado,
      // se va; si la había cambiado, se pregunta (o, sin preguntar, manda lo que diga la de los datos).
      const nueva = mia ? !antes[0] : !antes.some(Boolean);
      const sinTocar = mia ? contenido(antes[0]) === contenido(mia) : antes.some(f => contenido(f) === contenido(suya));
      const queda = nueva || (!sinTocar && (callada ? Boolean(suya)
        : elegir({ id: `${tabla}|${clave}`, clase: 'fila', tabla, clave, base: antes[0] || null, mio: mia || null, suyo: suya || null }, Boolean(mia), Boolean(suya))));
      if (queda) salida.set(clave, mia || suya);
    }
    return salida;
  };

  const resultado = { fila: { ...fusionarFila('elementos', '', vistas.map(v => v?.fila), ahora.fila, datos.fila), id: datos.fila.id }, textos: {} };
  // Las notas de sus relaciones también son textos del elemento: cuentan para saber si lo tuyo ya está traducido.
  resultado.fila.por_traducir = fusionarMarcas(vistas.map(filaConNotas), filaConNotas(ahora), filaConNotas(datos));

  const paneles = [...fusionarTabla('paneles', vistas.map(panelesDe), panelesDe(ahora), panelesDe(datos)).values()];
  const enDatos = new Set(datos.paneles.map(p => p.panel_id));
  // Si dos quedan con el mismo número (uno añadido aquí y otro allí), primero el de los datos, y se numeran otra vez.
  paneles.sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0) || enDatos.has(b.panel_id) - enDatos.has(a.panel_id));
  if (new Set(paneles.map(p => p.orden)).size < paneles.length) paneles.forEach((p, k) => { p.orden = String(k + 1); });
  resultado.paneles = paneles.map(p => Object.fromEntries(Object.entries(p).filter(([c]) => !c.startsWith('texto:'))));
  for (const p of paneles) for (const [c, t] of Object.entries(p)) if (c.startsWith('texto:')) resultado.textos[`${p.panel_id}.${c.slice(6)}`] = t;

  const porClave = (clave, filas) => new Map((filas || []).map(f => [clave(f), f]));
  for (const [tabla, clave] of [['relaciones', claveRelacion], ['imagenes', f => f.archivo]]) {
    resultado[tabla] = [...fusionarTabla(tabla, vistas.map(v => porClave(clave, v?.[tabla])), porClave(clave, ahora[tabla]), porClave(clave, datos[tabla]), true).values()];
  }
  resultado.formas = [...fusionarTabla('formas', vistas.map(v => porClave(f => f.id, v?.formas)), porClave(f => f.id, ahora.formas), porClave(f => f.id, datos.formas)).values()];
  resultado.fuentes = fusionarFuentes(vistas.map(v => v?.fuentes || []), ahora.fuentes, datos.fuentes);
  return { resultado, choques, absorbido: iguales(resultado, datos) };
}

/** Una instantánea sin las imágenes que no están en `archivos`, ni en su lista ni en sus textos. */
function soloImagenes(inst, archivos) {
  const faltan = new Set(inst.imagenes.map(i => i.archivo).filter(a => !archivos[a]));
  if (!faltan.size) return inst;
  const textos = Object.fromEntries(Object.entries(inst.textos).map(([k, t]) => [k, quitarImagenes(t, faltan)]));
  return { ...inst, textos, imagenes: inst.imagenes.filter(i => !faltan.has(i.archivo)) };
}

/** Un texto sin las imágenes (![pie](ruta)) de esas rutas. */
export const quitarImagenes = (texto, rutas) => normal(texto.replace(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)[ \t]*/g, (todo, ruta) => (rutas.has(ruta) ? '' : todo)).replace(/\n{3,}/g, '\n\n'));

/**
 * Las fuentes no tienen id (solo su posición), así que se juntan por su
 * contenido: la lista de los datos, sin las que quitaste y con las que añadiste
 * al final. No se pregunta nunca; como mucho, sobra una.
 */
function fusionarFuentes(vistas, mias, suyas) {
  const contenido = f => firma(sinColumna('orden', f));
  const igual = (a, b) => a.map(contenido).join('\n') === b.map(contenido).join('\n');
  if (vistas.some(v => igual(v, suyas))) return igual(mias, suyas) ? suyas : mias;
  if (igual(mias, vistas[0]) || igual(mias, suyas)) return suyas;
  const [antes, ahora, datos] = [vistas[0], mias, suyas].map(l => new Set(l.map(contenido)));
  const quedan = suyas.filter(f => !antes.has(contenido(f)) || ahora.has(contenido(f)));
  const nuevas = mias.filter(f => !antes.has(contenido(f)) && !datos.has(contenido(f)));
  return [...quedan, ...nuevas].map((f, k) => ({ ...f, orden: String(k + 1) }));
}

// ── De una instantánea a otra: las filas de un paquete ──────────────────────

/**
 * Las filas (alta, cambio o baja), los textos, las imágenes nuevas y las
 * formas que llevan un elemento de `antes` (null si no está) a `ahora`.
 * @returns {{tablas: Map<string, object[]>, textos: Map<string, string>, imagenes: string[], formas: object[]}}
 */
export function filasEntre(id, antes, ahora) {
  const tablas = new Map();
  const comparar = (tabla, viejas, nuevas) => {
    const columnas = TABLAS[tabla].clave;
    const clave = f => columnas.map(c => f[c] || '').join('|');
    const [deAntes, deAhora] = [viejas, nuevas].map(l => new Map(l.map(f => [clave(f), f])));
    const soloClave = f => Object.fromEntries(columnas.map(c => [c, f[c] || '']));
    const filas = [];
    for (const [k, f] of deAntes) if (!deAhora.has(k)) filas.push({ accion: 'baja', ...soloClave(f) });
    for (const [k, f] of deAhora) {
      const vieja = deAntes.get(k);
      if (!vieja) { filas.push({ accion: 'alta', ...limpia(f) }); continue; }
      const cambio = {};
      for (const c of new Set([...Object.keys(vieja), ...Object.keys(f)])) {
        if (!columnas.includes(c) && (vieja[c] || '') !== (f[c] || '')) cambio[c] = f[c] || '-'; // un «-» vacía la celda
      }
      if (Object.keys(cambio).length) filas.push({ accion: 'cambio', ...soloClave(f), ...cambio });
    }
    if (filas.length) tablas.set(tabla, filas);
  };
  const con = filas => (filas || []).map(f => ({ elemento_id: id, ...f }));
  comparar('elementos', antes ? [antes.fila] : [], [{ ...ahora.fila, id }]);
  comparar('paneles', con(antes?.paneles), con(ahora.paneles));
  comparar('relaciones', antes?.relaciones || [], ahora.relaciones);
  comparar('fuentes', con(antes?.fuentes), con(ahora.fuentes));
  comparar('imagenes', con(antes?.imagenes), con(ahora.imagenes));

  const textos = new Map();
  for (const [clave, texto] of Object.entries(ahora.textos)) {
    if (normal(texto) && normal(texto) !== normal(antes?.textos[clave])) textos.set(`textos/${id}/${clave}.md`, `${normal(texto)}\n`);
  }
  const imagenes = (tablas.get('imagenes') || []).filter(f => f.accion === 'alta').map(f => f.archivo);
  return { tablas, textos, imagenes, formas: rasgosEntre(id, antes?.formas, ahora.formas) };
}

/**
 * Deja un elemento como en `ahora` en unos datos en memoria. Devuelve lo que ha hecho falta (como filasEntre).
 * `juntos`: las ids de los que se ponen con él, que pueden no estar todavía.
 */
async function poner(datos, id, ahora, idiomas, archivos = {}, juntos = []) {
  const partes = filasEntre(id, await instantanea(datos, id, idiomas), ahora);
  const existen = new Set((await datos.cargarTabla('elementos')).filas.map(f => f.id).concat(id, ...juntos));
  const relaciones = partes.tablas.get('relaciones');
  if (relaciones) {
    // Una relación con un elemento que no está (otro nuevo de aquí que se quitó) no se puede poner.
    const posibles = relaciones.filter(r => r.accion !== 'alta' || (existen.has(r.origen) && existen.has(r.destino)));
    if (posibles.length) partes.tablas.set('relaciones', posibles); else partes.tablas.delete('relaciones');
  }
  for (const [tabla, filas] of partes.tablas) await datos.filas(tabla, columnasDe(filas), filas);
  for (const [ruta, texto] of partes.textos) datos.archivos.set(`contenido/${ruta}`, texto);
  for (const ruta of partes.imagenes) if (archivos[ruta]) datos.archivos.set(`contenido/${ruta}`, archivos[ruta]);
  await datos.rasgos('geometrias', partes.formas);
  return partes;
}

const columnasDe = filas => [...new Set(filas.flatMap(f => Object.keys(f)))].filter(c => c !== 'accion');
/** Los cambios en el orden en que se empezaron, con los elementos nuevos primero (otros pueden relacionarse con ellos). */
const enOrden = cambios => [...cambios].sort((a, b) => Boolean(a.base) - Boolean(b.base) || a.creado - b.creado);
/** Un cambio con las versiones suyas que ya han salido de este dispositivo: las descargadas y la que se subió. */
export const conSalidas = c => ({ ...c, conocidos: [...(c.exportados || []), ...(c.enviado ? [c.enviado.ahora] : [])] });

// ── La capa: los datos con tus cambios por encima ───────────────────────────

/**
 * Los datos de `fuente` con los cambios de este dispositivo.
 * @returns {Promise<{fuente, estados: Map<string, {datos, resultado, choques, absorbido}>}>}
 *   `estados`: de cada elemento cambiado, cómo está en los datos (sin tu
 *   cambio), cómo queda y qué hay que decidir.
 */
export async function aplicarCapa(fuente, cambios, idiomas) {
  const estados = new Map();
  if (!cambios.length) return { fuente, estados };
  const datos = new Aplicacion(fuente);
  for (const c of enOrden(cambios)) {
    const deHoy = await instantanea(datos, c.id, idiomas);
    const estado = fusionar(conSalidas(c), deHoy);
    estados.set(c.id, { ...estado, datos: deHoy });
    if (!estado.absorbido) await poner(datos, c.id, estado.resultado, idiomas, c.archivos, cambios.map(x => x.id));
  }
  return { fuente: new FuenteSuperpuesta(fuente, datos.resultado(), datos.borrados), estados };
}

/**
 * Pone un cambio al día con los datos de hoy, si no hay nada que decidir: los
 * datos de hoy pasan a ser su `base`. null si los datos ya lo tienen (o ya no
 * cambia nada): sobra. El mismo cambio, si no hay nada que tocar.
 */
export function asentar(cambio, estado) {
  if (estado.absorbido) return null;
  if (estado.choques.length || iguales(estado.datos, cambio.base)) return cambio;
  const alDia = { ...cambio, base: estado.datos, ahora: estado.resultado };
  // Lo que se subió ya está en los datos: deja de esperar a la GitHub Action.
  if (cambio.enviado && fusionar(cambio.enviado, estado.datos).absorbido) delete alDia.enviado;
  return alDia;
}

/** Los datos tal como quedarán cuando la GitHub Action aplique lo que ya se subió desde aquí (una Aplicacion). */
async function conLoEnviado(fuente, cambios, idiomas) {
  const datos = new Aplicacion(fuente);
  for (const c of enOrden(cambios)) {
    if (!c.enviado) continue;
    const { resultado } = fusionar(c.enviado, await instantanea(datos, c.id, idiomas));
    if (resultado) await poner(datos, c.id, resultado, idiomas, c.archivos, cambios.filter(x => x.enviado).map(x => x.id));
  }
  return datos;
}

/** Lo mismo, como fuente de datos. */
export async function fuenteConLoEnviado(fuente, cambios, idiomas) {
  const datos = await conLoEnviado(fuente, cambios, idiomas);
  return new FuenteSuperpuesta(fuente, datos.resultado(), datos.borrados);
}

// ── Paquetes ────────────────────────────────────────────────────────────────

const dosCifras = n => String(n).padStart(2, '0');
const hoy = d => `${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())}`;

/**
 * Nombre de un paquete: la fecha delante (la Action los aplica por orden de
 * nombre y así lo mantiene en el informe), el tema y la hora, para que dos del
 * mismo día no se pisen el informe.
 */
const nombrePaquete = (tema, d) => `${hoy(d)}_${tema}_${dosCifras(d.getHours())}${dosCifras(d.getMinutes())}${dosCifras(d.getSeconds())}.zip`;

/** paquete.csv. `descripciones`: {es, en…}; la de `idioma` va también sin idioma, que es donde la busca la GitHub Action. */
const cabecera = (descripciones, idioma, esquema, ahora) => filasACsv(['clave', 'valor'], [
  { clave: 'descripcion', valor: descripciones[idioma] }, ...Object.entries(descripciones).map(([i, valor]) => ({ clave: `descripcion_${i}`, valor })),
  { clave: 'fecha', valor: hoy(ahora) },
  { clave: 'idioma_origen', valor: idioma }, { clave: 'esquema', valor: esquema },
]);

/**
 * El paquete con los cambios de los elementos `ids` (todos, sin decir cuáles),
 * sobre los datos tal como quedarán cuando se aplique lo que ya se subió (en
 * una copia para otro dispositivo, `conCambios`, sobre los de hoy). Se llevan
 * también los elementos nuevos con los que se relacionan, que si no el paquete
 * se rechazaría.
 *
 * @param {object} p
 * @param p.idiomas      códigos de los idiomas de los datos
 * @param p.idioma       el de la app
 * @param p.descripcion  función: (títulos, idioma) → texto
 * @param p.conCambios   añade cambios.json, para seguir con ellos en otro dispositivo (y la versión de la app)
 * @returns {Promise<{ids: string[], nombre, descripcion, esquema, archivos: Map, quedan: Map}|null>}
 *   `quedan`: cómo queda cada elemento; null si no hay nada que mandar
 */
export async function empaquetar(fuente, cambios, { ids = null, idiomas, idioma, descripcion, conCambios = null, ahora = new Date() }) {
  const porId = new Map(cambios.map(c => [c.id, c]));
  const elegidos = new Set(ids || porId.keys());
  for (const id of elegidos) { // crece mientras se recorre
    for (const r of porId.get(id)?.ahora.relaciones || []) {
      for (const otro of [r.origen, r.destino]) if (porId.has(otro) && !porId.get(otro).base && !porId.get(otro).enviado) elegidos.add(otro);
    }
  }
  const datos = await conLoEnviado(fuente, conCambios ? [] : cambios, idiomas);

  const tablas = new Map(), archivos = new Map(), quedan = new Map(), formas = [];
  let esquema = ESQUEMA_BASICO;
  const pide = version => { esquema = Math.max(esquema, version); };
  for (const c of enOrden(cambios).filter(x => elegidos.has(x.id))) {
    const { resultado, absorbido } = fusionar(conSalidas(c), await instantanea(datos, c.id, idiomas));
    if (absorbido) continue;
    const partes = await poner(datos, c.id, resultado, idiomas, c.archivos, elegidos);
    for (const [tabla, filas] of partes.tablas) tablas.set(tabla, [...(tablas.get(tabla) || []), ...filas]);
    for (const [ruta, texto] of partes.textos) {
      archivos.set(ruta, texto);
      if (/^:::nota[ \t]*$/m.test(texto) && !ruta.endsWith(`.${resultado.fila.idioma_origen}.md`)) pide(ESQUEMA_POR_TRADUCIR); // antes, las notas solo iban en el idioma de origen
    }
    formas.push(...partes.formas);
    if (partes.formas.length) pide(resultado.formas.some(esDeEsquema13) ? ESQUEMA_RUTAS : ESQUEMA_FORMAS);
    for (const ruta of partes.imagenes) if (c.archivos?.[ruta]) archivos.set(ruta, new Uint8Array(await c.archivos[ruta].arrayBuffer()));
    quedan.set(c.id, resultado);
  }
  if (!tablas.size && !archivos.size && !formas.length) return null;
  if ([...tablas.values()].flat().some(f => f.por_traducir || f.origen === 'retocado')) pide(ESQUEMA_POR_TRADUCIR);
  for (const [tabla, filas] of tablas) {
    if (columnasDe(filas).some(c => TABLAS[tabla].comunes?.some(x => c.startsWith(`${x}_`)))) pide(ESQUEMA_POR_IDIOMAS);
  }
  const titulosEn = i => [...quedan].map(([id, { fila }]) => fila[`titulo_${i}`] || tituloDe(fila, idiomas) || id);
  const textos = Object.fromEntries([...new Set([idioma, ...idiomas])].map(i => [i, descripcion(titulosEn(i), i)]));
  const salida = new Map([['paquete.csv', cabecera(textos, idioma, String(esquema), ahora)]]);
  for (const [tabla, filas] of tablas) salida.set(`${tabla}.csv`, filasACsv(['accion', ...columnasDe(filas)], filas));
  if (formas.length) salida.set('geometrias.geojson', comoGeoJson(formas));
  for (const [ruta, contenido] of archivos) salida.set(ruta, contenido);
  if (conCambios) {
    salida.set(ARCHIVO_CAMBIOS, `${JSON.stringify({
      formato: 1, ...conCambios, fecha: ahora.toISOString(),
      cambios: enOrden(cambios).filter(c => quedan.has(c.id)).map(({ id, base, ahora: tuyo, creado, cambiado }) => ({ id, base, ahora: tuyo, creado, cambiado })),
    })}\n`);
  }
  return { ids: [...quedan.keys()], nombre: nombrePaquete(quedan.size === 1 ? [...quedan.keys()][0] : 'cambios', ahora), descripcion: textos[idioma], esquema, archivos: salida, quedan };
}

const tituloDe = (fila, idiomas) => idiomas.map(i => fila[`titulo_${i}`]).find(Boolean);

/** El paquete que borra un elemento de los datos (se lleva sus paneles, textos, formas, fuentes y lo demás). `descripciones`: {es, en…}. */
export function paqueteBaja(id, { idioma, descripciones, ahora = new Date() }) {
  const archivos = new Map([
    ['paquete.csv', cabecera(descripciones, idioma, String(ESQUEMA_BASICO), ahora)],
    ['elementos.csv', filasACsv(['accion', 'id'], [{ accion: 'baja', id }])],
  ]);
  return { id, nombre: nombrePaquete(id, ahora), descripcion: descripciones[idioma], archivos };
}

/**
 * Los cambios que trae un paquete descargado de la app en otro dispositivo
 * (los archivos de su .zip), o null si es un paquete cualquiera.
 */
export function leerCambios(archivos) {
  const contenido = archivos.get(ARCHIVO_CAMBIOS);
  if (!contenido) return null;
  const { formato, cambios } = JSON.parse(new TextDecoder().decode(contenido));
  if (!(formato <= 1) || !Array.isArray(cambios)) throw new Error('cambios.json: formato desconocido (¿de una versión más nueva de la app?)');
  return cambios.map(({ id, base, ahora, creado, cambiado }) => ({
    id, base, ahora, creado, cambiado,
    archivos: Object.fromEntries((ahora?.imagenes || []).filter(i => archivos.has(i.archivo)).map(i => [i.archivo, new Blob([archivos.get(i.archivo)])])),
  }));
}
