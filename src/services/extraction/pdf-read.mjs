/**
 * Lectura de un PDF dentro del subproceso efímero (ver `pdf-text.ts` y `pdf-child.mjs`, que fijan los límites).
 * Recibe los bytes y devuelve filas de texto con su posición, o la categoría del fallo. No necesita red ni entorno
 * y no escribe en consola.
 * JavaScript plano a propósito: Node lo ejecuta igual con `next dev`, `next start` y Vitest, sin empaquetar.
 */

const MAX_PAGES = 10;
const MAX_ITEMS = 5_000;
const MAX_ITEM_TEXT = 200;
const MAX_ROW_TEXT = 400;
/** Presupuesto de lectura entre bloques; el corte duro lo pone quien lanza el worker. */
const MAX_MS = 8_000;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

class TooSlow extends Error {}

/** Agrupa por línea base; un hueco mayor que ~1,5 caracteres separa columnas. */
function toRows(items, page, width, height) {
  const groups = [];
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const last = groups.at(-1);
    if (last && Math.abs(item.y - last[0].y) <= item.height / 2) last.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => {
    group.sort((a, b) => a.x - b.x);
    const cells = [];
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
    const y = clamp((group[0].y - size) / height, 0, 0.999);
    return {
      page,
      text: cells.join(" ").slice(0, MAX_ROW_TEXT),
      cells: cells.map((c) => c.slice(0, MAX_ROW_TEXT)),
      box: { x, y, w: clamp((right - left) / width, 0.001, 1 - x), h: clamp((size * 1.3) / height, 0.001, 1 - y) },
    };
  });
}

async function read(bytes, pdfjsUrl) {
  const pdfjs = await import(pdfjsUrl);
  const task = pdfjs.getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false, isEvalSupported: false, verbosity: 0 });
  const deadline = Date.now() + MAX_MS;
  try {
    const pdf = await task.promise;
    const rows = [];
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES); number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      // por bloques, para dejar de leer al llegar al tope en vez de materializar toda la página
      const reader = page.streamTextContent().getReader();
      const content = [];
      while (content.length < MAX_ITEMS) {
        if (Date.now() > deadline) throw new TooSlow();
        const { done, value } = await reader.read();
        if (done) break;
        content.push(...value.items);
      }
      if (content.length >= MAX_ITEMS) await reader.cancel(new Error("enough text")).catch(() => {});
      const items = content.slice(0, MAX_ITEMS).flatMap((item) => {
        if (typeof item.str !== "string" || !item.str.trim()) return [];
        const [, , , , e, f] = item.transform;
        const [x, y] = viewport.convertToViewportPoint(e, f);
        return [{ text: item.str.trim().slice(0, MAX_ITEM_TEXT), x, y, width: item.width, height: item.height || 10 }];
      });
      rows.push(...toRows(items, number, viewport.width, viewport.height));
    }
    return rows;
  } finally {
    await task.destroy();
  }
}

/** @returns {Promise<{ ok: true, rows: unknown[] } | { ok: false, kind: string }>} */
export async function run(bytes, { pdfjsUrl }) {
  // la librería no debe pedir nada: se anula `fetch` (precaución; la red solo la impide el aislamiento del proceso)
  globalThis.fetch = () => {
    throw new Error("network is disabled");
  };
  // sin la librería (paquete incompleto) no es un fallo del documento
  try {
    await import(pdfjsUrl);
  } catch {
    return { ok: false, kind: "unavailable" };
  }
  try {
    return { ok: true, rows: await read(bytes, pdfjsUrl) };
  } catch (error) {
    // solo la categoría: el mensaje original puede citar el contenido
    const kind =
      error instanceof TooSlow
        ? "timeout"
        : error?.name === "PasswordException"
          ? "encrypted"
          : error instanceof RangeError && /allocation/i.test(error.message)
            ? "memory"
            : "invalid";
    return { ok: false, kind };
  }
}
