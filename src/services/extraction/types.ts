/** EARS-DOC-002: contrato desacoplado. Todo resultado es una PROPUESTA que un humano debe confirmar. */
import { z } from "zod";
import { DocumentSchema, type DocumentRecord } from "@/domain/schemas";

export const FIELD_NAMES = [
  "employer_name",
  "target_company",
  "employer_address",
  "mission_reference",
  "period_start",
  "period_end",
  "entry_type",
  "accrual_start",
  "accrual_end",
  "settlement_date",
  "quantity",
  "unit",
  "amount_chf",
] as const;

const unit = z.number().min(0).max(1);
const size = z.number().gt(0).max(1);

/** Coordenadas normalizadas 0..1 respecto a la página, origen arriba a la izquierda. */
const BoundingBoxSchema = z
  .strictObject({ x: unit, y: unit, w: size, h: size })
  .refine((b) => b.x + b.w <= 1.001 && b.y + b.h <= 1.001, "box outside the page");

export const ExtractedFieldSchema = z.strictObject({
  field_name: z.enum(FIELD_NAMES),
  value: z.union([z.string().max(300), z.number().finite(), z.null()]),
  confidence: unit,
  page: z.number().int().min(1),
  bounding_box: BoundingBoxSchema,
});
export const ExtractionResultSchema = z.strictObject({
  fields: z.array(ExtractedFieldSchema).max(50),
  /** Una entrada por cada línea detectada (puede estar incompleta). */
  lines: z.array(z.strictObject({ fields: z.array(ExtractedFieldSchema).max(FIELD_NAMES.length) })).max(200).optional(),
  doc_type: DocumentSchema.shape.doc_type.optional(),
  /** El contrato leído se declara indefinido: sugerencia para la casilla. */
  open_ended: z.boolean().optional(),
  /** PDF escaneado: sin capa de texto no hay nada que leer (no hay OCR). */
  warning: z.literal("no_text_layer").optional(),
});

export type ExtractedField = z.infer<typeof ExtractedFieldSchema>;
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

export interface ExtractionInput {
  bytes: Uint8Array;
  mime: string;
  docType: DocumentRecord["doc_type"];
}

export interface DocumentExtractor {
  readonly provider: "mock" | "local-parser" | "claude" | "bedrock-eu";
  /** true = el documento sale del sistema y exige consentimiento. */
  readonly external: boolean;
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}
