/** EARS-SEC-002 (T2.3): supresión completa contra la API local (base de datos, Storage y Auth). */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { eraseUser } from "@/services/erasure/erase-user";
import { anon, api, call, serviceKey, signUp, type Session } from "./local";

describe("supresión nDSG/RGPD (API real)", () => {
  let user: Session;
  let other: Session;
  const upload = (session: Session, name: string) =>
    call(`/storage/v1/object/documents/${session.id}/${name}`, session.token, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: `%PDF-1.4 ${randomUUID()}`,
    });
  const download = (path: string) =>
    fetch(`${api}/storage/v1/object/documents/${path}`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    });

  beforeAll(async () => {
    user = await signUp();
    other = await signUp();
    for (const [session, name] of [[user, "a.pdf"], [user, "sub/b.pdf"], [other, "c.pdf"]] as const) {
      expect((await upload(session, name)).status).toBe(200);
    }
  });

  it("purga los archivos (también en subcarpetas), anonimiza Auth e impide volver a subir", async () => {
    await eraseUser({ apiUrl: api, serviceKey, userId: user.id });

    expect((await download(`${user.id}/a.pdf`)).ok).toBe(false);
    expect((await download(`${user.id}/sub/b.pdf`)).ok).toBe(false);
    expect((await download(`${other.id}/c.pdf`)).status).toBe(200);
    expect((await upload(user, "d.pdf")).ok).toBe(false);

    const me = await fetch(`${api}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${user.token}` } });
    expect(me.ok ? ((await me.json()) as { email?: string }).email ?? "" : "").not.toContain("@example.test");
  });

  it("el email no queda en ningún registro de Auth", async () => {
    const { execFileSync } = await import("node:child_process");
    const count = execFileSync("docker", ["exec", "supabase_db_plataforma-ch-mvp", "psql", "-U", "postgres", "-d", "postgres", "-tAc",
      `select count(*) from auth.audit_log_entries where (payload ->> 'actor_id' = '${user.id}' or payload -> 'traits' ->> 'user_id' = '${user.id}')
        and (payload::text like '%@example.test%' or ip_address <> '')`]).toString().trim();
    expect(count).toBe("0");
  });

  it("es repetible", async () => {
    await expect(eraseUser({ apiUrl: api, serviceKey, userId: user.id })).resolves.toBeUndefined();
  });
});
