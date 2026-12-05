-- Gate 1, subida directa (revisión Opus B2). Con el JWT del usuario se podía subir cualquier nombre, a cualquier
-- profundidad, bajo su carpeta, sin pasar por la app ni por ningún tope, y nada borraba lo no registrado.

-- 1. Solo nombres como los construye el servidor: `<usuario>/<sha256>.<ext>`. En la política (la firma de una URL
--    pasa por ella) y en un trigger (vale para cualquier camino de inserción, también el PUT de una URL firmada).
create function public.is_document_object_name(p_name text) returns boolean
language sql immutable set search_path = '' as $$
  select p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{64}\.(pdf|png|jpg|eml)$'
$$;

drop policy documents_objects_insert on storage.objects;
create policy documents_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_document_object_name(name)
    and not exists (select 1 from public.erased_users e where e.user_id = (select auth.uid())));

-- 2. Tope de objetos sin registrar por usuario (también frente a URLs firmadas en lote, que no pasan por la app).
--    Un registro deja sitio. Bloqueo por usuario para que las subidas concurrentes no lo superen (revisión Opus M1).
create function public.reject_document_object_abuse() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bucket_id <> 'documents' then
    return new;
  end if;
  if not public.is_document_object_name(new.name) then
    raise exception 'invalid document object name';
  end if;
  perform pg_advisory_xact_lock(hashtext('documents-upload:' || split_part(new.name, '/', 1)));
  if (select count(*) from storage.objects o
      where o.bucket_id = 'documents'
        and o.name like split_part(new.name, '/', 1) || '/%'
        and not exists (select 1 from public.documents d
                        where d.user_id = split_part(new.name, '/', 1)::uuid and d.storage_path = o.name)) >= 20 then
    raise exception 'too many unregistered uploads';
  end if;
  return new;
end $$;
revoke all on function public.reject_document_object_abuse() from public, anon, authenticated;
create trigger documents_objects_hygiene before insert on storage.objects
  for each row execute function public.reject_document_object_abuse();

-- 3. Huérfanos: objetos sin fila más antiguos que el plazo. SQL no borra blobs: el backend (cron) los lista aquí y
--    los borra por la API de Storage.
create function public.documents_orphans(p_older_than_s integer, p_limit integer) returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  where o.bucket_id = 'documents'
    and o.created_at < now() - make_interval(secs => greatest(p_older_than_s, 0))
    -- índice único (user_id, storage_path) (revisión Opus B2)
    and not exists (select 1 from public.documents d
                    where d.user_id = split_part(o.name, '/', 1)::uuid and d.storage_path = o.name)
  order by o.created_at
  limit least(greatest(p_limit, 0), 1000)
$$;
revoke all on function public.documents_orphans(integer, integer) from public, anon, authenticated;
grant execute on function public.documents_orphans(integer, integer) to service_role;
