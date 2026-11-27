import { netQuantities } from "../ledger/net";
import type { LedgerEntry } from "../schemas";

export interface Quantity {
  hours: number;
  days: number;
  chf: number;
}

export interface ConceptTotals {
  worked_hours: number;
  krankentaggeld: Quantity;
  unfall_taggeld: Quantity;
  ferien: Quantity;
}

/** EARS-LEG-001: cada concepto es una métrica propia; no existe total combinado ni conversión. */
export function aggregateConcepts(entries: readonly LedgerEntry[]): ConceptTotals {
  const net = netQuantities(entries);
  const quantity = (type: LedgerEntry["entry_type"]): Quantity => ({
    hours: net[type]?.hours ?? 0,
    days: net[type]?.days ?? 0,
    chf: net[type]?.chf ?? 0,
  });
  return {
    worked_hours: quantity("normalstunden").hours,
    krankentaggeld: quantity("krankentaggeld"),
    unfall_taggeld: quantity("unfall_taggeld"),
    ferien: quantity("ferien"),
  };
}
