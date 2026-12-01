/**
 * Vigilante del subproceso de lectura (hilo propio: un bucle síncrono o una reserva de memoria del hilo principal
 * no lo detienen). Cada 50 ms mide el RSS del proceso; si crece más de lo permitido o se agota el plazo duro, deja
 * una marca en la tubería 3 y se mata con SIGKILL. La marca es lo que permite al padre distinguir este corte de un
 * fallo cualquiera (en Windows `SIGKILL` llega como código 1 sin señal, igual que una excepción no capturada).
 */
import { writeSync } from "node:fs";
import { workerData } from "node:worker_threads";

const { maxRssGrowthMb, hardDeadlineMs } = workerData;
const baseline = process.memoryUsage.rss();
const started = Date.now();

setInterval(() => {
  const memory = process.memoryUsage.rss() - baseline > maxRssGrowthMb * 1024 * 1024;
  if (!memory && Date.now() - started <= hardDeadlineMs) return;
  try {
    writeSync(3, memory ? "M" : "T");
  } catch {
    // sin tubería no hay marca: el padre lo tratará como fallo
  }
  process.kill(process.pid, "SIGKILL");
}, 50);
