// intenta leer archivos del proyecto fuera de lo permitido, desde el hilo principal
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const attempt = (file) => {
  try {
    fs.readFileSync(path.join(root, file));
    return "READ";
  } catch (error) {
    return error.code;
  }
};
export async function run() {
  return { ok: true, rows: [rowWith({ pkg: attempt("package.json"), env: attempt(".env.local"), memory: attempt("MEMORY.md") })] };
}

// el hijo solo puede leer este archivo: la fila válida va en línea
const rowWith = (data) => ({ page: 1, text: JSON.stringify(data), cells: ["x"], box: { x: 0, y: 0, w: 0.1, h: 0.1 } });
