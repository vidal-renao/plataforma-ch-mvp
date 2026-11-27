import { z } from "zod";
import { DocumentSchema } from "@/domain/schemas";

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" || v === undefined ? null : v), schema.nullable());
const CONTRACTS = ["rahmenvertrag", "einsatzvertrag", "unbefristet"] as const;

/** Solo lo que el usuario puede declarar. Ruta, hash y estado los decide el servidor. */
export const DocumentMetadataSchema = z
  .strictObject({
    doc_type: DocumentSchema.shape.doc_type,
    employer_name: z.string().trim().min(1).max(200),
    target_company: optional(z.string().trim().min(1).max(200)),
    mission_reference: optional(z.string().trim().min(1).max(100)),
    contract_document_id: optional(z.uuid()),
    canton: z.string().regex(/^[A-Z]{2}$/),
    period_start: z.iso.date(),
    period_end: z.iso.date(),
  })
  .refine((d) => d.period_start <= d.period_end, { path: ["period_end"], message: "period_end < period_start" })
  .transform((d) => ({ ...d, contract_type: CONTRACTS.find((c) => c === d.doc_type) ?? null }));
export type DocumentMetadata = z.infer<typeof DocumentMetadataSchema>;
