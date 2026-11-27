/** EARS-DOC-002: contrato desacoplado. Todo resultado es una PROPUESTA que un humano debe confirmar. */
import { z } from "zod";
import type { DocumentRecord } from "@/domain/schemas";

export const FIELD_NAMES = [
  "employer_name",
  "target_company",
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
export const ExtractionResultSchema = z.strictObject({ fields: z.array(ExtractedFieldSchema).max(50) });

export type ExtractedField = z.infer<typeof ExtractedFieldSchema>;
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

export interface ExtractionInput {
  bytes: Uint8Array;
  mime: string;
  docType: DocumentRecord["doc_type"];
}

export interface DocumentExtractor {
  readonly provider: "mock" | "claude" | "bedrock-eu";
  /** true = el documento sale del sistema y exige consentimiento. */
  readonly external: boolean;
  /** Preparado pero sin permiso para enviar. */
  readonly blocked?: boolean;
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}
