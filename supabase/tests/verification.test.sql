-- Verificación híbrida en 3 niveles: EARS-DOC-002, EARS-LEG-002/003, EARS-SEC-002.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to reviewer; -- solo dentro de esta transacción, para pgTAP
select plan(40);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000e1', 'e@example.test'),
  ('00000000-0000-4000-8000-0000000000f1', 'f@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000e1","role":"authenticated"}';

set local role service_role;
insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
select ('10000000-0000-4000-8000-0000000000e' || n)::uuid, '00000000-0000-4000-8000-0000000000e1', 'pdf',
  '00000000-0000-4000-8000-0000000000e1/' || repeat(n::text, 64) || '.pdf', 'einsatzvertrag', 'AG', 'BS', '2026-03-01', '2026-03-31'
from generate_series(1, 4) n;
set local role authenticated;
insert into storage.objects (bucket_id, name) values
  ('documents', '00000000-0000-4000-8000-0000000000e1/1111111111111111111111111111111111111111111111111111111111111111.pdf'),
  ('documents', '00000000-0000-4000-8000-0000000000e1/2222222222222222222222222222222222222222222222222222222222222222.pdf');
insert into public.permit_profiles (id, user_id, permit_type, nationality_group, canton)
values ('30000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e1', 'B', 'THIRD_COUNTRY', 'BS');

-- El usuario no puede subir de nivel por sí mismo
select throws_ok($$ update public.documents set verification_status = 'officially_verified' where id = '10000000-0000-4000-8000-0000000000e1' $$,
  'P0001', null, 'usuario: no officially_verified');
select throws_ok($$ update public.documents set verification_status = 'document_backed' where id = '10000000-0000-4000-8000-0000000000e1' $$,
  'P0001', null, 'usuario: no document_backed (el hash lo calcula el backend)');
select throws_ok($$ update public.documents set content_sha256 = repeat('a', 64) where id = '10000000-0000-4000-8000-0000000000e1' $$,
  '42501', null, 'usuario: no escribe el hash');
select throws_ok($$ update public.documents set verification_status = 'rejected' where id = '10000000-0000-4000-8000-0000000000e1' $$,
  'P0001', null, 'usuario: no rechaza');
select lives_ok($$ update public.documents set verification_status = 'self_declared' where id = '10000000-0000-4000-8000-0000000000e4' $$,
  'usuario confirma sin archivo: self_declared');
select throws_ok($$ update public.permit_profiles set back_side_verified = true $$, '42501', null, 'usuario: no back_side_verified');
select throws_ok($$ update public.permit_profiles set work_authorized = true $$, '42501', null, 'usuario: no work_authorized');
select throws_ok($$ insert into public.permit_profiles (user_id, permit_type, nationality_group, canton, back_side_verified)
  values ('00000000-0000-4000-8000-0000000000e1', 'C', 'EU_EFTA', 'BS', true) $$, '42501', null, 'tampoco al insertar (reverso)');
select throws_ok($$ insert into public.permit_profiles (user_id, permit_type, nationality_group, canton, work_authorized)
  values ('00000000-0000-4000-8000-0000000000e1', 'C', 'EU_EFTA', 'BS', true) $$, '42501', null, 'tampoco al insertar (trabajo)');
set local role service_role;
select throws_ok($$ insert into public.documents (user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
  values ('00000000-0000-4000-8000-0000000000e1', 'pdf', '00000000-0000-4000-8000-0000000000e1/../x.pdf', 'otro', 'X', 'BS', '2026-03-01', '2026-03-31') $$,
  '23514', null, 'ruta sin segmentos relativos');
set local role authenticated;

select throws_ok($$ update public.documents set verification_status = 'self_declared' where id = '10000000-0000-4000-8000-0000000000e2' $$,
  'P0001', null, 'con archivo adjunto no cabe autodeclarar (duplicados)');
select throws_ok($$ insert into public.ledger_entries (id, user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit)
  values ('20000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000e1', '10000000-0000-4000-8000-0000000000e2', 'normalstunden', '2026-03-01', '2026-03-01', '2026-04-05', 1, 'hours');
  update public.ledger_entries set status = 'confirmed' where id = '20000000-0000-4000-8000-0000000000e2' $$,
  'P0001', null, 'no se confirman apuntes de un documento sin confirmar');
select lives_ok($$ update public.documents set verification_status = 'self_declared' where id = '10000000-0000-4000-8000-0000000000e3' $$, 'sin archivo sí');

-- Un claim "reviewer" falsificado no cambia el rol de base de datos
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000e1","role":"reviewer","app_metadata":{"role":"reviewer"}}';
select throws_ok($$ update public.documents set verification_status = 'officially_verified' where id = '10000000-0000-4000-8000-0000000000e1' $$,
  'P0001', null, 'claim falsificado sin efecto');

-- Backend (service_role)
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok($$ update public.documents set verification_status = 'document_backed' where id = '10000000-0000-4000-8000-0000000000e1' $$,
  '23514', null, 'document_backed exige hash');
select throws_ok($$ update public.documents set verification_status = 'document_backed', content_sha256 = repeat('c', 64) where id = '10000000-0000-4000-8000-0000000000e3' $$,
  'P0001', null, 'document_backed exige archivo en Storage');
select lives_ok($$ update public.documents set verification_status = 'document_backed', content_sha256 = repeat('a', 64) where id = '10000000-0000-4000-8000-0000000000e1' $$,
  'el backend respalda con hash');
select throws_ok($$ update public.documents set verification_status = 'document_backed', content_sha256 = repeat('a', 64) where id = '10000000-0000-4000-8000-0000000000e2' $$,
  '23505', null, 'mismo contenido con otro nombre bloqueado');
select throws_ok($$ update public.documents set content_sha256 = repeat('b', 64) where id = '10000000-0000-4000-8000-0000000000e1' $$,
  'P0001', null, 'el hash no se reescribe');
select throws_ok($$ update public.documents set verification_status = 'officially_verified' where id = '10000000-0000-4000-8000-0000000000e2' $$,
  'P0001', null, 'no se verifica lo que el usuario no ha confirmado');

-- Reviewer: desde T2.2 necesita una concesión activa por recurso
reset role;
insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at)
select user_id, '00000000-0000-4000-8000-0000000000f1', id, 'v1', now() + interval '1 day'
  from public.documents where user_id = '00000000-0000-4000-8000-0000000000e1';
insert into public.case_review_grants (user_id, reviewer_id, permit_id, consent_text_version, expires_at)
select user_id, '00000000-0000-4000-8000-0000000000f1', id, 'v1', now() + interval '1 day'
  from public.permit_profiles where user_id = '00000000-0000-4000-8000-0000000000e1';
set local role reviewer;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"reviewer"}';
select lives_ok($$ update public.documents set verification_status = 'officially_verified' where id = '10000000-0000-4000-8000-0000000000e1' $$, 'reviewer verifica');
select is((select public.review_document('10000000-0000-4000-8000-0000000000e1') ->> 'verification_status'), 'officially_verified', 'queda verificado');
select lives_ok($$ update public.permit_profiles set back_side_verified = true, work_authorized = true where id = '30000000-0000-4000-8000-0000000000e1' $$, 'reviewer marca permiso');
select is((select (p ->> 'back_side_verified')::boolean and (p ->> 'work_authorized')::boolean
  from public.review_permit('30000000-0000-4000-8000-0000000000e1') p), true, 'queda marcado');
