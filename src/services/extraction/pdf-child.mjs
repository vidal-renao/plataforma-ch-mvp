/**
 * Arranque FIJO del subproceso efímero que lee un PDF (uno por lectura; ver `pdf-text.ts`). Arranca el vigilante,
 * recibe los bytes por IPC, ejecuta la tarea y responde con un único mensaje. Cualquier fallo no controlado se
 * comunica como categoría genérica y sin mensaje: el texto original podría citar el documento.
 * argv: tarea, crecimiento máximo de RSS (MB), plazo duro (ms), URL de pdf.mjs.
 */
import { Worker } from "node:worker_threads";
import { pathToFileURL } from "node:url";

const [, , task, maxRssGrowthMb, hardDeadlineMs, pdfjsUrl] = process.argv;

const reply = (message) => process.send(message, () => process.exit(0));
const fail = () => {
  try {
    process.send({ ok: false, kind: "failed" }, () => process.exit(2));
  } catch {
    process.exit(2);
  }
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);

new Worker(new URL("./pdf-watchdog.mjs", import.meta.url), {
  workerData: { maxRssGrowthMb: Number(maxRssGrowthMb), hardDeadlineMs: Number(hardDeadlineMs) },
});

// el padre distingue "no llegó a arrancar" (configuración, 503) de un fallo de la lectura (422)
process.send({ ready: true });

process.once("message", async ({ bytes }) => {
  let run;
  try {
    ({ run } = await import(pathToFileURL(task).href));
  } catch {
    return reply({ ok: false, kind: "unavailable" });
  }
  try {
    reply(await run(bytes, { pdfjsUrl }));
  } catch {
    fail();
  }
});
