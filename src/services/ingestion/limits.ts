/** Límites de tamaño compartidos por el servidor y el formulario (sin dependencias de servidor). */
export const MAX_BYTES = 20 * 1024 * 1024;
/**
 * El análisis previo (sin guardar nada) sigue recibiendo el archivo en el cuerpo: tope por debajo de los 4,5 MB de
 * Vercel (decisión del propietario, 2026-12-05). Por encima, se rellena a mano.
 */
export const ANALYZE_MAX_BYTES = 4 * 1024 * 1024;
