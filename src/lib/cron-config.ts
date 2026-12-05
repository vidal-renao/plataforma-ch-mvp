/** Sin dependencias de Node: lo importa `instrumentation.ts`, que también se compila para el runtime edge. */
/** Fuera de `next dev` (previews incluidas, como el resto de la configuración de Gate 1) hace falta el secreto. */
export function cronConfigError(env: { VERCEL_ENV?: string; NODE_ENV?: string; CRON_SECRET?: string }): string | null {
  if (!env.VERCEL_ENV && env.NODE_ENV !== "production") return null;
  if (!env.CRON_SECRET || env.CRON_SECRET.length < 16) return "CRON_SECRET (>= 16 characters) is required outside local development";
  return null;
}
