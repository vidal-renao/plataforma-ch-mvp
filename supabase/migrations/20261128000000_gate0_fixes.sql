-- Fase 3.1 (T3.7, T3.8, T3.10): mejoras detectadas en el Gate 0. Solo entorno local hasta Gate 1.

-- T3.7: contratos indefinidos y carta de despido / fin de misión (Kündigung).
alter table public.documents add column open_ended boolean not null default false;
alter table public.documents alter column period_end drop not null;
alter table public.documents add constraint documents_open_end check (
  period_end is not null
  or (open_ended and doc_type in ('rahmenvertrag','einsatzvertrag','unbefristet','arbeitsvertrag')));
alter table public.documents drop constraint documents_doc_type_check;
alter table public.documents add constraint documents_doc_type_check check (doc_type in
  ('rahmenvertrag','einsatzvertrag','unbefristet','arbeitsvertrag','lohnabrechnung','arbeitgeberbescheinigung',
   'arztzeugnis','termination_notice','otro'));

-- T3.8: dirección del empleador y conceptos de nóminas GAV. Los nuevos nunca son horas trabajadas.
alter table public.documents add column employer_address text check (char_length(employer_address) <= 300);
grant insert (open_ended, employer_address), update (open_ended, employer_address) on public.documents to authenticated;

alter table public.ledger_entries drop constraint ledger_entries_entry_type_check;
alter table public.ledger_entries add constraint ledger_entries_entry_type_check check (entry_type in
  ('normalstunden','krankentaggeld','unfall_taggeld','ferien','lohn_basis',
   'dreizehnter','feiertag','ferien_rueckbehalt','zulage'));
alter table public.ledger_entries drop constraint ledger_allowed_units;
alter table public.ledger_entries add constraint ledger_allowed_units check (
  (entry_type = 'normalstunden' and unit = 'hours')
  or (entry_type in ('lohn_basis','dreizehnter','feiertag','ferien_rueckbehalt','zulage') and unit = 'chf')
  or entry_type in ('krankentaggeld','unfall_taggeld','ferien'));

-- T3.10: datos opcionales del solicitante. La supresión ya borra la fila completa.
alter table public.permit_profiles
  add column applicant_name text check (char_length(applicant_name) <= 200),
  add column address_line text check (char_length(address_line) <= 200),
  add column postal_code text check (char_length(postal_code) <= 20),
  add column city text check (char_length(city) <= 100);
grant insert (applicant_name, address_line, postal_code, city), update (applicant_name, address_line, postal_code, city)
  on public.permit_profiles to authenticated;

-- La supresión vacía también la dirección del empleador y deja un periodo cerrado.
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
      employer_name = 'ERASED', employer_address = null, target_company = null, mission_reference = null,
      doc_type = 'otro', contract_type = null, open_ended = false, period_end = coalesce(period_end, period_start),
      storage_path = user_id::text || '/erased/' || id::text, content_sha256 = null,
      verification_status = 'rejected', erased_at = coalesce(erased_at, now())
    where user_id = p_user;
  -- al final: incluye las copias que acaban de generar los pasos anteriores
  update public.audit_log set old_data = null, new_data = null
    where user_id = p_user and (old_data is not null or new_data is not null);
  insert into public.audit_log (user_id, table_name, row_id, action, db_role)
    values (p_user, 'auth.users', p_user, 'ERASURE', 'service_role');

  perform set_config('app.erasure', '', true);
end $$;
