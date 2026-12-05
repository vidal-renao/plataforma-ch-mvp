/**
 * Gate 1 (subida directa a Storage): la firma de subida pasa por las políticas RLS del bucket con la sesión del
 * usuario, y un original nunca se sobrescribe. Contra Supabase LOCAL.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, call, serviceKey, signUp } from "./local";

const sign = async (token: string, path: string, upsert = false) => {
  const res = await call(`/storage/v1/object/upload/sign/documents/${path}`, token, {
    method: "POST",
    headers: upsert ? { "x-upsert": "true" } : {},
  });
  const body = (await res.json().catch(() => null)) as { url?: string; statusCode?: string } | null;
  return { ok: res.ok && !!body?.url, url: body?.url ? `${api}/storage/v1${body.url}` : "", code: body?.statusCode };
};
// el navegador sube sin clave ni sesión: solo con el token de la URL firmada
const put = (url: string, body: string | Uint8Array<ArrayBuffer>, type = "application/pdf", upsert = false) =>
  fetch(url, { method: "PUT", headers: { "content-type": type, "x-upsert": String(upsert) }, body });

describe("URL firmada de subida", () => {
  it("se firma y se sube en la carpeta propia, sin apikey ni sesión en el PUT", async () => {
    const a = await signUp();
    const signed = await sign(a.token, `${a.id}/${randomUUID()}.pdf`);
    expect(signed.ok).toBe(true);
    expect((await put(signed.url, "%PDF-1.4 a")).status).toBe(200);
  });

  it("no se firma en la carpeta de otro usuario", async () => {
    const [a, b] = await Promise.all([signUp(), signUp()]);
    const signed = await sign(a.token, `${b.id}/${randomUUID()}.pdf`);
    expect(signed.ok).toBe(false);
    expect(signed.code).toBe("403");
  });

  it("un original no se sobrescribe: ni con el mismo token, ni con una firma nueva, ni pidiendo upsert", async () => {
    const a = await signUp();
    const path = `${a.id}/${randomUUID()}.pdf`;
    const signed = await sign(a.token, path);
    expect((await put(signed.url, "%PDF-1.4 original")).status).toBe(200);
    expect((await put(signed.url, "%PDF-1.4 otro", "application/pdf", true)).ok).toBe(false);
    expect((await sign(a.token, path)).code).toBe("409");
    const upsert = await sign(a.token, path, true);
    if (upsert.ok) expect((await put(upsert.url, "%PDF-1.4 otro", "application/pdf", true)).ok).toBe(false);
    const stored = await call(`/storage/v1/object/documents/${path}`, a.token);
    expect(await stored.text()).toBe("%PDF-1.4 original");
  });

  it("revisión Opus B1: una URL con upsert firmada ANTES de que exista el objeto no sirve para sobrescribirlo después", async () => {
    const a = await signUp();
    const path = `${a.id}/${randomUUID()}.pdf`;
    const upsert = await sign(a.token, path, true);
    expect(upsert.ok).toBe(true);
    expect((await put(upsert.url, "%PDF-1.4 original", "application/pdf", true)).status).toBe(200);
    expect((await put(upsert.url, "%PDF-1.4 cambiado", "application/pdf", true)).ok).toBe(false);
    const stored = await call(`/storage/v1/object/documents/${path}`, a.token);
    expect(await stored.text()).toBe("%PDF-1.4 original");
  });

  it("el bucket rechaza tipos no admitidos y archivos de más de 20 MB", async () => {
    const a = await signUp();
    const html = await sign(a.token, `${a.id}/${randomUUID()}.pdf`);
    expect((await put(html.url, "<html>", "text/html")).ok).toBe(false);
    const big = await sign(a.token, `${a.id}/${randomUUID()}.pdf`);
    expect((await put(big.url, new Uint8Array(20 * 1024 * 1024 + 1))).ok).toBe(false);
  });

  it("un usuario suprimido no puede firmar ni subir", async () => {
    const a = await signUp();
    const signedBefore = await sign(a.token, `${a.id}/${randomUUID()}.pdf`);
    const erased = await call("/rest/v1/rpc/erase_user_data", serviceKey, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_user: a.id }),
    });
    expect(erased.ok).toBe(true);
    expect((await sign(a.token, `${a.id}/${randomUUID()}.pdf`)).ok).toBe(false);
    // una URL firmada antes de la supresión tampoco sirve
    expect((await put(signedBefore.url, "%PDF-1.4 tarde")).ok).toBe(false);
  });
});
