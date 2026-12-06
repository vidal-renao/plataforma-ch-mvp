-- Fase 3.1 (T3.7, T3.8, T3.10): contratos indefinidos, Kündigung, nuevos conceptos y datos del solicitante.
begin;
select plan(12);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000e1', 'gate0@example.test');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000e1","role":"authenticated"}';

set local role service_role;
select lives_ok($$ insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end, open_ended, employer_address)
  values ('20000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e1', 'pdf', '00000000-0000-4000-8000-0000000000e1/a.pdf', 'einsatzvertrag', 'A AG', 'BS', '2026-01-01', null, true, 'Weg 1, 4000 Basel') $$,
  'contrato indefinido sin final');
set local role authenticated;
set local role service_role;
select throws_ok($$ insert into public.documents (user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('00000000-0000-4000-8000-0000000000e1', 'pdf', '00000000-0000-4000-8000-0000000000e1/b.pdf', 'einsatzvertrag', 'A AG', 'BS', '2026-01-01', null) $$,
  '23514', null, 'sin marca de indefinido el final es obligatorio');
set local role authenticated;
set local role service_role;
select throws_ok($$ insert into public.documents (user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end, open_ended)
  values ('00000000-0000-4000-8000-0000000000e1', 'pdf', '00000000-0000-4000-8000-0000000000e1/c.pdf', 'lohnabrechnung', 'A AG', 'BS', '2026-01-01', null, true) $$,
  '23514', null, 'una nómina no puede ser indefinida');
set local role authenticated;
set local role service_role;
select lives_ok($$ insert into public.documents (user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('00000000-0000-4000-8000-0000000000e1', 'pdf', '00000000-0000-4000-8000-0000000000e1/d.pdf', 'termination_notice', 'A AG', 'BS', '2026-02-01', '2026-02-06') $$,
  'carta de despido');
set local role authenticated;

select lives_ok($$ insert into public.ledger_entries (user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit)
  select '00000000-0000-4000-8000-0000000000e1', '20000000-0000-4000-8000-0000000000e1', t, '2026-01-01', '2026-01-31', '2026-02-05', 10, 'chf'
  from unnest(array['dreizehnter','feiertag','ferien_rueckbehalt','zulage']) t $$, 'conceptos nuevos en CHF');
select throws_ok($$ insert into public.ledger_entries (user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit)
  values ('00000000-0000-4000-8000-0000000000e1', '20000000-0000-4000-8000-0000000000e1', 'zulage', '2026-01-01', '2026-01-31', '2026-02-05', 1, 'hours') $$,
  '23514', null, 'un suplemento nunca son horas (EARS-LEG-001)');

select lives_ok($$ insert into public.permit_profiles (user_id, permit_type, nationality_group, canton, applicant_name, address_line, postal_code, city)
  values ('00000000-0000-4000-8000-0000000000e1', 'B', 'EU_EFTA', 'BS', 'Muster Person', 'Musterweg 1', '4000', 'Basel') $$,
  'datos opcionales del solicitante');
select lives_ok($$ update public.permit_profiles set city = 'Riehen' where user_id = '00000000-0000-4000-8000-0000000000e1' $$,
  'el solicitante se puede actualizar');

reset role;
select lives_ok($$ select public.erase_user_data('00000000-0000-4000-8000-0000000000e1') $$, 'la supresión admite contratos indefinidos');
select is((select count(*)::int from public.documents where user_id = '00000000-0000-4000-8000-0000000000e1' and (employer_address is not null or open_ended)),
  0, 'dirección y marca de indefinido suprimidas');
select is((select count(*)::int from public.permit_profiles where user_id = '00000000-0000-4000-8000-0000000000e1'), 0, 'datos del solicitante suprimidos');
select is((select count(*)::int from public.audit_log where user_id = '00000000-0000-4000-8000-0000000000e1' and (old_data is not null or new_data is not null)),
  0, 'sin copias de datos personales en auditoría');

select * from finish();
rollback;
