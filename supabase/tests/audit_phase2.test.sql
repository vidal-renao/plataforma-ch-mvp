-- Hallazgos de la auditoría Opus sobre T2.2/T2.3.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000d1', 'd1@audit.test'),
  ('00000000-0000-4000-8000-0000000000d2', 'd2@audit.test');
insert into auth.audit_log_entries (id, payload, ip_address) values
  (gen_random_uuid(), '{"action":"login","actor_id":"00000000-0000-4000-8000-0000000000d1","actor_username":"d1@audit.test"}', '10.0.0.1'),
  (gen_random_uuid(), '{"action":"user_deleted","actor_id":"00000000-0000-0000-0000-000000000000","traits":{"user_id":"00000000-0000-4000-8000-0000000000d1","user_email":"d1@audit.test"}}', '10.0.0.1');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000d1","role":"authenticated"}';
set local role service_role;
insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
values ('10000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d1', 'pdf', '00000000-0000-4000-8000-0000000000d1/a.pdf', 'otro', 'AG', 'BS', '2026-03-01', '2026-03-31');
set local role authenticated;

-- M2: toda inserción toma un cerrojo compartido por usuario
select ok(exists (select 1 from pg_locks where locktype = 'advisory' and mode = 'ShareLock' and pid = pg_backend_pid()), 'cerrojo compartido al insertar');

-- M3: nadie puede ocupar la ruta que usará la supresión
set local role service_role;
select throws_ok($$ insert into public.documents (user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('00000000-0000-4000-8000-0000000000d1', 'pdf', '00000000-0000-4000-8000-0000000000d1/erased/10000000-0000-4000-8000-0000000000d1', 'otro', 'AG', 'BS', '2026-03-01', '2026-03-31') $$,
  '23514', null, 'ruta reservada');
set local role authenticated;

-- L4: borrar un permiso revoca la concesión pero conserva el rastro
insert into public.permit_profiles (id, user_id, permit_type, nationality_group, canton)
values ('30000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d1', 'B', 'EU_EFTA', 'BS');
insert into public.case_review_grants (user_id, reviewer_id, permit_id, consent_text_version, expires_at)
values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2', '30000000-0000-4000-8000-0000000000d1', 'v1', now() + interval '1 day');
select lives_ok($$ delete from public.permit_profiles where id = '30000000-0000-4000-8000-0000000000d1' $$, 'el titular borra su permiso');
select results_eq($$ select count(*)::int, count(revoked_at)::int from public.case_review_grants $$, $$ values (1, 1) $$, 'concesión conservada y revocada');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, permit_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2', '30000000-0000-4000-8000-0000000000ff', 'v1', now() + interval '1 day') $$,
  '23503', null, 'el permiso concedido debe existir y ser propio');

-- H1: la limpieza de Auth solo para backend y solo tras la supresión
select throws_ok($$ select public.redact_auth_trail('00000000-0000-4000-8000-0000000000d1') $$, '42501', null, 'authenticated no limpia');
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok($$ select public.redact_auth_trail('00000000-0000-4000-8000-0000000000d1') $$, 'P0001', null, 'sin supresión previa no hay limpieza');
select public.erase_user_data('00000000-0000-4000-8000-0000000000d1');
select lives_ok($$ select public.redact_auth_trail('00000000-0000-4000-8000-0000000000d1') $$, 'limpieza');
reset role;
select ok(exists (select 1 from pg_locks where locktype = 'advisory' and mode = 'ExclusiveLock' and pid = pg_backend_pid()), 'la supresión toma el cerrojo exclusivo');
select is_empty($$ select 1 from auth.audit_log_entries where payload::text ilike '%d1@audit.test%' or (ip_address <> '' and payload::text like '%0000000000d1%') $$,
  'sin email ni IP en los registros de Auth');
select is((select count(*)::int from auth.audit_log_entries where payload::text like '%0000000000d1%'), 2, 'los eventos se conservan');

-- L6: un usuario suprimido no puede ser nombrado reviewer
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000d2","role":"authenticated"}';
insert into public.permit_profiles (id, user_id, permit_type, nationality_group, canton)
values ('30000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000d2', 'B', 'EU_EFTA', 'BS');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, permit_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000d1', '30000000-0000-4000-8000-0000000000d2', 'v1', now() + interval '1 day') $$,
  'P0001', null, 'reviewer suprimido rechazado');

select * from finish();
rollback;
