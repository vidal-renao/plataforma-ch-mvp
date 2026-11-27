/**
 * Consentimiento antes de que un documento salga del sistema. Sin SDK: también lo importa la interfaz.
 * Cambiar el texto de `review.consent` obliga a subir la versión.
 */
import type { DocumentExtractor, ExtractionInput, ExtractionResult } from "./types";

export const CONSENT_TEXT_VERSION = "bedrock-eu-frankfurt-v1";
export const EXTERNAL_PROVIDER = "bedrock-eu";
export const EXTERNAL_REGION = "eu-central-1";

export class ConsentRequiredError extends Error {
  constructor() {
    super("explicit consent required");
    this.name = "ConsentRequiredError";
  }
}

export class MedicalDocumentError extends Error {
  constructor() {
    super("medical documents are never sent to an external provider");
    this.name = "MedicalDocumentError";
  }
}

export class RoutingUnconfirmedError extends Error {
  constructor() {
    super("external extraction is blocked until EU routing is confirmed");
    this.name = "RoutingUnconfirmedError";
  }
}

/** Comprueba, registra y solo entonces envía. Si el registro falla, no sale nada. */
export async function runExtraction(args: {
  extractor: DocumentExtractor;
  consentVersion: string | undefined;
  recordConsent: () => Promise<void>;
  input: ExtractionInput;
}): Promise<ExtractionResult> {
  if (args.extractor.external) {
    // el consentimiento registrado nombra Bedrock en Frankfurt: no vale para otro destino
    if (args.extractor.provider !== EXTERNAL_PROVIDER) throw new Error("no consent text for this provider");
    if (args.input.docType === "arztzeugnis") throw new MedicalDocumentError();
    if (args.consentVersion !== CONSENT_TEXT_VERSION) throw new ConsentRequiredError();
    if (args.extractor.blocked) throw new RoutingUnconfirmedError();
    await args.recordConsent();
  }
  return args.extractor.extract(args.input);
}
