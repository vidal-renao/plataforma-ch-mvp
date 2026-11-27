import { describe, expect, it } from "vitest";
import { DocumentMetadataSchema } from "@/services/ingestion/metadata";
import { detectFileType } from "@/services/verification/file-signature";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("EARS-DOC-001 — tipo por cabecera real", () => {
  it.each([
    [bytes("%PDF-1.7 x"), "application/pdf", "pdf", "pdf"],
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png", "png", "image"],
    [new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg", "jpg", "image"],
    [bytes("From: a@example.test"), "message/rfc822", "eml", "email"],
  ])("%#", (input, mime, ext, source_type) => {
    expect(detectFileType(input as Uint8Array)).toEqual({ mime, ext, source_type });
  });

  it("rechaza lo demás", () => {
    expect(detectFileType(bytes("<html>"))).toBeNull();
    expect(detectFileType(bytes(""))).toBeNull();
  });
});

describe("EARS-DOC-001 — metadatos de subida", () => {
  const ok = { doc_type: "lohnabrechnung", employer_name: "AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31" };

  it("admite lo mínimo y trata los campos vacíos como ausentes", () => {
    expect(DocumentMetadataSchema.parse({ ...ok, target_company: "", contract_document_id: "" })).toMatchObject({
      target_company: null,
      contract_document_id: null,
      contract_type: null,
    });
    expect(DocumentMetadataSchema.parse({ ...ok, doc_type: "einsatzvertrag" }).contract_type).toBe("einsatzvertrag");
  });

  it("conserva la referencia de misión", () => {
    expect(DocumentMetadataSchema.parse({ ...ok, mission_reference: " M-17 " }).mission_reference).toBe("M-17");
    expect(DocumentMetadataSchema.parse({ ...ok, mission_reference: "" }).mission_reference).toBeNull();
  });

  it.each([
    { period_end: "2026-02-01" },
    { period_start: "01.03.2026" },
    { canton: "Basel" },
    { contract_document_id: "doc-001" },
    { employer_name: " " },
    { storage_path: "x/y.pdf" },
    { verification_status: "document_backed" },
    { user_id: "00000000-0000-4000-8000-00000000000a" },
  ])("rechaza %o", (over) => {
    expect(DocumentMetadataSchema.safeParse({ ...ok, ...over }).success).toBe(false);
  });
});
