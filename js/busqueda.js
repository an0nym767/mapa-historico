/**
 * Lo que hace el buscador sin tocar la página (buscador.js): comparar lo que se
 * escribe con los nombres, ordenar lo que se encuentra y entender un año.
 *
 * No cuentan los acentos, las mayúsculas ni los signos, y vale cualquiera de los
 * idiomas: «koln», «koeln» y «colonia» encuentran Köln. Cada palabra que se
 * escribe tiene que ser el principio de alguna del nombre («imp rom»), o lo
 * escrito, un trozo de él.
 */

import { SIEMPRE_ANTES, SIEMPRE_DESPUES } from './tiempo.js';

const SUELTAS = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', ł: 'l', þ: 'th', ı: 'i' };
const DIGRAFOS = { ä: 'ae', ö: 'oe', ü: 'ue' };

/** Un texto como se compara: en minúsculas, sin acentos y con las palabras separadas por un espacio. */
export const llano = texto => String(texto).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[ßæœøđðłþı]/g, c => SUELTAS[c])
  .replace(/['’ʼʿʾʻ`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Las formas en que se puede escribir un nombre: sin acentos y, si lleva diéresis, también a la alemana («koeln»). */
export function formasDe(nombre) {
  const una = llano(nombre), otra = /[äöü]/i.test(nombre) ? llano(nombre.normalize('NFC').toLowerCase().replace(/[äöü]/g, c => DIGRAFOS[c])) : una;
  return otra === una ? [una] : [una, otra];
}

/** Los nombres de algo ({es: 'Colonia', de: 'Köln'}; de un idioma puede haber varios, en una lista), listos para comparar: [[idioma, forma, nombre], …]. */
export const preparar = nombres => Object.entries(nombres).flatMap(([idioma, nombre]) => [nombre].flat().flatMap(uno => (uno ? formasDe(uno).map(forma => [idioma, forma, uno]) : [])));

/** Cómo casa un nombre con lo escrito: 0, es él; 1, empieza así; 2, sus palabras empiezan así; 3, lo lleva dentro; 9, nada. */
export function casa(forma, consulta, palabras = consulta.split(' ')) {
  if (forma === consulta) return 0;
  if (forma.startsWith(consulta)) return 1;
  const suyas = forma.split(' ');
  if (palabras.every(p => suyas.some(s => s.startsWith(p)))) return 2;
  return consulta.length > 2 && forma.includes(consulta) ? 3 : 9;
}

const SEGUIDOS = 1.01; // años: dos periodos con menos de esto en medio son uno

/** Los años en que hay algo, juntos los que van seguidos: [[desde, hasta], …]; ninguno, si es de siempre. */
export function juntar(tramos) {
  const salida = [];
  for (const [desde, hasta] of [...tramos].sort((a, b) => a[0] - b[0])) {
    const ultimo = salida.at(-1);
    if (ultimo && desde <= ultimo[1] + SEGUIDOS) ultimo[1] = Math.max(ultimo[1], hasta);
    else salida.push([desde, hasta]);
  }
  return salida.length === 1 && salida[0][0] <= SIEMPRE_ANTES && salida[0][1] >= SIEMPRE_DESPUES ? [] : salida;
}

/** Cuántos años hay de t al periodo más cercano (0, si cae en uno). Sin periodos, siempre. */
export function lejosDe(periodos, t) {
  if (!periodos?.length) return 0;
  return Math.min(...periodos.map(([desde, hasta]) => (t < desde ? desde - t : t >= hasta ? t - hasta + 1e-6 : 0)));
}

/** El año al que hay que ir desde t para ver algo de esos periodos: t, si ya se ve; si no, el más cercano, un poco dentro. */
export function anioCercano(periodos, t) {
  if (!periodos?.length || lejosDe(periodos, t) === 0) return t;
  const [desde, hasta] = periodos.reduce((a, b) => (lejosDe([b], t) < lejosDe([a], t) ? b : a)), dentro = Math.min(0.5, (hasta - desde) / 2);
  return t < desde ? desde + dentro : hasta - dentro;
}

/**
 * Lo que casa con lo escrito, en orden: primero lo que existe en el año t y,
 * después, lo más cercano en el tiempo; de lo que es de los mismos años, lo que
 * mejor casa y, a igualdad, lo más importante. Al final, lo que solo lleva lo
 * escrito dentro de una palabra.
 * @param {{formas: string[][], periodos: number[][], peso: number}[]} cosas  `formas`: de preparar()
 * @returns {{cosa: object, otro: string, lejos: number}[]}  `otro`: si ha casado un nombre que no es el del idioma pedido, cuál
 */
export function buscar(cosas, texto, t, idioma, cuantas = 80) {
  const consulta = llano(texto);
  if (!consulta) return [];
  const palabras = consulta.split(' '), halladas = [];
  for (const cosa of cosas) {
    // Manda el nombre que se lee, el del idioma de la app; los de los demás, si ese no casa (o solo por dentro).
    let mejor = 9, otro = '', nota = 9;
    for (const [codigo, forma, nombre] of cosa.formas) {
      const suya = casa(forma, consulta, palabras);
      if (codigo === idioma) nota = Math.min(nota, suya);
      else if (suya < mejor) [mejor, otro] = [suya, nombre];
    }
    if (nota > 2 && mejor < nota) nota = mejor; else otro = '';
    if (nota < 9) halladas.push({ cosa, otro, nota, lejos: lejosDe(cosa.periodos, t) });
  }
  // De lo que no existe ahora, a grandes rasgos: entre dos parecidos de lejos, manda la importancia.
  const tramo = ({ lejos }) => (lejos === 0 ? 0 : 1 + Math.floor(Math.log2(1 + lejos / 25)));
  const dentro = ({ nota }) => (nota > 2 ? 1 : 0);
  halladas.sort((a, b) => dentro(a) - dentro(b) || tramo(a) - tramo(b) || a.nota - b.nota || b.cosa.peso - a.cosa.peso || a.lejos - b.lejos || a.cosa.formas[0][1].localeCompare(b.cosa.formas[0][1]));
  return halladas.slice(0, cuantas);
}

const ANTES = ['ac', 'aec', 'ane', 'bc', 'bce', 'vchr', 'vuz', 'antes de cristo', 'before christ', 'vor christus'].map(x => x.replace(/ /g, ''));
const DESPUES = ['dc', 'ec', 'ad', 'ce', 'nchr', 'uz', 'despues de cristo', 'nach christus'].map(x => x.replace(/ /g, ''));

/**
 * Los años que puede querer decir lo escrito, si es un año: «476», el 476 y el
 * 476 a. C.; «1200 a. C.», «1200 v. Chr.» o «-1200», solo ese. Históricos (el 1
 * a. C. es el -1). Si no es un año, ninguno.
 */
export function aniosDe(texto) {
  const [, menos, cifras, resto] = /^\s*([-−–])?\s*(\d{1,3}(?:[.\s]\d{3})+|\d{1,6})(?!\d)\s*(.*)$/.exec(texto) || [];
  if (!cifras) return [];
  const n = Number(cifras.replace(/\D/g, '')), era = llano(resto).replace(/ /g, '');
  if (!n) return [];
  const [antes, despues] = [ANTES, DESPUES].map(lista => Boolean(era) && lista.some(x => x.startsWith(era)));
  if (era && !antes && !despues) return [];
  if (menos || (antes && !despues)) return [-n];
  return despues && !antes ? [n] : [n, -n];
}
