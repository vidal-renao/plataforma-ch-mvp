/**
 * Gate 1 (revisión Opus B2): limpieza de objetos subidos a Storage y nunca registrados (subida abandonada, intento
 * fallido o abuso). La invoca a diario un cron de Vercel (`vercel.json`) con `Authorization: Bearer <CRON_SECRET>`.
 * Un objeto que se registre justo mientras se borra queda como documento sin archivo (se confirma como
 * `self_declared`): carrera aceptada, el plazo es de 24 h.
 */
import { timingSafeEqual } from "node:crypto";

export { cronConfigError } from "@/lib/cron-config";

/** Más que la vida de una URL de subida firmada (2 h): una subida en curso nunca es huérfana. */
export const ORPHAN_MAX_AGE_S = 86_400;
const BATCH = 100;

export function cronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function cleanupOrphans(deps: {
  list: (olderThanS: number, limit: number) => Promise<string[]>;
  /** Devuelve cuántos borró de verdad. */
  remove: (paths: string[]) => Promise<number>;
  maxBatches?: number;
}): Promise<number> {
  let removed = 0;
  for (let batch = 0; batch < (deps.maxBatches ?? 50); batch++) {
    const paths = await deps.list(ORPHAN_MAX_AGE_S, BATCH);
    if (paths.length === 0) break;
    const done = await deps.remove(paths);
    removed += done;
    // revisión Opus B3: un lote que no borra nada se repetiría igual
    if (done === 0 || paths.length < BATCH) break;
  }
  return removed;
}
