/**
 * Lector de CSV según la norma RFC 4180, que es la que sigue el esquema de
 * datos: comas como separador, campos entre comillas dobles cuando contienen
 * comas, comillas o saltos de línea, y comillas dobladas ("") dentro de ellos.
 */

/**
 * Convierte el texto de un CSV en una lista de filas (listas de cadenas).
 * Acepta saltos de línea LF y CRLF y quita la marca BOM del principio.
 */
export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        // Una comilla doblada es una comilla literal; una sola cierra el campo.
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"' && field === '') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += c;
    }
  }
  // Última fila, si el archivo no acaba en salto de línea.
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  // Las filas totalmente vacías (líneas en blanco) no cuentan.
  return rows.filter(r => !(r.length === 1 && r[0] === ''));
}

/**
 * Convierte un CSV con cabecera en una lista de objetos {columna: valor}.
 * Los valores se recortan y cada objeto guarda en `_fila` su número de línea
 * en el archivo (la cabecera es la 1), para poder señalar errores.
 */
export function csvToObjects(text) {
  const [header = [], ...body] = parseCsv(text);
  const columns = header.map(h => h.trim());
  return body.map((cells, index) => {
    const obj = { _fila: index + 2 };
    columns.forEach((col, i) => { obj[col] = (cells[i] ?? '').trim(); });
    return obj;
  });
}

/** Escribe un CSV: una cabecera y filas (objetos {columna: valor}), con comillas solo donde hacen falta. */
export function filasACsv(cabecera, filas) {
  const campo = valor => {
    const texto = String(valor ?? '');
    return /[",\r\n]|^\s|\s$/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
  };
  return [cabecera, ...filas.map(f => cabecera.map(c => f[c] ?? ''))].map(fila => fila.map(campo).join(',')).join('\n') + '\n';
}
