/**
 * IP del cliente para los límites de abuso (Gate 1, bloqueador 2). Los Route Handlers de Next no exponen el
 * socket: la IP solo puede venir de una cabecera que escribe el proxy de confianza (`TRUSTED_IP_HEADER`, p. ej.
 * `x-vercel-forwarded-for` en Vercel). Sin configurar (desarrollo, tests) no hay IP y solo rige el límite por
 * usuario: nunca se agrupa a todos en un cubo común, que un solo abusador bloquearía.
 */
import { isIP } from "node:net";

/** Con varias entradas vale la última: la añade el proxy; las anteriores las puede escribir el cliente. */
export function clientIp(headers: Headers, headerName: string | undefined = process.env.TRUSTED_IP_HEADER): string | null {
  if (!headerName) return null;
  const raw = headers.get(headerName);
  if (!raw) return null;
  const entries = raw.split(",").map((e) => e.trim()).filter(Boolean);
  let value = entries.at(-1);
  if (!value || value.includes("%")) return null;
  // [v6]:puerto, v4:puerto
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketed) value = bracketed[1]!;
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(value)) value = value.slice(0, value.lastIndexOf(":"));
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(value);
  if (mapped) value = mapped[1]!;
  const version = isIP(value);
  if (version === 4) return value === "0.0.0.0" ? null : value;
  if (version !== 6) return null;
  const groups = expandV6(value).split(":");
  // IPv4 mapeada (::ffff:a.b.c.d en cualquier notación) es IPv4; compatible, bucle local o sin especificar, nada
  if (groups.slice(0, 5).every((g) => g === "0000")) {
    if (groups[5] === "ffff") return [groups[6]!, groups[7]!].flatMap((g) => [parseInt(g.slice(0, 2), 16), parseInt(g.slice(2), 16)]).join(".");
    if (groups[5] === "0000") return null;
  }
  return groups.join(":");
}

function expandV6(raw: string): string {
  // IPv4 incrustada al final: dos grupos hexadecimales
  const embedded = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(raw);
  const ip = embedded
    ? `${embedded[1]}${((+embedded[2]! << 8) | +embedded[3]!).toString(16)}:${((+embedded[4]! << 8) | +embedded[5]!).toString(16)}`
    : raw;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = ip.includes("::") && tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return groups.map((g) => g.padStart(4, "0")).join(":");
}

/** Equipo y subred: IPv4 /32 y /24; IPv6 /64 (una conexión suele tener todo un /64) y /48. */
export function networkOf(ip: string): { host: string; net: string } {
  if (isIP(ip) === 4) {
    const [a, b, c] = ip.split(".");
    return { host: `${ip}/32`, net: `${a}.${b}.${c}.0/24` };
  }
  const groups = ip.split(":");
  return { host: `${groups.slice(0, 4).join(":")}::/64`, net: `${groups.slice(0, 3).join(":")}::/48` };
}
