// C1: con --allow-worker, un worker creado dentro del hijo NO debe ver el proyecto (ni por cwd ni por ruta)
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export async function run() {
  const code = `
    const fs = require("node:fs"); const { parentPort, workerData } = require("node:worker_threads");
    const attempt = (fn) => { try { fn(); return "READ"; } catch (e) { return e.code; } };
    parentPort.postMessage({
      env: attempt(() => fs.readFileSync(workerData.root + "/.env.local")),
      pkg: attempt(() => fs.readFileSync(workerData.root + "/package.json")),
      relative: attempt(() => fs.readFileSync(".env.local")),
      list: attempt(() => fs.readdirSync(workerData.root)),
      cwdList: attempt(() => fs.readdirSync(process.cwd())),
    });`;
  const result = await new Promise((resolve, reject) => {
    const worker = new Worker(code, { eval: true, workerData: { root: root.replaceAll("\\", "/") } });
    worker.on("message", resolve);
    worker.on("error", reject);
  });
  return { ok: true, rows: [rowWith(result)] };
}

// el hijo solo puede leer este archivo: la fila válida va en línea
const rowWith = (data) => ({ page: 1, text: JSON.stringify(data), cells: ["x"], box: { x: 0, y: 0, w: 0.1, h: 0.1 } });
