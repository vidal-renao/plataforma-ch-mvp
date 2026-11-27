-- EARS-SEC-002 (T2.3): supresión nDSG/RGPD. Ver docs/plan/decisions-phase-2.md.

create table public.erased_users (
  user_id uuid primary key references auth.users (id),
  erased_at timestamptz not null default now()
);
revoke all on public.erased_users from anon, authenticated, service_role;
grant select on public.erased_users to authenticated, service_role;
alter table public.erased_users enable row level security;
create policy erased_own on public.erased_users for select to authenticated using ((select auth.uid()) = user_id);

alter table public.documents add column erased_at timestamptz;
-- La carpeta `erased/` queda reservada: ocuparla haría fallar la supresión por ruta duplicada.
alter table public.documents add constraint documents_erased_path_reserved
  check (erased_at is not null or split_part(storage_path, '/', 2) <> 'erased');

-- Excepción a la inmutabilidad: contexto definer (postgres) Y marca local del mismo usuario.
create function public.in_erasure(p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select current_user = 'postgres' and coalesce(current_setting('app.erasure', true), '') = p_user::text
$$;

drop trigger documents_immutable_link on public.documents;
create trigger documents_immutable_link before update on public.documents
  for each row when (not public.in_erasure(old.user_id)) execute function public.reject_document_relink();

drop trigger documents_guard on public.documents;
create trigger documents_guard before insert on public.documents
  for each row execute function public.guard_document();
create trigger documents_guard_update before update on public.documents
  for each row when (not public.in_erasure(old.user_id)) execute function public.guard_document();

drop trigger ledger_append_only on public.ledger_entries;
create trigger ledger_append_only before update on public.ledger_entries
  for each row when (not public.in_erasure(old.user_id)) execute function public.reject_ledger_mutation();
create trigger ledger_append_only_delete before delete on public.ledger_entries
  for each row execute function public.reject_ledger_mutation();

drop trigger ledger_guard on public.ledger_entries;
create trigger ledger_guard before insert on public.ledger_entries
  for each row execute function public.guard_ledger_entry();
create trigger ledger_guard_update before update on public.ledger_entries
  for each row when (not public.in_erasure(old.user_id)) execute function public.guard_ledger_entry();

drop trigger ledger_requires_confirmed_document on public.ledger_entries;
create trigger ledger_requires_confirmed_document before update on public.ledger_entries
  for each row when (not public.in_erasure(old.user_id)) execute function public.guard_ledger_document();

-- Auditoría: lo único permitido es vaciar las copias de datos durante la supresión.
create function public.guard_audit_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.in_erasure(old.user_id) and new.old_data is null and new.new_data is null
     and (to_jsonb(new) - 'old_data' - 'new_data') = (to_jsonb(old) - 'old_data' - 'new_data') then
    return new;
  end if;
  raise exception 'audit_log is append-only';
end $$;
drop trigger audit_append_only on public.audit_log;
create trigger audit_append_only before delete or truncate on public.audit_log
  for each statement execute function public.reject_audit_mutation();
create trigger audit_redaction_only before update on public.audit_log
  for each row execute function public.guard_audit_update();

create function public.is_erased(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.erased_users e where e.user_id = p_user)
$$;
revoke all on function public.is_erased(uuid) from public, anon;
grant execute on function public.is_erased(uuid) to authenticated, service_role;

-- Tras la supresión no se admiten datos nuevos, aunque el JWT siga vigente.
create function public.reject_erased_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- compartido frente al exclusivo de la supresión: ninguna fila en vuelo la sobrevive
  perform pg_advisory_xact_lock_shared(hashtextextended(new.user_id::text, 0));
  if exists (select 1 from public.erased_users e where e.user_id = new.user_id) then
    raise exception 'account data was erased';
  end if;
  return new;
end $$;
create function public.reject_erased_reviewer() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended(new.reviewer_id::text, 0));
  if public.is_erased(new.reviewer_id) then
    raise exception 'reviewer account was erased';
  end if;
  return new;
end $$;
create trigger documents_not_erased before insert on public.documents for each row execute function public.reject_erased_user();
create trigger ledger_not_erased before insert on public.ledger_entries for each row execute function public.reject_erased_user();
create trigger permits_not_erased before insert on public.permit_profiles for each row execute function public.reject_erased_user();
create trigger grants_not_erased before insert on public.case_review_grants for each row execute function public.reject_erased_user();
create trigger grants_reviewer_not_erased before insert on public.case_review_grants for each row execute function public.reject_erased_reviewer();
-- reviewer no inserta; el backend necesita leer la marca desde estos triggers
grant select on public.erased_users to reviewer;

drop policy documents_objects_insert on storage.objects;
create policy documents_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (select 1 from public.erased_users e where e.user_id = (select auth.uid())));

-- Los archivos se purgan aparte, por la API de Storage (SQL no puede borrar los blobs).
create function public.erase_user_data(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'unknown user' using errcode = 'P0002';
  end if;
  insert into public.erased_users (user_id) values (p_user) on conflict do nothing;
  perform set_config('app.erasure', p_user::text, true);

  update public.case_review_grants set revoked_at = now()
    where (user_id = p_user or reviewer_id = p_user) and revoked_at is null;
  -- primero las correcciones: referencian al original
  delete from public.ledger_entries where user_id = p_user and status = 'proposed' and parent_entry_id is not null;
  delete from public.ledger_entries e where e.user_id = p_user and e.status = 'proposed'
    and not exists (select 1 from public.ledger_entries c where c.parent_entry_id = e.id);
  update public.ledger_entries set note = null where user_id = p_user and note is not null;
  delete from public.permit_profiles where user_id = p_user;
  update public.documents set
      employer_name = 'ERASED', target_company = null, mission_reference = null, doc_type = 'otro',
      contract_type = null, storage_path = user_id::text || '/erased/' || id::text, content_sha256 = null,
      verification_status = 'rejected', erased_at = coalesce(erased_at, now())
    where user_id = p_user;
  -- al final: incluye las copias que acaban de generar los pasos anteriores
  update public.audit_log set old_data = null, new_data = null
    where user_id = p_user and (old_data is not null or new_data is not null);
  insert into public.audit_log (user_id, table_name, row_id, action, db_role)
    values (p_user, 'auth.users', p_user, 'ERASURE', 'service_role');

  perform set_config('app.erasure', '', true);
end $$;
revoke all on function public.erase_user_data(uuid) from public, anon, authenticated, reviewer;
grant execute on function public.erase_user_data(uuid) to service_role;

-- GoTrue guarda email e IP en su propio registro (incluida la fila que genera el borrado lógico).
-- Se conservan los eventos y se vacían los datos identificativos. Se ejecuta DESPUÉS del borrado en Auth.
create function public.redact_auth_trail(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.erased_users e where e.user_id = p_user) then
    raise exception 'erase the user data first';
  end if;
  update auth.audit_log_entries set
      payload = ((payload::jsonb - 'actor_username' - 'actor_name') #- '{traits,user_email}' #- '{traits,user_phone}')::json,
      ip_address = ''
    where payload ->> 'actor_id' = p_user::text or payload -> 'traits' ->> 'user_id' = p_user::text;
end $$;
revoke all on function public.redact_auth_trail(uuid) from public, anon, authenticated, reviewer;
grant execute on function public.redact_auth_trail(uuid) to service_role;
