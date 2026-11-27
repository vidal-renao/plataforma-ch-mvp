/**
 * Comprobación de la cabecera del archivo (el Content-Type declarado por el cliente no basta).
 * Solo descarta archivos que no son del tipo admitido: NO valida su contenido.
 */
export function hasSupportedSignature(bytes: Uint8Array): boolean {
  const head = String.fromCharCode(...bytes.subarray(0, 80));
  return (
    head.startsWith("%PDF-") ||
    head.startsWith("\x89PNG\r\n\x1a\n") ||
    head.startsWith("\xff\xd8\xff") ||
    /^(From|To|Date|Subject|Return-Path|Received|MIME-Version|Message-ID|Delivered-To): ./i.test(head)
  );
}
