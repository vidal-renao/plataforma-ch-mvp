/**
 * Gate 1, subida directa (revisión Opus B2): en el bucket `documents` solo caben nombres `<usuario>/<sha256>.<ext>`,
 * cada usuario tiene un tope de objetos sin registrar y el backend puede listar los huérfanos para borrarlos.
 * Contra Supabase LOCAL.
 */
import { createHash, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { anon, api, call, serviceKey, signUp, type Session } from "./local";

const hex = () => createHash("sha256").update(randomUUID()).digest("hex");
const upload = (s: Session, name: string, body = `%PDF-1.4 ${randomUUID()}`) =>
  call(`/storage/v1/object/documents/${s.id}/${name}`, s.token, { method: "POST", headers: { "Content-Type": "application/pdf" }, body });
const sign = (s: Session, name: string) =>
  call(`/storage/v1/object/upload/sign/documents/${s.id}/${name}`, s.token, { method: "POST" });
const rpc = (fn: string, token: string, body: unknown) =>
  call(`/rest/v1/rpc/${fn}`, token, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const claim = (token: string, olderThan = 0, limit = 1000) => rpc("documents_claim_orphans", token, { p_older_than_s: olderThan, p_limit: limit });
const release = (token: string, paths: string[]) => rpc("documents_release_claims", token, { p_paths: paths });
// todo lo reclamado en un test se libera al terminar: las reclamaciones no se acumulan entre ejecuciones
const touched = new Set<string>();
const claimed = async (olderThan = 0, limit = 1000) => {
  const res = await claim(serviceKey, olderThan, limit);
  expect(res.ok, "documents_claim_orphans debe existir y responder").toBe(true);
  const paths = (await res.json()) as string[];
  for (const path of paths) touched.add(path);
  return paths;
};
/** Vacía lo reclamado (y borra sus objetos como el cron) para empezar un test sin restos de otros. */
const drain = async () => {
  for (let i = 0; i < 20; i++) {
    const paths = await claimed();
    if (paths.length === 0) return;
    await call("/storage/v1/object/documents", serviceKey, {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: paths }),
    });
    await release(serviceKey, paths);
  }
};
afterEach(async () => {
  if (touched.size > 0) await release(serviceKey, [...touched]);
  touched.clear();
});
async function tryRegister(s: Session, name: string) {
  return call("/rest/v1/documents", serviceKey, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      user_id: s.id, source_type: "pdf", storage_path: `${s.id}/${name}`, doc_type: "lohnabrechnung",
      employer_name: "Test AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31",
    }),
  });
}
async function register(s: Session, name: string) {
  expect((await tryRegister(s, name)).status).toBe(201);
}

describe("nombres de objeto", () => {
  it("solo `<sha256>.<ext>` en la carpeta propia: ni nombres libres, ni subcarpetas, ni otras extensiones", async () => {
    const s = await signUp();
    expect((await upload(s, `${hex()}.pdf`)).status).toBe(200);
    for (const name of ["a.pdf", `sub/${hex()}.pdf`, `${hex()}.html`, `${hex().toUpperCase()}.pdf`, `${hex()}.pdf.pdf`]) {
      expect((await upload(s, name)).ok, name).toBe(false);
    }
  });

  it("tampoco se firma una subida con nombre libre", async () => {
    const s = await signUp();
    expect((await sign(s, "libre.pdf")).ok).toBe(false);
    expect((await sign(s, `${hex()}.pdf`)).ok).toBe(true);
  });
});

