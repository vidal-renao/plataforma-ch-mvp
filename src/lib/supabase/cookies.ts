/** No hay cliente Supabase en el navegador: la sesión no necesita ser legible por JavaScript. */
export const cookieOptions = { httpOnly: true, sameSite: "lax" as const, path: "/" };
