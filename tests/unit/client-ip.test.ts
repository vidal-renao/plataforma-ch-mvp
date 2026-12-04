/** Gate 1, bloqueador 2 (EARS-SEC-002): IP del cliente solo desde la cabecera del proxy de confianza. */
import { describe, expect, it } from "vitest";
import { clientIp, networkOf } from "@/lib/client-ip";

const headers = (value?: string, name = "x-vercel-forwarded-for") => new Headers(value === undefined ? {} : { [name]: value });

describe("clientIp", () => {
  it("sin cabecera de confianza configurada no hay IP (desarrollo, tests): nunca un cubo común", () => {
    expect(clientIp(headers("1.2.3.4"), undefined)).toBeNull();
    expect(clientIp(headers("1.2.3.4"), "")).toBeNull();
  });

  it("lee solo la cabecera configurada", () => {
    expect(clientIp(headers("1.2.3.4"), "x-vercel-forwarded-for")).toBe("1.2.3.4");
    expect(clientIp(headers("1.2.3.4", "x-forwarded-for"), "x-vercel-forwarded-for")).toBeNull();
  });

  it("con varias entradas vale la última (la que añade el proxy), no la que escribe el cliente", () => {
    expect(clientIp(headers("6.6.6.6, 5.6.7.8"), "x-vercel-forwarded-for")).toBe("5.6.7.8");
  });

  it.each([
    ["::ffff:1.2.3.4", "1.2.3.4"],
    ["1.2.3.4:5678", "1.2.3.4"],
    ["2001:DB8::1", "2001:0db8:0000:0000:0000:0000:0000:0001"],
    ["[2001:db8::1]:443", "2001:0db8:0000:0000:0000:0000:0000:0001"],
  ])("normaliza %s", (raw, ip) => {
    expect(clientIp(headers(raw), "x-vercel-forwarded-for")).toBe(ip);
  });

  it("B7: una coma final no deja sin IP (se toma la última entrada no vacía)", () => {
    expect(clientIp(headers("1.2.3.4,"), "x-vercel-forwarded-for")).toBe("1.2.3.4");
  });

  it("B7: IPv4 escrita como IPv6 (mapeada en hexadecimal) se trata como IPv4, no como un cubo común", () => {
    expect(clientIp(headers("::ffff:0102:0304"), "x-vercel-forwarded-for")).toBe("1.2.3.4");
  });

  it.each(["", "basura", "999.1.1.1", "1.2.3", "<script>", "0.0.0.0", "fe80::1%eth0", "::1.2.3.4", "::", "::1"])("valor inválido %j: sin IP", (raw) => {
    expect(clientIp(headers(raw), "x-vercel-forwarded-for")).toBeNull();
  });
});

describe("networkOf", () => {
  it("IPv4: equipo /32 y subred /24", () => {
    expect(networkOf("1.2.3.4")).toEqual({ host: "1.2.3.4/32", net: "1.2.3.0/24" });
  });

  it("IPv6: equipo /64 (rotar dentro del /64 no da claves nuevas) y subred /48", () => {
    const a = networkOf("2001:0db8:0001:0002:0000:0000:0000:0001");
    const b = networkOf("2001:0db8:0001:0002:ffff:0000:0000:0009");
    expect(a).toEqual(b);
    expect(a).toEqual({ host: "2001:0db8:0001:0002::/64", net: "2001:0db8:0001::/48" });
  });
});
