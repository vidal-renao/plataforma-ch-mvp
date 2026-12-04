/** Gate 1: el Supabase local emite access token de 15 min (lo que se configura es lo que se obtiene). */
import { describe, expect, it } from "vitest";
import { signUp } from "./local";

describe("vida del access token", () => {
  it("exp - iat = 900 s", async () => {
    const { token } = await signUp();
    const claims = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as { exp: number; iat: number };
    expect(claims.exp - claims.iat).toBe(900);
  });
});
