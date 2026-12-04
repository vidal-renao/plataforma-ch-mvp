/** Códigos de error de lectura que la interfaz sabe explicar (`messages.parse`). */
export const PARSE_CODES: readonly string[] = [
  "busy",
  "rate_limited",
  "parse_timeout",
  "parser_unavailable",
  "parser_budget",
  "parse_memory",
  "invalid_pdf",
  "encrypted_pdf",
  "unreadable",
];
