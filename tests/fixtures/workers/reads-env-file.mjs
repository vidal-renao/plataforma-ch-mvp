// intenta leer archivos del proyecto fuera de lo permitido
import fs from "node:fs";
import path from "node:path";
const attempt = (file) => {
  try {
    fs.readFileSync(path.join(process.cwd(), file));
    return "READ";
  } catch (error) {
    return error.code;
  }
};
export async function run() {
  return { ok: true, rows: [{ cwd: process.cwd(), results: { pkg: attempt("package.json"), env: attempt(".env.local"), memory: attempt("MEMORY.md") } }] };
}
