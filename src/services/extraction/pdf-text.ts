/**
 * Texto de un PDF con su posición, usando pdf.js en Node. Sin red: recibe los bytes y no se configura
 * ninguna URL de fuentes ni de mapas de caracteres. Un PDF escaneado (solo imagen) no produce filas.
 */
export interface TextRow {
  page: number;
  /** Fila completa de izquierda a derecha. */
  text: string;
  /** Trozos separados por huecos de columna. */
  cells: string[];
  /** Normalizada 0..1, origen arriba a la izquierda. */
  box: { x: number; y: number; w: number; h: number };
}

const MAX_PAGES = 10;
const MAX_ITEMS = 5_000;
const MAX_ITEM_TEXT = 200;
const MAX_ROW_TEXT = 400;
/** Presupuesto de lectura: se comprueba entre bloques; al agotarse el documento se trata como ilegible. */
const MAX_MS = 5_000;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

interface TextItem {
  str?: string;
  transform: number[];
  width: number;
  height: number;
}

interface Item {
  text: string;
  x: number;
  /** Línea base en coordenadas de pantalla (crece hacia abajo). */
  y: number;
  width: number;
  height: number;
}

export async function readPdfRows(bytes: Uint8Array): Promise<TextRow[]> {
  // sin empaquetar: empaquetado, pdf.js no encuentra su worker (Node lo resuelve desde node_modules)
  const pdfjs: typeof import("pdfjs-dist/legacy/build/pdf.mjs") = await import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs");
  // copia: pdf.js se queda con el buffer
  const options = { data: Uint8Array.from(bytes), disableFontFace: true, useSystemFonts: false, isEvalSupported: false, verbosity: 0 };
  const task = pdfjs.getDocument(options);
  const deadline = Date.now() + MAX_MS;
  try {
    const pdf = await task.promise;
    const rows: TextRow[] = [];
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES); number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      // por bloques, para dejar de leer al llegar al tope en vez de materializar toda la página
      const reader = page.streamTextContent().getReader();
      const content: unknown[] = [];
      while (content.length < MAX_ITEMS) {
        if (Date.now() > deadline) throw new Error("pdf too slow to read");
        const { done, value } = await reader.read();
        if (done) break;
        content.push(...(value as { items: unknown[] }).items);
      }
      if (content.length >= MAX_ITEMS) await reader.cancel(new Error("enough text")).catch(() => {});
      const items: Item[] = (content.slice(0, MAX_ITEMS) as TextItem[]).flatMap((item) => {
        if (typeof item.str !== "string" || !item.str.trim()) return [];
        const [, , , , e, f] = item.transform as number[];
        const [x, y] = viewport.convertToViewportPoint(e!, f!) as [number, number];
        return [{ text: item.str.trim().slice(0, MAX_ITEM_TEXT), x, y, width: item.width, height: item.height || 10 }];
      });
      rows.push(...toRows(items, number, viewport.width, viewport.height));
    }
    return rows;
  } finally {
    await task.destroy();
  }
}

/** Agrupa por línea base; un hueco mayor que ~1,5 caracteres separa columnas. */
function toRows(items: Item[], page: number, width: number, height: number): TextRow[] {
  const groups: Item[][] = [];
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const last = groups.at(-1);
    if (last && Math.abs(item.y - last[0]!.y) <= item.height / 2) last.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => {
    group.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let end = -Infinity;
    for (const item of group) {
      if (item.x - end > item.height * 1.5) cells.push(item.text);
      else cells[cells.length - 1] += ` ${item.text}`;
      end = item.x + item.width;
    }
    const left = Math.min(...group.map((i) => i.x));
    const right = Math.max(...group.map((i) => i.x + i.width));
    const size = Math.max(...group.map((i) => i.height));
    const x = clamp(left / width, 0, 0.999);
    const y = clamp((group[0]!.y - size) / height, 0, 0.999);
    return {
      page,
      text: cells.join(" ").slice(0, MAX_ROW_TEXT),
      cells: cells.map((c) => c.slice(0, MAX_ROW_TEXT)),
      box: { x, y, w: clamp((right - left) / width, 0.001, 1 - x), h: clamp((size * 1.3) / height, 0.001, 1 - y) },
    };
  });
}
