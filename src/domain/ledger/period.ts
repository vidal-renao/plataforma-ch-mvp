import type { LedgerEntry } from "../schemas";

/** Rango inclusivo en fechas ISO (YYYY-MM-DD): se comparan como texto, sin zonas horarias. */
export interface Period {
  from: string;
  to: string;
}

export const intersects = (start: string, end: string, period: Period): boolean =>
  start <= period.to && end >= period.from;

export type PeriodEntry = LedgerEntry & { settled_outside_period: boolean };

/** EARS-FLT-002: filtra por devengo; la fecha de nómina solo se etiqueta, nunca selecciona. */
export function filterByAccrualPeriod(entries: readonly LedgerEntry[], period: Period): PeriodEntry[] {
  const unique = new Map(entries.map((e) => [e.id, e]));
  return [...unique.values()]
    .filter((e) => intersects(e.accrual_start, e.accrual_end, period))
    .map((e) => ({ ...e, settled_outside_period: e.settlement_date < period.from || e.settlement_date > period.to }));
}
