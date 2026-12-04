/** Al arrancar el servidor: en producción, sin la configuración de los límites de abuso no se sirve nada. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { abuseConfigError } = await import("./lib/abuse-config");
  const error = abuseConfigError(process.env);
  if (error) throw new Error(error);
}
