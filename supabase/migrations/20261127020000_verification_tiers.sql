-- Verificación híbrida en 3 niveles: self_declared < document_backed < officially_verified.
-- Los roles son de clúster y sobreviven a `db reset`.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'reviewer') then
    create role reviewer nologin noinherit;
  end if;
end $$;
grant reviewer to authenticator; -- permite que PostgREST asuma el rol de un JWT firmado en backend
grant usage on schema public to reviewer;
grant usage on schema auth to reviewer;

-- Datos previos: la antigua autoverificación se degrada, nunca se asciende.
alter table public.documents drop constraint documents_verification_status_check;
alter table public.documents disable trigger documents_guard;
update public.documents set verification_status = 'self_declared' where verification_status = 'verified';
alter table public.documents enable trigger documents_guard;
update public.permit_profiles set back_side_verified = false, work_authorized = null
  where back_side_verified or work_authorized is not null;

alter table public.documents
  add constraint documents_verification_status_check check (verification_status in
    ('pending','self_declared','document_backed','officially_verified','rejected')),
  add constraint documents_backed_needs_hash check (verification_status <> 'document_backed' or content_sha256 is not null),
  -- el backend descarga con service_role: la ruta no puede escapar de la carpeta del usuario
  add constraint documents_path_no_traversal check (storage_path !~ '(^|/)\.{1,2}(/|$)');

create or replace function public.guard_document() returns trigger
language plpgsql set search_path = '' as $$
declare
  backend boolean := current_user in ('service_role', 'postgres', 'supabase_admin');
  review boolean := backend or current_user = 'reviewer';
  allowed boolean;
begin
  if tg_op = 'INSERT' then
    if new.verification_status <> 'pending' then
      raise exception 'documents start as pending';
    end if;
    return new;
  end if;

  if new.verification_status <> old.verification_status then
    allowed := case new.verification_status
      when 'self_declared' then old.verification_status = 'pending' and current_user <> 'reviewer'
      when 'document_backed' then backend and old.verification_status in ('pending', 'self_declared')
      when 'officially_verified' then review and old.verification_status = 'document_backed'
      when 'rejected' then review
      else false
    end;
    if not allowed or old.verification_status = 'rejected' then
      raise exception 'invalid verification transition for role %', current_user;
    end if;
    -- Con archivo adjunto solo cabe document_backed: un duplicado bloqueado no puede autodeclararse.
    if new.verification_status = 'self_declared' then
      if exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = new.storage_path) then
        raise exception 'a document with a stored file cannot be self-declared';
      end if;
    end if;
    -- IF anidado: el rol reviewer no tiene acceso a storage y no debe planificarse la consulta.
    if new.verification_status = 'document_backed' and new.content_sha256 is not null then
      if not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = new.storage_path) then
        raise exception 'document_backed requires a stored file';
      end if;
    end if;
  end if;

  -- El hash lo escribe solo el backend, una vez, al respaldar el documento.
  if new.content_sha256 is distinct from old.content_sha256
     and not (backend and old.content_sha256 is null and new.verification_status = 'document_backed'
              and old.verification_status <> 'document_backed') then
    raise exception 'content hash is immutable';
  end if;

  -- IF anidado: el rol reviewer no tiene acceso al libro mayor.
  if (to_jsonb(new) - 'verification_status' - 'content_sha256') <> (to_jsonb(old) - 'verification_status' - 'content_sha256') then
    if old.verification_status <> 'pending' or exists (
         select 1 from public.ledger_entries l where l.document_id = old.id and l.status = 'confirmed') then
      raise exception 'evidence is frozen; register a new document';
    end if;
  end if;
  return new;
end $$;

-- Permisos: reverso y autorización de trabajo solo los marca un revisor o el backend.
create function public.guard_permit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('reviewer', 'service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.back_side_verified or new.work_authorized is not null then
      raise exception 'verification fields are reviewer-only';
    end if;
    return new;
  end if;
  if new.back_side_verified <> old.back_side_verified or new.work_authorized is distinct from old.work_authorized then
    raise exception 'verification fields are reviewer-only';
  end if;
  -- Si el usuario cambia el permiso, la revisión anterior deja de valer.
  if row(new.permit_type, new.nationality_group, new.valid_until, new.canton, new.employer_restriction)
     is distinct from row(old.permit_type, old.nationality_group, old.valid_until, old.canton, old.employer_restriction) then
    new.back_side_verified := false;
    new.work_authorized := null;
  end if;
  return new;
end $$;

create trigger permits_guard before insert or update on public.permit_profiles
  for each row execute function public.guard_permit();

-- Privilegios por columna (defensa adicional a los triggers).
revoke insert, update on public.documents from authenticated;
grant insert (id, user_id, source_type, storage_path, doc_type, employer_name, target_company, mission_reference,
  contract_document_id, contract_type, canton, period_start, period_end, verification_status, created_at)
  on public.documents to authenticated;
grant update (id, user_id, source_type, storage_path, doc_type, employer_name, target_company, mission_reference,
  contract_document_id, contract_type, canton, period_start, period_end, verification_status, created_at)
  on public.documents to authenticated;

revoke insert, update on public.permit_profiles from authenticated;
grant insert (id, user_id, permit_type, nationality_group, valid_until, canton, employer_restriction)
  on public.permit_profiles to authenticated;
grant update (id, user_id, permit_type, nationality_group, valid_until, canton, employer_restriction)
  on public.permit_profiles to authenticated;

grant select, update on public.documents, public.permit_profiles to service_role;

-- Revisor: lectura y solo las columnas de verificación, nunca sobre sus propias filas.
grant select on public.documents, public.permit_profiles to reviewer;
grant update (verification_status) on public.documents to reviewer;
grant update (back_side_verified, work_authorized) on public.permit_profiles to reviewer;

create policy documents_review_select on public.documents for select to reviewer
  using ((select auth.uid()) is not null and (select auth.uid()) <> user_id);
create policy documents_review_update on public.documents for update to reviewer
  using ((select auth.uid()) is not null and (select auth.uid()) <> user_id) with check ((select auth.uid()) is not null and (select auth.uid()) <> user_id);
create policy permits_review_select on public.permit_profiles for select to reviewer
  using ((select auth.uid()) is not null and (select auth.uid()) <> user_id);
create policy permits_review_update on public.permit_profiles for update to reviewer
  using ((select auth.uid()) is not null and (select auth.uid()) <> user_id) with check ((select auth.uid()) is not null and (select auth.uid()) <> user_id);

-- Los apuntes solo se consolidan sobre un documento que el usuario ya confirmó (y no rechazado).
create function public.guard_ledger_document() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'confirmed' and not exists (
    select 1 from public.documents d where d.id = new.document_id and d.user_id = new.user_id
      and d.verification_status in ('self_declared', 'document_backed', 'officially_verified')) then
    raise exception 'confirm the document before its ledger entries';
  end if;
  return new;
end $$;

create trigger ledger_requires_confirmed_document before update on public.ledger_entries
  for each row execute function public.guard_ledger_document();
