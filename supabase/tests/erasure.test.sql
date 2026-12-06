-- EARS-SEC-002 (T2.3): supresión nDSG/RGPD compatible con el libro mayor inmutable.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to reviewer;
select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c1', 'c1@erase.test'),
  ('00000000-0000-4000-8000-0000000000c2', 'c2@erase.test'),
  ('00000000-0000-4000-8000-0000000000c9', 'c9@erase.test');

insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, target_company, canton, period_start, period_end)
select ('10000000-0000-4000-8000-0000000000' || u)::uuid, ('00000000-0000-4000-8000-0000000000' || u)::uuid, 'pdf',
  '00000000-0000-4000-8000-0000000000' || u || '/krank-Hans-Muster.pdf', 'arztzeugnis', 'Geheim AG', 'Ziel AG', 'BS', '2026-03-01', '2026-03-31'
from unnest(array['c1','c2']) u;
update public.documents set verification_status = 'self_declared' where user_id = '00000000-0000-4000-8000-0000000000c1';
insert into public.ledger_entries (id, user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit, note) values
  ('20000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000c1', 'krankentaggeld', '2026-03-01', '2026-03-02', '2026-04-05', 16, 'hours', 'Diagnose privada'),
  ('20000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000c1', 'ferien', '2026-03-03', '2026-03-03', '2026-04-05', 8, 'hours', 'propuesta privada');
update public.ledger_entries set status = 'confirmed' where id = '20000000-0000-4000-8000-0000000000c1';
insert into public.permit_profiles (id, user_id, permit_type, nationality_group, canton, employer_restriction)
values ('30000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c1', 'B', 'THIRD_COUNTRY', 'BS', 'Geheim AG');
insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c9', '10000000-0000-4000-8000-0000000000c1', 'v1', now() + interval '1 day');

-- Nadie salvo service_role ejecuta la supresión
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
select throws_ok($$ select public.erase_user_data('00000000-0000-4000-8000-0000000000c1') $$, '42501', null, 'authenticated no ejecuta');
set local role reviewer;
select throws_ok($$ select public.erase_user_data('00000000-0000-4000-8000-0000000000c1') $$, '42501', null, 'reviewer no ejecuta');

-- La marca sola no abre las excepciones
set local role authenticated;
set local app.erasure = '00000000-0000-4000-8000-0000000000c1';
select throws_ok($$ update public.ledger_entries set note = null where id = '20000000-0000-4000-8000-0000000000c1' $$, 'P0001', null, 'authenticated con marca: libro sigue inmutable');
select throws_ok($$ update public.documents set storage_path = '00000000-0000-4000-8000-0000000000c1/x' $$, '42501', null, 'authenticated con marca: ruta inmutable (privilegio de columna, A1)');
select throws_ok($$ update public.audit_log set old_data = null $$, '42501', null, 'authenticated con marca: auditoría inmutable');
set local role service_role;
select throws_ok($$ update public.documents set storage_path = '00000000-0000-4000-8000-0000000000c1/x' $$, 'P0001', null, 'service_role con marca: el trigger de ruta inmutable sigue activo');
set local role authenticated;
set local app.erasure = '';
reset role;
select throws_ok($$ update public.audit_log set old_data = null, new_data = null where user_id = '00000000-0000-4000-8000-0000000000c1' $$, 'P0001', null, 'ni postgres sin marca');
set local app.erasure = '00000000-0000-4000-8000-0000000000c1';
select throws_ok($$ delete from public.audit_log where user_id = '00000000-0000-4000-8000-0000000000c1' $$, 'P0001', null, 'con marca tampoco se borra auditoría');
select throws_ok($$ update public.audit_log set action = 'X' where user_id = '00000000-0000-4000-8000-0000000000c1' $$, 'P0001', null, 'ni se altera el evento');
set local app.erasure = '';

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select lives_ok($$ select public.erase_user_data('00000000-0000-4000-8000-0000000000c1') $$, 'service_role suprime');
select lives_ok($$ select public.erase_user_data('00000000-0000-4000-8000-0000000000c1') $$, 'es repetible');
select throws_ok($$ select public.erase_user_data('00000000-0000-4000-8000-00000000dead') $$, 'P0002', null, 'usuario inexistente');
reset role;

select is((select row(employer_name, target_company, doc_type, content_sha256, verification_status)::text from public.documents where id = '10000000-0000-4000-8000-0000000000c1'),
  '(ERASED,,otro,,rejected)', 'documento anonimizado');
select is((select storage_path from public.documents where id = '10000000-0000-4000-8000-0000000000c1'),
  '00000000-0000-4000-8000-0000000000c1/erased/10000000-0000-4000-8000-0000000000c1', 'nombre de archivo eliminado');
select is((select row(count(*), count(note), sum(quantity))::text from public.ledger_entries where user_id = '00000000-0000-4000-8000-0000000000c1'),
  '(1,0,16.0000)', 'queda el apunte confirmado sin nota; la propuesta se borra');
select is_empty($$ select 1 from public.permit_profiles where user_id = '00000000-0000-4000-8000-0000000000c1' $$, 'permiso eliminado');
select is_empty($$ select 1 from public.audit_log where user_id = '00000000-0000-4000-8000-0000000000c1' and (old_data is not null or new_data is not null) $$,
  'auditoría sin copias de datos');
select ok(exists (select 1 from public.audit_log where user_id = '00000000-0000-4000-8000-0000000000c1' and action = 'ERASURE'), 'queda el evento de supresión');
select is_empty($$ select 1 from public.case_review_grants where user_id = '00000000-0000-4000-8000-0000000000c1' and revoked_at is null $$, 'concesiones revocadas');
select is((select employer_name from public.documents where user_id = '00000000-0000-4000-8000-0000000000c2'), 'Geheim AG', 'otro usuario intacto');
select throws_ok($$ update public.ledger_entries set note = 'x' where id = '20000000-0000-4000-8000-0000000000c1' $$, 'P0001', null, 'la excepción no sobrevive a la función');

-- Un JWT aún válido no puede volver a escribir
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
set local role service_role;
select throws_ok($$ insert into public.documents (user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('00000000-0000-4000-8000-0000000000c1', 'pdf', '00000000-0000-4000-8000-0000000000c1/n.pdf', 'otro', 'X', 'BS', '2026-03-01', '2026-03-31') $$,
  'P0001', null, 'sin documentos nuevos');
set local role authenticated;
select throws_ok($$ insert into public.permit_profiles (user_id, permit_type, nationality_group, canton)
  values ('00000000-0000-4000-8000-0000000000c1', 'B', 'EU_EFTA', 'BS') $$, 'P0001', null, 'sin permisos nuevos');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-4000-8000-0000000000c1/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf') $$,
  'P0001', 'account data was erased', 'sin archivos nuevos');
select ok(exists (select 1 from public.erased_users), 'el titular ve su marca de supresión');

select * from finish();
rollback;
