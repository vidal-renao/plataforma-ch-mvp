/** Páginas sin sesión: el login y la petición del enlace de recuperación. */
const PUBLIC = new Set(["login", "forgot"]);

/** Todo lo demás exige sesión. Devuelve el destino de la redirección o null. */
export function loginRedirect(pathname: string, signedIn: boolean): string | null {
  const [, locale, ...rest] = pathname.split("/");
  const isPublic = rest.length === 1 && PUBLIC.has(rest[0]!);
  if (!signedIn && !isPublic) return `/${locale}/login`;
  if (signedIn && isPublic) return `/${locale}`;
  return null;
}
