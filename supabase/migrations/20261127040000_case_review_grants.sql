-- EARS-SEC-002 (T2.2): el reviewer deja de ser global. Acceso por recurso, con consentimiento y auditado.

create table public.case_review_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),      -- titular que consiente
  reviewer_id uuid not null references auth.users (id),
  document_id uuid,
  permit_id uuid,
  consent_text_version text not null check (length(trim(consent_text_version)) > 0),
  created_at timestamptz not null default now(),         -- momento del consentimiento
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (reviewer_id <> user_id),
  check (num_nonnulls(document_id, permit_id) = 1),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  foreign key (document_id, user_id) references public.documents (id, user_id)
);
create index on public.case_review_grants (reviewer_id, expires_at);
create index on public.case_review_grants (user_id);

-- permit_id no lleva FK: el titular puede borrar su permiso sin perder el rastro del consentimiento.
create function public.check_grant_permit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.permit_id is not null and not exists (
    select 1 from public.permit_profiles p where p.id = new.permit_id and p.user_id = new.user_id) then
    raise exception 'permit not found for this user' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger grants_permit_exists before insert on public.case_review_grants
  for each row execute function public.check_grant_permit();

create function public.revoke_permit_grants() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.case_review_grants set revoked_at = now() where permit_id = old.id and revoked_at is null;
  return old;
end $$;
create trigger permits_revoke_grants after delete on public.permit_profiles
  for each row execute function public.revoke_permit_grants();

-- Solo se puede revocar, una vez, y con la hora del servidor.
create function public.guard_grant() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.revoked_at is not null or new.revoked_at is null then
    raise exception 'a grant can only be revoked once';
  end if;
  new.revoked_at := now();
  return new;
end $$;
create trigger grants_guard before update on public.case_review_grants
  for each row execute function public.guard_grant();
create trigger grants_audit after insert or update or delete on public.case_review_grants
  for each row execute function public.write_audit();

revoke all on public.case_review_grants from anon, authenticated, service_role;
grant select on public.case_review_grants to authenticated, service_role, reviewer;
grant insert (user_id, reviewer_id, document_id, permit_id, consent_text_version, expires_at)
  on public.case_review_grants to authenticated;
grant update (revoked_at) on public.case_review_grants to authenticated;

alter table public.case_review_grants enable row level security;
create policy grants_owner_select on public.case_review_grants for select to authenticated
  using ((select auth.uid()) = user_id);
create policy grants_owner_insert on public.case_review_grants for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy grants_owner_update on public.case_review_grants for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy grants_reviewer_select on public.case_review_grants for select to reviewer
  using ((select auth.uid()) = reviewer_id);

-- Fuera el acceso global.
drop policy documents_review_select on public.documents;
drop policy documents_review_update on public.documents;
drop policy permits_review_select on public.permit_profiles;
drop policy permits_review_update on public.permit_profiles;
revoke select on public.documents, public.permit_profiles from reviewer;

-- SELECT solo de las columnas necesarias para el WHERE de una actualización.
grant select (id, user_id) on public.documents, public.permit_profiles to reviewer;

create policy documents_review_select on public.documents for select to reviewer using (exists (
  select 1 from public.case_review_grants g where g.document_id = documents.id and g.user_id = documents.user_id
    and g.reviewer_id = (select auth.uid()) and g.revoked_at is null and g.expires_at > now()));
create policy documents_review_update on public.documents for update to reviewer
  using (exists (
    select 1 from public.case_review_grants g where g.document_id = documents.id and g.user_id = documents.user_id
      and g.reviewer_id = (select auth.uid()) and g.revoked_at is null and g.expires_at > now()))
  with check ((select auth.uid()) <> user_id);
create policy permits_review_select on public.permit_profiles for select to reviewer using (exists (
  select 1 from public.case_review_grants g where g.permit_id = permit_profiles.id and g.user_id = permit_profiles.user_id
    and g.reviewer_id = (select auth.uid()) and g.revoked_at is null and g.expires_at > now()));
create policy permits_review_update on public.permit_profiles for update to reviewer
  using (exists (
    select 1 from public.case_review_grants g where g.permit_id = permit_profiles.id and g.user_id = permit_profiles.user_id
      and g.reviewer_id = (select auth.uid()) and g.revoked_at is null and g.expires_at > now()))
  with check ((select auth.uid()) <> user_id);

-- Única vía de lectura de contenido: comprueba la concesión y audita antes de devolver.
-- SECURITY DEFINER porque Postgres no puede auditar un SELECT. Solo escriben en audit_log.
-- Los archivos de Storage siguen denegados al reviewer.
create function public.review_document(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  d public.documents;
begin
  select doc.* into d from public.documents doc
    join public.case_review_grants g on g.document_id = doc.id and g.user_id = doc.user_id
    where doc.id = p_id and g.reviewer_id = auth.uid() and g.revoked_at is null and g.expires_at > now()
    limit 1;
  if not found then
    raise exception 'no active review grant' using errcode = '42501';
  end if;
  insert into public.audit_log (user_id, table_name, row_id, action, actor, db_role)
    values (d.user_id, 'documents', d.id, 'REVIEW_READ', auth.uid(), 'reviewer');
  return to_jsonb(d) - 'storage_path' - 'content_sha256';
end $$;

create function public.review_permit(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  p public.permit_profiles;
begin
  select permit.* into p from public.permit_profiles permit
    join public.case_review_grants g on g.permit_id = permit.id and g.user_id = permit.user_id
    where permit.id = p_id and g.reviewer_id = auth.uid() and g.revoked_at is null and g.expires_at > now()
    limit 1;
  if not found then
    raise exception 'no active review grant' using errcode = '42501';
  end if;
  insert into public.audit_log (user_id, table_name, row_id, action, actor, db_role)
    values (p.user_id, 'permit_profiles', p.id, 'REVIEW_READ', auth.uid(), 'reviewer');
  return to_jsonb(p);
end $$;

revoke all on function public.review_document(uuid), public.review_permit(uuid) from public, anon, authenticated, service_role;
grant execute on function public.review_document(uuid), public.review_permit(uuid) to reviewer;
