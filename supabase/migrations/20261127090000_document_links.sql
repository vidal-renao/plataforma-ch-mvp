-- EARS-LEG-002 (T3.1): vínculo manual documento <-> contrato. Los metadatos de un documento confirmado siguen
-- congelados: el vínculo es una asociación aparte del usuario, auditada, y no modifica la evidencia.
create table public.document_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  document_id uuid not null,
  contract_document_id uuid not null,
  created_at timestamptz not null default now(),
  check (document_id <> contract_document_id),
  -- por usuario: así el intento sobre un par ajeno no revela que existe
  unique (user_id, document_id, contract_document_id),
  -- FKs compuestas: nadie enlaza documentos de otro usuario
  foreign key (document_id, user_id) references public.documents (id, user_id),
  foreign key (contract_document_id, user_id) references public.documents (id, user_id)
);
create index on public.document_links (user_id);

create trigger links_audit after insert or update or delete on public.document_links
  for each row execute function public.write_audit();
create trigger links_not_erased before insert on public.document_links
  for each row execute function public.reject_erased_user();
create trigger links_stamp before insert on public.document_links
  for each row execute function public.stamp_created_at();

revoke all on public.document_links from anon, authenticated, service_role, reviewer;
grant select, insert, delete on public.document_links to authenticated;
grant select on public.document_links to service_role;
alter table public.document_links enable row level security;
create policy links_select on public.document_links for select to authenticated using ((select auth.uid()) = user_id);
create policy links_insert on public.document_links for insert to authenticated with check ((select auth.uid()) = user_id);
create policy links_delete on public.document_links for delete to authenticated using ((select auth.uid()) = user_id);

-- La supresión también elimina los vínculos (antes de vaciar las copias de auditoría).
create or replace function public.erase_user_data(p_user uuid) returns void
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
  delete from public.document_links where user_id = p_user;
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
