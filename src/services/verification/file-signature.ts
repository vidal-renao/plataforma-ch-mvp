export interface FileType {
  mime: "application/pdf" | "image/png" | "image/jpeg" | "message/rfc822";
  ext: "pdf" | "png" | "jpg" | "eml";
  source_type: "pdf" | "image" | "email";
}

/**
 * Tipo según la cabecera del archivo (el Content-Type declarado por el cliente no basta).
 * Solo descarta archivos que no son del tipo admitido: NO valida su contenido.
 */
export function detectFileType(bytes: Uint8Array): FileType | null {
  const head = String.fromCharCode(...bytes.subarray(0, 80));
  if (head.startsWith("%PDF-")) return { mime: "application/pdf", ext: "pdf", source_type: "pdf" };
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return { mime: "image/png", ext: "png", source_type: "image" };
  if (head.startsWith("\xff\xd8\xff")) return { mime: "image/jpeg", ext: "jpg", source_type: "image" };
  if (/^(From|To|Date|Subject|Return-Path|Received|MIME-Version|Message-ID|Delivered-To): ./i.test(head)) {
    return { mime: "message/rfc822", ext: "eml", source_type: "email" };
  }
  return null;
}

export const hasSupportedSignature = (bytes: Uint8Array): boolean => detectFileType(bytes) !== null;
