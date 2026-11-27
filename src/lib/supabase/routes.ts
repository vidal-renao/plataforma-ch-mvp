/** Todo lo que no es el login exige sesión. Devuelve el destino de la redirección o null. */
export function loginRedirect(pathname: string, signedIn: boolean): string | null {
  const [, locale, ...rest] = pathname.split("/");
  const isLogin = rest.length === 1 && rest[0] === "login";
  if (!signedIn && !isLogin) return `/${locale}/login`;
  if (signedIn && isLogin) return `/${locale}`;
  return null;
}
