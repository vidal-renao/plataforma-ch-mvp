-- Auditoría de la Fase 3.1. Solo entorno local hasta Gate 1.

-- A2: el texto libre que llega al PDF tiene tope también en la base (PostgREST no pasa por el formulario).
alter table public.documents
  add constraint documents_text_lengths check (
    char_length(employer_name) <= 200
    and char_length(coalesce(target_company, '')) <= 200
    and char_length(coalesce(mission_reference, '')) <= 100),
  -- B7: una cadena vacía haría fallar la lectura de todos los datos del usuario
  add constraint documents_address_not_blank check (employer_address is null or length(trim(employer_address)) > 0),
  -- B8: solo un contrato puede ser indefinido
  add constraint documents_open_ended_contract check (
    not open_ended or doc_type in ('rahmenvertrag','einsatzvertrag','unbefristet','arbeitsvertrag'));

alter table public.permit_profiles add constraint permit_applicant_not_blank check (
  (applicant_name is null or length(trim(applicant_name)) > 0)
  and (address_line is null or length(trim(address_line)) > 0)
  and (postal_code is null or length(trim(postal_code)) > 0)
  and (city is null or length(trim(city)) > 0));

-- M1: el consentimiento de revisión es anterior a los datos del solicitante: no se entregan.
create or replace function public.review_permit(p_id uuid) returns jsonb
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
  return to_jsonb(p) - 'applicant_name' - 'address_line' - 'postal_code' - 'city';
end $$;

-- B5: confirmación masiva en una sola transacción. `p_seen` son los apuntes que el servidor leyó para decidir:
-- si han cambiado (doble envío, otra pestaña) no se inserta nada. SECURITY INVOKER: RLS y triggers aplican.
create function public.consolidate_entries(p_document uuid, p_seen uuid[], p_insert jsonb, p_confirm uuid[])
returns integer
language plpgsql volatile security invoker set search_path = '' as $$
declare
  owner uuid := auth.uid();
  added uuid[];
  total integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('consolidate:' || p_document::text, 0));
  if not exists (select 1 from public.documents d where d.id = p_document and d.user_id = owner) then
    raise exception 'document not found' using errcode = '42501';
  end if;
  if array(select e.id from public.ledger_entries e where e.document_id = p_document order by 1)
     is distinct from array(select s from unnest(p_seen) s order by 1) then
    raise exception 'entries changed meanwhile' using errcode = '40001';
  end if;
  with inserted as (
    insert into public.ledger_entries
      (user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit, amount_chf, status)
    select owner, p_document, x.entry_type, x.accrual_start, x.accrual_end, x.settlement_date, x.quantity, x.unit, x.amount_chf, 'proposed'
    from jsonb_to_recordset(p_insert) as x(entry_type text, accrual_start date, accrual_end date, settlement_date date,
      quantity numeric, unit text, amount_chf numeric)
    returning id)
  select coalesce(array_agg(id), '{}') into added from inserted;
  update public.ledger_entries set status = 'confirmed'
    where document_id = p_document and status = 'proposed' and parent_entry_id is null and id = any (added || p_confirm);
  get diagnostics total = row_count;
  return total;
end $$;
revoke all on function public.consolidate_entries(uuid, uuid[], jsonb, uuid[]) from public, anon, reviewer, service_role;
grant execute on function public.consolidate_entries(uuid, uuid[], jsonb, uuid[]) to authenticated;
