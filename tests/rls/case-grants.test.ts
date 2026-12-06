/** EARS-SEC-002 (T2.2): JWT `reviewer` reales (HS256 con el secreto LOCAL) contra la API. */
import { createHmac, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { call, jwtSecret, objectName, serviceKey, signUp, type Session } from "./local";

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
function reviewerToken(sub: string) {
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "reviewer", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 600 })}`;
  return `${body}.${createHmac("sha256", jwtSecret).update(body).digest("base64url")}`;
}

const json = { "Content-Type": "application/json" };

describe("acceso por caso del reviewer (API real)", () => {
  let owner: Session;
  let reviewer: Session;
  let token: string;
  let documentId: string;
  let path: string;

  const rpc = () =>
    call("/rest/v1/rpc/review_document", token, { method: "POST", headers: json, body: JSON.stringify({ p_id: documentId }) });

  beforeAll(async () => {
    owner = await signUp();
    reviewer = await signUp();
    token = reviewerToken(reviewer.id);
    documentId = randomUUID();
    path = `${owner.id}/${objectName()}`;
    await call(`/storage/v1/object/documents/${path}`, owner.token, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: "%PDF-1.4 case",
    });
    const res = await call("/rest/v1/documents", serviceKey, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        id: documentId,
        user_id: owner.id,
        source_type: "pdf",
        storage_path: path,
        doc_type: "arztzeugnis",
        employer_name: "Test AG",
        canton: "BS",
        period_start: "2026-03-01",
        period_end: "2026-03-31",
      }),
    });
    expect(res.status).toBe(201);
  });

  it("sin concesión no ve filas ni lee", async () => {
    expect(await (await call("/rest/v1/documents?select=id", token)).json()).toEqual([]);
    expect((await rpc()).ok).toBe(false);
  });

  it("con concesión lee por RPC (auditado), nunca por SELECT de contenido ni Storage", async () => {
    const grant = await call("/rest/v1/case_review_grants", owner.token, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        user_id: owner.id,
        reviewer_id: reviewer.id,
        document_id: documentId,
        consent_text_version: "v1",
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
    expect(grant.status).toBe(201);

    const read = await rpc();
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ id: documentId, employer_name: "Test AG" });
    expect((await call("/rest/v1/documents?select=employer_name", token)).ok).toBe(false);
    expect((await call(`/storage/v1/object/authenticated/documents/${path}`, token)).ok).toBe(false);

    const log = await call(`/rest/v1/audit_log?select=actor,action&action=eq.REVIEW_READ&row_id=eq.${documentId}`, owner.token);
    expect(await log.json()).toEqual([{ actor: reviewer.id, action: "REVIEW_READ" }]);
  });

  it("revocar corta el acceso de inmediato con el mismo JWT", async () => {
    await call(`/rest/v1/case_review_grants?document_id=eq.${documentId}`, owner.token, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ revoked_at: new Date().toISOString() }),
    });
    expect((await rpc()).ok).toBe(false);
  });
});
