/**
 * Supresión nDSG/RGPD. SOLO BACKEND (service_role). No está expuesta en ninguna ruta:
 * la ejecuta un operador tras verificar la identidad del solicitante. Cada paso es repetible.
 */
export interface EraseInput {
  apiUrl: string;
  serviceKey: string;
  userId: string;
}

export async function eraseUser({ apiUrl, serviceKey, userId: rawId }: EraseInput): Promise<void> {
  const userId = rawId.toLowerCase(); // Storage compara los nombres de forma exacta
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(userId)) throw new Error("invalid user id");
  const request = async (path: string, method: string, body: unknown) => {
    const res = await fetch(`${apiUrl}${path}`, {
      method,
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res;
  };
  const expectOk = async (res: Response, step: string) => {
    if (!res.ok) throw new Error(`erasure failed at ${step}: ${res.status}`);
    return res;
  };

  // 1. Base de datos: a partir de aquí el usuario ya no puede escribir ni subir.
  await expectOk(await request("/rest/v1/rpc/erase_user_data", "POST", { p_user: userId }), "database");

  // 2. Archivos: se listan por carpeta, no por las rutas guardadas (ya anonimizadas).
  const listAll = async (prefix: string): Promise<string[]> => {
    const files: string[] = [];
    for (let offset = 0; ; offset += 100) {
      const listed = await expectOk(
        await request("/storage/v1/object/list/documents", "POST", { prefix, limit: 100, offset }),
        "storage list",
      );
      const items = (await listed.json()) as { name: string; id: string | null }[];
      for (const item of items) {
        const path = `${prefix}/${item.name}`;
        files.push(...(item.id === null ? await listAll(path) : [path]));
      }
      if (items.length < 100) return files;
    }
  };
  const purge = async () => {
    const files = await listAll(userId);
    for (let i = 0; i < files.length; i += 100) {
      await expectOk(
        await request("/storage/v1/object/documents", "DELETE", { prefixes: files.slice(i, i + 100) }),
        "storage delete",
      );
    }
    if ((await listAll(userId)).length > 0) throw new Error("erasure failed at storage: files remain");
  };
  await purge();

  // 3. Auth: borrado lógico (hashea el email y conserva el id para la integridad referencial).
  const res = await request(`/auth/v1/admin/users/${userId}`, "DELETE", { should_soft_delete: true });
  if (!res.ok && res.status !== 404) throw new Error(`erasure failed at auth: ${res.status}`);

  // 4. Registro de Auth (email e IP) y una segunda purga por si había una subida en vuelo.
  await expectOk(await request("/rest/v1/rpc/redact_auth_trail", "POST", { p_user: userId }), "auth trail");
  await purge();
}
