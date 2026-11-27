/** Validación estricta de lo que entra como consulta al motor. */
import { z } from "zod";
import type { Period } from "./ledger/period";

export function assertIsoDate(value: string): string {
  if (!z.iso.date().safeParse(value).success) throw new RangeError("invalid date");
  return value;
}

export function assertPeriod(period: Period): Period {
  assertIsoDate(period.from);
  assertIsoDate(period.to);
  if (period.from > period.to) throw new RangeError("invalid period");
  return period;
}

export function assertUuid(value: string): string {
  if (!z.uuid().safeParse(value).success) throw new RangeError("invalid id");
  return value;
}
