/**
 * EARS-DOC-001: la subida al almacenamiento informa de su porcentaje (fetch no lo permite, se usa XMLHttpRequest).
 */
import { describe, expect, it } from "vitest";
import { sendWithProgress } from "@/services/ingestion/send-with-progress";

class FakeXhr {
  static last: FakeXhr;
  upload: {
    onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null;
    onload: (() => void) | null;
  } = { onprogress: null, onload: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 0;
  responseText = "";
  withCredentials = false;
  method = "";
  url = "";
  headers: Record<string, string> = {};
  body: unknown;
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  progress(loaded: number, total: number, lengthComputable = true) {
    this.upload.onprogress?.({ lengthComputable, loaded, total });
  }
  respond(status: number, text = "") {
    this.status = status;
    this.responseText = text;
    this.onload?.();
  }
}

function start(options: { method?: "PUT" | "POST"; headers?: Record<string, string> } = {}) {
  const seen: number[] = [];
  const body = new Uint8Array([1, 2, 3]);
  const done = sendWithProgress(
    "http://storage/obj?token=t",
    { method: "PUT", body, headers: { "Content-Type": "application/pdf" }, ...options },
    (percent) => seen.push(percent),
    FakeXhr as unknown as typeof XMLHttpRequest,
  );
  return { seen, body, done, xhr: FakeXhr.last };
}

describe("sendWithProgress (EARS-DOC-001)", () => {
  it("envía los mismos bytes y cabeceras, sin cookies de otro origen", async () => {
    const { body, done, xhr } = start();
    expect([xhr.method, xhr.url]).toEqual(["PUT", "http://storage/obj?token=t"]);
    expect(xhr.headers).toEqual({ "Content-Type": "application/pdf" });
    expect(xhr.body).toBe(body);
    expect(xhr.withCredentials).toBe(false);
    xhr.respond(200, '{"ok":true}');
    const res = await done;
    expect(res.ok).toBe(true);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("informa porcentajes enteros que nunca superan 100", async () => {
    const { seen, done, xhr } = start();
    xhr.progress(1, 3);
    xhr.progress(2, 3);
    xhr.progress(4, 3);
    xhr.respond(200);
    await done;
    expect(seen).toEqual([33, 66, 100, 100]);
  });

  it("no inventa un porcentaje si el navegador no conoce el total; al terminar bien marca 100", async () => {
    const { seen, done, xhr } = start();
    xhr.progress(10, 0, false);
    expect(seen).toEqual([]);
    xhr.respond(200);
    await done;
    expect(seen).toEqual([100]);
  });

  it("conserva el estado y el cuerpo de un rechazo del servidor, sin marcar 100", async () => {
    const { seen, done, xhr } = start();
    xhr.respond(413, '{"error":"too_large"}');
    const res = await done;
    expect([res.ok, res.status]).toEqual([false, 413]);
    expect(await res.json()).toEqual({ error: "too_large" });
    expect(seen).toEqual([]);
  });

  it("admite una respuesta sin cuerpo (204)", async () => {
    const { done, xhr } = start();
    xhr.respond(204);
    expect((await done).status).toBe(204);
  });

  it("marca 100 al terminar de enviar, aunque el servidor aún no haya respondido", () => {
    const { seen, xhr } = start();
    xhr.upload.onload?.();
    expect(seen).toEqual([100]);
  });

  it("rechaza si la red falla o se corta", async () => {
    const failed = start();
    failed.xhr.onerror?.();
    await expect(failed.done).rejects.toThrow("network");
    const aborted = start();
    aborted.xhr.onabort?.();
    await expect(aborted.done).rejects.toThrow("network");
  });
});
