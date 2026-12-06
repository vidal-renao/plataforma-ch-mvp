-- Auditoría Fase 3.1: M1 (reviewer), A2/B7/B8 (restricciones) y confirmación masiva atómica (B5).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to reviewer;
select plan(14);

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-000000000' || s)::uuid, s || '@audit31.test' from unnest(array['3a1','3a2','3f1']) s;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000003a1","role":"authenticated"}';
set local role service_role;
insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
values ('10000000-0000-4000-8000-0000000003a1', '00000000-0000-4000-8000-0000000003a1', 'pdf',
  '00000000-0000-4000-8000-0000000003a1/a.pdf', 'lohnabrechnung', 'A AG', 'BS', '2026-03-01', '2026-03-31');
set local role authenticated;
insert into public.permit_profiles (id, user_id, permit_type, nationality_group, canton, applicant_name, address_line, postal_code, city)
values ('30000000-0000-4000-8000-0000000003a1', '00000000-0000-4000-8000-0000000003a1', 'B', 'EU_EFTA', 'BS',
  'Muster Person', 'Musterweg 1', '9999', 'Musterdorf');

select throws_ok($$ update public.documents set employer_name = repeat('x', 201) where id = '10000000-0000-4000-8000-0000000003a1' $$,
  '23514', null, 'empleador de 200 como máximo');
select throws_ok($$ update public.documents set target_company = repeat('x', 201) where id = '10000000-0000-4000-8000-0000000003a1' $$,
  '23514', null, 'empresa de destino de 200 como máximo');
select throws_ok($$ update public.documents set employer_address = '  ' where id = '10000000-0000-4000-8000-0000000003a1' $$,
  '23514', null, 'dirección vacía no');
select throws_ok($$ update public.permit_profiles set applicant_name = '' where id = '30000000-0000-4000-8000-0000000003a1' $$,
  '23514', null, 'nombre vacío no');
select throws_ok($$ update public.documents set open_ended = true where id = '10000000-0000-4000-8000-0000000003a1' $$,
  '23514', null, 'una nómina no es indefinida');

-- Confirmación masiva: atómica y rechazada si la lista cambió entretanto
select lives_ok($$ update public.documents set verification_status = 'self_declared' where id = '10000000-0000-4000-8000-0000000003a1' $$, 'documento confirmado');
select is((select public.consolidate_entries('10000000-0000-4000-8000-0000000003a1', '{}'::uuid[],
  '[{"entry_type":"normalstunden","accrual_start":"2026-03-01","accrual_end":"2026-03-31","settlement_date":"2026-04-05","quantity":8,"unit":"hours","amount_chf":null}]'::jsonb,
  '{}'::uuid[])), 1, 'inserta y confirma');
select is((select count(*)::int from public.ledger_entries where document_id = '10000000-0000-4000-8000-0000000003a1' and status = 'confirmed'), 1, 'un apunte confirmado');
select throws_ok($$ select public.consolidate_entries('10000000-0000-4000-8000-0000000003a1', '{}'::uuid[],
  '[{"entry_type":"normalstunden","accrual_start":"2026-03-01","accrual_end":"2026-03-31","settlement_date":"2026-04-05","quantity":8,"unit":"hours","amount_chf":null}]'::jsonb,
  '{}'::uuid[]) $$, '40001', null, 'un segundo envío con la lista anterior no duplica');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000003a2","role":"authenticated"}';
select throws_ok($$ select public.consolidate_entries('10000000-0000-4000-8000-0000000003a1', '{}'::uuid[], '[]'::jsonb, '{}'::uuid[]) $$,
  '42501', null, 'no sobre un documento ajeno');
select ok(not (select prosecdef from pg_proc where proname = 'consolidate_entries'), 'se ejecuta con los permisos de quien llama');

-- El reviewer no recibe los datos del solicitante
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000003a1","role":"authenticated"}';
insert into public.case_review_grants (user_id, reviewer_id, permit_id, consent_text_version, expires_at)
values ('00000000-0000-4000-8000-0000000003a1', '00000000-0000-4000-8000-0000000003f1', '30000000-0000-4000-8000-0000000003a1', 'v1', now() + interval '1 day');
set local role reviewer;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000003f1","role":"reviewer"}';
select is((select public.review_permit('30000000-0000-4000-8000-0000000003a1') ->> 'permit_type'), 'B', 'sigue leyendo el permiso');
select ok(not (public.review_permit('30000000-0000-4000-8000-0000000003a1') ?| array['applicant_name','address_line','postal_code','city']),
  'sin datos del solicitante');
reset role;
select is(has_function_privilege('anon', 'public.consolidate_entries(uuid, uuid[], jsonb, uuid[])', 'execute'), false, 'anon no la ejecuta');

select * from finish();
rollback;
