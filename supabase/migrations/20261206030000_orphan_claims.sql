-- Gate 1, subida directa (M3): la limpieza de huérfanos y el registro de un documento no pueden pisarse. Antes el cron
-- listaba los huérfanos y los borraba después; un registro intercalado dejaba un documento sin archivo.
-- Ahora el cron RECLAMA los objetos (los anota en `document_object_claims`) bajo el mismo bloqueo por usuario que usa
-- el registro. Registrar un documento sobre un objeto reclamado falla; reclamar un objeto ya registrado no ocurre.

create table public.document_object_claims (
  path text primary key,
  claimed_at timestamptz not null default now()
);
alter table public.document_object_claims enable row level security;
revoke all on public.document_object_claims from public, anon, authenticated;

-- Reclama (y devuelve) los huérfanos más antiguos que el plazo, más lo reclamado en una ejecución anterior que no
-- llegó a borrarse (reintento).
create function public.documents_claim_orphans(p_older_than_s integer, p_limit integer) returns setof text
language plpgsql security definer set search_path = '' as $$
declare
  u text;
  lim integer := least(greatest(p_limit, 0), 1000);
begin
  -- como mucho 100 usuarios por llamada, en orden fijo (sin interbloqueos entre ejecuciones): cada uno toma su
  -- bloqueo hasta el final de la transaccion. Los candidatos excluyen ya los registrados: un documento nunca
  -- caduca y, si no, los mas antiguos ocultarian para siempre a los huerfanos de los demas.
  for u in
    select distinct split_part(c.name, '/', 1) as uid from (
      select o.name from storage.objects o
      where o.bucket_id = 'documents'
        and o.created_at < now() - make_interval(secs => greatest(p_older_than_s, 0))
        and public.is_document_object_name(o.name)
        and not exists (select 1 from public.documents d
                        where d.user_id = split_part(o.name, '/', 1)::uuid and d.storage_path = o.name)
      order by o.created_at limit lim
    ) c
    order by 1 limit 100
  loop
    -- el mismo bloqueo que el alta de un documento y que la subida: lo que sigue ve lo ya confirmado
    perform pg_advisory_xact_lock(hashtext('documents-upload:' || u));
    insert into public.document_object_claims (path)
    select o.name from storage.objects o
    where o.bucket_id = 'documents'
      and o.name like u || '/%'
      and o.created_at < now() - make_interval(secs => greatest(p_older_than_s, 0))
      and public.is_document_object_name(o.name)
      and not exists (select 1 from public.documents d
                      where d.user_id = u::uuid and d.storage_path = o.name)
    on conflict do nothing;
  end loop;
  return query select c.path from public.document_object_claims c order by c.claimed_at, c.path limit lim;
end $$;
revoke all on function public.documents_claim_orphans(integer, integer) from public, anon, authenticated;
grant execute on function public.documents_claim_orphans(integer, integer) to service_role;

-- Tras borrar los objetos en Storage.
create function public.documents_release_claims(p_paths text[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.document_object_claims where path = any(p_paths)
$$;
revoke all on function public.documents_release_claims(text[]) from public, anon, authenticated;
grant execute on function public.documents_release_claims(text[]) to service_role;

-- Registrar un documento sobre un objeto reclamado (a punto de borrarse) falla.
create function public.reject_claimed_document_object() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('documents-upload:' || new.user_id::text));
  if exists (select 1 from public.document_object_claims c where c.path = new.storage_path) then
    raise exception 'document object is being removed';
  end if;
  return new;
end $$;
revoke all on function public.reject_claimed_document_object() from public, anon, authenticated;
create trigger documents_reject_claimed before insert on public.documents
  for each row execute function public.reject_claimed_document_object();

-- Un objeto nuevo con un nombre ya reclamado es otro objeto: la reclamación vieja no le afecta.
create or replace function public.reject_document_object_abuse() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bucket_id <> 'documents' then
    return new;
  end if;
  if not public.is_document_object_name(new.name) then
    raise exception 'invalid document object name';
  end if;
  perform pg_advisory_xact_lock(hashtext('documents-upload:' || split_part(new.name, '/', 1)));
  delete from public.document_object_claims where path = new.name;
  if (select count(*) from storage.objects o
      where o.bucket_id = 'documents'
        and o.name like split_part(new.name, '/', 1) || '/%'
        and not exists (select 1 from public.documents d
                        where d.user_id = split_part(new.name, '/', 1)::uuid and d.storage_path = o.name)) >= 20 then
    raise exception 'too many unregistered uploads';
  end if;
  return new;
end $$;

-- Un objeto con documento registrado no se borra de Storage por ninguna via (p. ej. una segunda ejecucion del cron
-- con una lista vieja tras una nueva subida y registro). La supresion de datos anonimiza antes la ruta del documento,
-- asi que no choca con este bloqueo.
create function public.reject_registered_object_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.bucket_id <> 'documents' or not public.is_document_object_name(old.name) then
    return old;
  end if;
  perform pg_advisory_xact_lock(hashtext('documents-upload:' || split_part(old.name, '/', 1)));
  if exists (select 1 from public.documents d
             where d.user_id = split_part(old.name, '/', 1)::uuid and d.storage_path = old.name) then
    raise exception 'registered document object cannot be deleted';
  end if;
  return old;
end $$;
revoke all on function public.reject_registered_object_delete() from public, anon, authenticated;
create trigger documents_objects_keep_registered before delete on storage.objects
  for each row execute function public.reject_registered_object_delete();

-- Sustituye al listado de solo lectura: reclamar es un superconjunto.
drop function public.documents_orphans(integer, integer);