select throws_ok($$ update public.documents set employer_name = 'x' $$, '42501', null, 'reviewer no edita datos');
select throws_ok($$ update public.permit_profiles set canton = 'ZH' $$, '42501', null, 'reviewer no edita el permiso');
select throws_ok($$ delete from public.permit_profiles $$, '42501', null, 'reviewer no borra');
select throws_ok($$ select * from public.ledger_entries $$, '42501', null, 'reviewer no lee el libro mayor');
select throws_ok($$ select * from storage.objects $$, '42501', null, 'reviewer no lee archivos');
select throws_ok($$ update public.documents set verification_status = 'officially_verified' where id = '10000000-0000-4000-8000-0000000000e3' $$,
  'P0001', null, 'sin archivo respaldado no hay verificación oficial');
set local request.jwt.claims = '{"role":"reviewer"}';
select is_empty($$ select id from public.documents $$, 'reviewer sin sub no ve nada');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000e1","role":"reviewer"}';
select is_empty($$ update public.permit_profiles set work_authorized = false where id = '30000000-0000-4000-8000-0000000000e1' returning 1 $$,
  'nadie se revisa a sí mismo');

-- El usuario, tras la revisión
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000e1","role":"authenticated"}';
select throws_ok($$ update public.documents set verification_status = 'rejected' where id = '10000000-0000-4000-8000-0000000000e1' $$,
  'P0001', null, 'usuario no deshace la verificación');
select lives_ok($$ update public.permit_profiles set valid_until = '2030-01-01' where id = '30000000-0000-4000-8000-0000000000e1' $$, 'usuario cambia vigencia');
select is((select back_side_verified from public.permit_profiles where id = '30000000-0000-4000-8000-0000000000e1'), false, 'el cambio anula el reverso verificado');
select is((select work_authorized from public.permit_profiles where id = '30000000-0000-4000-8000-0000000000e1'), null::boolean, 'y la autorización de trabajo');
select ok(exists (select 1 from public.audit_log where db_role = 'reviewer' and actor = '00000000-0000-4000-8000-0000000000f1'), 'auditoría del reviewer visible para el dueño');

reset role;
select ok(not has_table_privilege('anon', 'public.documents', 'select'), 'anon sigue sin acceso');
select ok(not pg_has_role('authenticated', 'reviewer', 'member'), 'authenticated no es miembro de reviewer');

select results_eq($$ select proname::text collate "default" from pg_proc where pronamespace = 'public'::regnamespace and prosecdef order by 1 $$,
  array['documents_claim_orphans', 'documents_release_claims', 'erase_user_data', 'redact_auth_trail', 'reject_claimed_document_object', 'reject_document_object_abuse', 'reject_erased_reviewer', 'reject_erased_storage', 'reject_registered_object_delete', 'review_document', 'review_permit', 'write_audit'], 'lista cerrada de funciones SECURITY DEFINER');

select * from finish();
rollback;
