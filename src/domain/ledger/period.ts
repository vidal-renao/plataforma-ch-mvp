import { assertPeriod } from "../query";
import type { LedgerEntry } from "../schemas";

/** Rango inclusivo en fechas ISO (YYYY-MM-DD): se comparan como texto, sin zonas horarias. */
export interface Period {
  from: string;
  to: string;
}

export const intersects = (start: string, end: string, period: Period): boolean =>
  start <= period.to && end >= period.from;

export type PeriodEntry = LedgerEntry & { settled_outside_period: boolean; prorated: boolean };

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const round = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals;

/**
 * Parte de un apunte que cae en el periodo, por días naturales. Es una estimación aritmética, no una
 * regla jurídica. Redondea los acumulados, no los tramos: los tramos contiguos suman el original.
 */
function share(entry: LedgerEntry, period: Period) {
  const start = day(entry.accrual_start);
  const total = day(entry.accrual_end) - start + 1;
  const before = Math.max(0, day(period.from) - start);
  const through = Math.min(total, day(period.to) - start + 1);
  const part = (value: number, decimals: number) =>
    round(round((value * through) / total, decimals) - round((value * before) / total, decimals), decimals);
  return {
    quantity: part(entry.quantity, 4),
    amount_chf: entry.amount_chf === null ? null : part(entry.amount_chf, 2),
    prorated: through - before < total,
  };
}

/** EARS-FLT-002: filtra por devengo; la fecha de nómina solo se etiqueta, nunca selecciona. */
export function filterByAccrualPeriod(
  entries: readonly LedgerEntry[],
  period: Period,
  options: { prorate?: boolean } = {},
): PeriodEntry[] {
  assertPeriod(period);
  const unique = new Map(entries.map((e) => [e.id, e]));
  return [...unique.values()]
    .filter((e) => intersects(e.accrual_start, e.accrual_end, period))
    .map((e) => ({
      ...e,
      ...(options.prorate ? share(e, period) : { prorated: false }),
      settled_outside_period: e.settlement_date < period.from || e.settlement_date > period.to,
    }));
}
