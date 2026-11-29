import { parentPort, workerData } from "node:worker_threads";
parentPort.postMessage({ ok: true, rows: [{ env: Object.keys(process.env), bytes: workerData.bytes.length }] });
