-- Gate 1, subida directa (revisión Opus de B2, A1, decisión del propietario 2026-12-05): solo el backend registra
-- documentos. Antes, `authenticated` podía crear filas por REST con cualquier `storage_path` (o cambiarlo en un
-- documento pendiente): un objeto "registrado" así no contaba en el tope de subidas ni lo borraba la limpieza.
-- (La ruta ya estaba protegida por el trigger reject_document_relink; aquí se añade el privilegio de columna.)
-- Ahora el servidor inserta con service_role tras verificar el objeto (`finalizeUpload`).

-- REVOKE sobre la tabla no retira los privilegios por columna: se retiran todos, columna a columna (incluidas las
-- añadidas por migraciones posteriores, p. ej. open_ended y employer_address).
revoke insert on public.documents from authenticated;
do $$
declare c text;
begin
  for c in select column_name from information_schema.columns where table_schema = 'public' and table_name = 'documents' loop
    execute format('revoke insert (%I) on public.documents from authenticated', c);
  end loop;
end $$;
drop policy documents_insert on public.documents;

-- La identidad del archivo y del dueño no cambian después del registro.
revoke update (id, user_id, source_type, storage_path, created_at) on public.documents from authenticated;

-- service_role ya tenía select y update; ahora también registra.
grant insert on public.documents to service_role;
