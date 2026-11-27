/** Color por estado. El texto siempre acompaña al color. Verde = confirmado, no un derecho. */
const TONES: Record<string, string> = {
  confirmed: "badge-ok",
  proposed: "badge-warn",
  pending: "badge-warn",
  self_declared: "badge-neutral",
  document_backed: "badge-info",
  officially_verified: "badge-ok",
  rejected: "badge-bad",
  ORIENTACION: "badge-info",
  ORIENTACION_CONDICIONADA: "badge-info",
  PENDIENTE_VERIFICACION: "badge-warn",
  INDETERMINADO: "badge-neutral",
};

export function StatusBadge({ status, label }: { status: string; label: string }) {
  return <span className={`badge ${TONES[status] ?? "badge-neutral"}`}>{label}</span>;
}
