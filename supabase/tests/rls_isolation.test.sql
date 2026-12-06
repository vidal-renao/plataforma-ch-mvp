-- EARS-SEC-002 / EARS-FLT-003 / EARS-DOC-002: aislamiento RLS y libro mayor append-only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.test'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.test');

select is(
  (select count(*)::int from pg_tables where schemaname = 'public'
     and tablename in ('documents','ledger_entries','permit_profiles','audit_log') and rowsecurity),
  4, 'RLS activo en las 4 tablas');
select is((select public from storage.buckets where id = 'documents'), false, 'bucket privado');

-- Usuario A
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';

set local role service_role;
select lives_ok($$ insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', 'pdf',
  '00000000-0000-4000-8000-00000000000a/dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd.pdf', 'lohnabrechnung', 'Temporär AG', 'BS', '2026-03-01', '2026-03-31') $$, 'A crea documento');
set local role authenticated;
select lives_ok($$ insert into public.ledger_entries (id, user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit)
  values ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001',
  'normalstunden', '2026-03-01', '2026-03-20', '2026-04-05', 120, 'hours') $$, 'A crea apunte propuesto');
select throws_ok($$ insert into public.ledger_entries (user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit, status)
  values ('00000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', 'normalstunden', '2026-03-01', '2026-03-01', '2026-04-05', 1, 'hours', 'confirmed') $$,
  'P0001', null, 'no se puede insertar ya confirmado');
select lives_ok($$ insert into public.permit_profiles (user_id, permit_type, nationality_group, canton)
  values ('00000000-0000-4000-8000-00000000000a', 'B', 'EU_EFTA', 'BS') $$, 'A crea permiso');
update public.documents set verification_status = 'self_declared';
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-4000-8000-00000000000a/dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd.pdf') $$, 'A sube a su carpeta');
select lives_ok($$ update public.ledger_entries set status = 'confirmed' where id = '20000000-0000-4000-8000-000000000001' $$, 'A confirma');
select is((select status from public.ledger_entries where id = '20000000-0000-4000-8000-000000000001'), 'confirmed', 'queda confirmado');
select throws_ok($$ update public.ledger_entries set quantity = 1 where id = '20000000-0000-4000-8000-000000000001' $$, 'P0001', null, 'confirmado no se actualiza');
select throws_ok($$ delete from public.ledger_entries where id = '20000000-0000-4000-8000-000000000001' $$, 'P0001', null, 'confirmado no se borra');
select throws_ok($$ update public.documents set storage_path = 'x' $$, '42501', null, 'la ruta del original no la cambia el usuario (privilegio de columna, A1)');
select throws_ok($$ insert into public.documents (user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('00000000-0000-4000-8000-00000000000a', 'pdf', '00000000-0000-4000-8000-00000000000a/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.pdf', 'lohnabrechnung', 'AG', 'BS', '2026-03-01', '2026-03-31') $$,
  '42501', null, 'el usuario no registra documentos (solo el backend, A1)');
set local role service_role;
select throws_ok($$ update public.documents set storage_path = 'x' $$, 'P0001', null, 'enlace al original inmutable también para el backend');
set local role authenticated;
select ok((select count(*) from public.audit_log) >= 4, 'A ve su auditoría');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'auditoría no se borra');
select throws_ok($$ truncate public.ledger_entries $$, '42501', null, 'sin TRUNCATE');

-- Usuario B
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}';

select is_empty($$ select * from public.documents $$, 'B no lee documentos de A');
select is_empty($$ select * from public.ledger_entries $$, 'B no lee apuntes de A');
select is_empty($$ select * from public.permit_profiles $$, 'B no lee permisos de A');
select is_empty($$ select * from public.audit_log $$, 'B no lee auditoría de A');
select is_empty($$ select * from storage.objects where bucket_id = 'documents' $$, 'B no ve archivos de A');
select is_empty($$ update public.documents set employer_name = 'x' returning 1 $$, 'B no actualiza documentos de A');
select is_empty($$ delete from public.permit_profiles returning 1 $$, 'B no borra permisos de A');
select throws_ok($$ insert into public.permit_profiles (user_id, permit_type, nationality_group, canton)
  values ('00000000-0000-4000-8000-00000000000a', 'C', 'EU_EFTA', 'BS') $$, '42501', null, 'B no inserta como A');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-4000-8000-00000000000a/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.pdf') $$,
  '42501', null, 'B no sube a la carpeta de A');
select throws_ok($$ insert into public.ledger_entries (user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit)
  values ('00000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-000000000001', 'normalstunden', '2026-03-01', '2026-03-01', '2026-04-05', 1, 'hours') $$,
  '23503', null, 'B no enlaza al documento de A');
set local role service_role;
select lives_ok($$ insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000b', 'pdf',
  '00000000-0000-4000-8000-00000000000b/doc.pdf', 'lohnabrechnung', 'X', 'BS', '2026-03-01', '2026-03-31') $$, 'B crea documento propio');
set local role authenticated;
select throws_ok($$ insert into public.ledger_entries (user_id, document_id, parent_entry_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit)
  values ('00000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'normalstunden', '2026-03-01', '2026-03-01', '2026-04-05', -1, 'hours') $$,
  '23503', null, 'B no enlaza al apunte de A');
set local role service_role;
select throws_ok($$ insert into public.documents (user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('00000000-0000-4000-8000-00000000000b', 'pdf', '00000000-0000-4000-8000-00000000000a/dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd.pdf', 'otro', 'X', 'BS', '2026-03-01', '2026-03-31') $$,
  '23514', null, 'B no apunta a un archivo de A');
set local role authenticated;

select is_empty($$ update public.ledger_entries set note = 'x' returning 1 $$, 'B no actualiza apuntes de A');
select is_empty($$ delete from public.ledger_entries returning 1 $$, 'B no borra apuntes de A');

-- anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$ select * from public.documents $$, '42501', null, 'anon sin acceso');
select throws_ok($$ select * from public.ledger_entries $$, '42501', null, 'anon sin acceso al libro mayor');
select is_empty($$ select * from storage.objects where bucket_id = 'documents' $$, 'anon no ve archivos');

-- También roles privilegiados
reset role;
select throws_ok($$ update public.ledger_entries set quantity = 1 where id = '20000000-0000-4000-8000-000000000001' $$, 'P0001', null, 'trigger protege también al propietario');
select throws_ok($$ truncate public.ledger_entries cascade $$, 'P0001', null, 'trigger bloquea TRUNCATE');

select * from finish();
rollback;