describe("tope de objetos sin registrar", () => {
  it("20 por usuario; el 21.º se rechaza (también por URL firmada); registrar uno deja sitio", async () => {
    const s = await signUp();
    const names = Array.from({ length: 20 }, () => `${hex()}.pdf`);
    for (const name of names) expect((await upload(s, name)).status).toBe(200);
    expect((await upload(s, `${hex()}.pdf`)).ok).toBe(false);

    const signed = (await (await sign(s, `${hex()}.pdf`)).json()) as { url?: string };
    if (signed.url) {
      const put = await fetch(`${api}/storage/v1${signed.url}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: "%PDF-1.4 x" });
      expect(put.ok).toBe(false);
    }

    await register(s, names[0]!);
    expect((await upload(s, `${hex()}.pdf`)).status).toBe(200);
    // el tope es por usuario
    const other = await signUp();
    expect((await upload(other, `${hex()}.pdf`)).status).toBe(200);
  });
});

describe("tope con subidas concurrentes (revisión Opus M1)", () => {
  it("40 subidas a la vez: pasan 20 como máximo", async () => {
    const s = await signUp();
    const results = await Promise.all(Array.from({ length: 40 }, () => upload(s, `${hex()}.pdf`)));
    expect(results.filter((r) => r.ok).length).toBeLessThanOrEqual(20);
  });
});

describe("huérfanos: reclamación atómica (M3)", () => {
  it("el backend reclama los objetos sin fila más antiguos que el plazo; no los registrados", async () => {
    const s = await signUp();
    const orphan = `${hex()}.pdf`;
    const kept = `${hex()}.pdf`;
    expect((await upload(s, orphan)).status).toBe(200);
    expect((await upload(s, kept)).status).toBe(200);
    await register(s, kept);

    // recién subidos: con un plazo de 24 h no salen
    expect(await claimed(86_400)).not.toContain(`${s.id}/${orphan}`);
    const listed = await claimed();
    expect(listed).toContain(`${s.id}/${orphan}`);
    expect(listed).not.toContain(`${s.id}/${kept}`);
  });

  it("un objeto reclamado ya no se puede registrar; al liberar la reclamación sí", async () => {
    const s = await signUp();
    const name = `${hex()}.pdf`;
    expect((await upload(s, name)).status).toBe(200);
    expect(await claimed()).toContain(`${s.id}/${name}`);
    const blocked = await tryRegister(s, name);
    expect(blocked.ok).toBe(false);
    expect(await blocked.text()).toMatch(/being removed/);
    expect((await release(serviceKey, [`${s.id}/${name}`])).ok).toBe(true);
    expect((await tryRegister(s, name)).status).toBe(201);
  });

  it("lo reclamado y no liberado (borrado fallido) se devuelve en la siguiente ejecución", async () => {
    const s = await signUp();
    const name = `${hex()}.pdf`;
    expect((await upload(s, name)).status).toBe(200);
    expect(await claimed()).toContain(`${s.id}/${name}`);
    expect(await claimed()).toContain(`${s.id}/${name}`);
  });

  it("subir de nuevo el mismo nombre tras borrar el objeto anula la reclamación vieja", async () => {
    const s = await signUp();
    const name = `${hex()}.pdf`;
    const path = `${s.id}/${name}`;
    expect((await upload(s, name)).status).toBe(200);
    expect(await claimed()).toContain(path);
    // el cron borra el objeto pero no llega a liberar la reclamación
    const removed = await call(`/storage/v1/object/documents/${path}`, serviceKey, { method: "DELETE" });
    expect(removed.ok).toBe(true);
    expect((await upload(s, name)).status).toBe(200);
    expect((await tryRegister(s, name)).status).toBe(201);
    // y la subida nueva ya registrada no se reclama
    expect(await claimed()).not.toContain(path);
  });

  it("carrera: reclamar y registrar a la vez nunca deja un documento registrado con el objeto reclamado", async () => {
    const s = await signUp();
    const names = Array.from({ length: 12 }, () => `${hex()}.pdf`);
    for (const name of names) expect((await upload(s, name)).status).toBe(200);
    const [first, ...registrations] = await Promise.all([claimed(), ...names.map((n) => tryRegister(s, n))]);
    const second = await claimed();
    const outcome = names.map((name, i) => ({ path: `${s.id}/${name}`, registered: registrations[i]!.status === 201 }));
    for (const { path, registered } of outcome) {
      const wasClaimed = first!.includes(path) || second.includes(path);
      expect(registered && wasClaimed, path).toBe(false);
    }
  });

  it("solo service_role las reclama y las libera", async () => {
    const s = await signUp();
    for (const token of [s.token, anon]) {
      expect([401, 403], "reclamar").toContain((await claim(token)).status);
      expect([401, 403], "liberar").toContain((await release(token, [`${s.id}/${hex()}.pdf`])).status);
    }
    expect((await claim(serviceKey)).ok).toBe(true);
    expect((await release(serviceKey, [])).ok).toBe(true);
  });

  it("revision Opus #1: los objetos ya registrados (mas antiguos) no ocultan a los huerfanos de otros usuarios", async () => {
    await drain();
    const s = await signUp();
    const registered = Array.from({ length: 3 }, () => `${hex()}.pdf`);
    for (const name of registered) {
      expect((await upload(s, name)).status).toBe(200);
      await register(s, name);
    }
    const other = await signUp();
    const orphan = `${hex()}.pdf`;
    expect((await upload(other, orphan)).status).toBe(200);
    // el lote (2) es menor que los registrados anteriores (3): con la seleccion antes del filtro, el huerfano nunca salia
    expect(await claimed(0, 2)).toContain(`${other.id}/${orphan}`);
  });

  it("revision Opus #2: un objeto registrado no se puede borrar de Storage (ni por una ejecucion del cron que solape a otra)", async () => {
    const s = await signUp();
    const name = `${hex()}.pdf`;
    const path = `${s.id}/${name}`;
    expect((await upload(s, name)).status).toBe(200);
    // dos ejecuciones solapadas reciben la misma reclamacion
    expect(await claimed()).toContain(path);
    expect(await claimed()).toContain(path);
    // la primera borra y libera; el usuario sube de nuevo y registra
    const del = () => call(`/storage/v1/object/documents/${path}`, serviceKey, { method: "DELETE" });
    expect((await del()).ok).toBe(true);
    await release(serviceKey, [path]);
    expect((await upload(s, name)).status).toBe(200);
    await register(s, name);
    // la segunda ejecucion intenta borrar con su lista vieja: la base de datos lo rechaza
    expect((await del()).ok).toBe(false);
    const still = await call(`/storage/v1/object/authenticated/documents/${path}`, s.token);
    expect(still.status).toBe(200);
  });
});
