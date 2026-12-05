/**
 * Gate 1 (revisión Opus de la recuperación): vida corta de los tokens. Tras cambiar la contraseña, los access
 * token ya emitidos siguen valiendo hasta caducar; el enlace del email también vale hasta `otp_expiry`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RECOVERY_MAX_AGE_S } from "@/lib/supabase/recovery";

const toml = readFileSync("supabase/config.toml", "utf8").replace(/\r\n/g, "\n");
/** Valor de `key` dentro de `[section]` (sin entrar en subsecciones). */
function setting(section: string, key: string): string | undefined {
  const start = toml.indexOf(`\n[${section}]\n`);
  if (start < 0) return undefined;
  const body = toml.slice(start + section.length + 4).split(/\n\[/)[0]!;
  return new RegExp(`^${key}\\s*=\\s*(.+)$`, "m").exec(body)?.[1]?.trim();
}

describe("vida de los tokens de Supabase Auth", () => {
  it("access token de 15 min como máximo (el middleware lo renueva en cada navegación)", () => {
    expect(Number(setting("auth", "jwt_expiry"))).toBeLessThanOrEqual(900);
  });

  it("enlace del email de 30 min como máximo", () => {
    expect(Number(setting("auth.email", "otp_expiry"))).toBeLessThanOrEqual(1800);
  });

  it("la sesión de recuperación no vale más que el enlace", () => {
    expect(RECOVERY_MAX_AGE_S).toBeLessThanOrEqual(Number(setting("auth.email", "otp_expiry")));
  });

  it("se mantienen las protecciones previas", () => {
    expect(setting("auth", "enable_signup")).toBe("false");
    expect(setting("auth.email", "secure_password_change")).toBe("true");
  });

  it("revisión Opus M2 (Storage): protocolo S3 desactivado (sus subidas no pasarían por el tope ni la limpieza)", () => {
    expect(setting("storage.s3_protocol", "enabled")).toBe("false");
  });
});
