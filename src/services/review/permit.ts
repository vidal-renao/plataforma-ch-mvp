/** EARS-LEG-003: solo lo que el usuario puede declarar. `work_authorized` y `back_side_verified` no. */
import { z } from "zod";
import { PermitProfileSchema } from "@/domain/schemas";

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** Datos opcionales: ausentes no se tocan; vacíos se borran. */
const optional = (max: number) => z.preprocess((v) => text(v) || null, z.string().max(max).nullable()).optional();

const Permit = z.object({
  permit_type: PermitProfileSchema.shape.permit_type,
  nationality_group: PermitProfileSchema.shape.nationality_group,
  canton: z.preprocess((v) => text(v).toUpperCase(), z.string().regex(/^[A-Z]{2}$/)),
  valid_until: z.preprocess((v) => text(v) || null, z.iso.date().nullable()),
  employer_restriction: z.preprocess((v) => text(v) || null, z.string().max(300).nullable()),
  applicant_name: optional(200),
  address_line: optional(200),
  postal_code: optional(20),
  city: optional(100),
});
export type PermitInput = z.infer<typeof Permit>;

export function parsePermit(input: Record<string, unknown>): PermitInput | null {
  const parsed = Permit.safeParse(input);
  return parsed.success ? parsed.data : null;
}
