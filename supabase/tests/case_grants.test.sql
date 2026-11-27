-- EARS-SEC-002 (T2.2): acceso del reviewer por caso, con consentimiento, expiración y lectura auditada.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to reviewer; -- solo dentro de esta transacción, para pgTAP
select plan(35);

-- a1/a2: titulares; f1/f2: revisores
insert into auth.users (id, email)
select ('00000000-0000-4000-8000-0000000000' || s)::uuid, s || '@grants.test' from unnest(array['a1','a2','f1','f2']) s;

insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
select ('10000000-0000-4000-8000-0000000000' || s.d)::uuid, ('00000000-0000-4000-8000-0000000000' || s.u)::uuid, 'pdf',
  '00000000-0000-4000-8000-0000000000' || s.u || '/' || s.d || '.pdf', s.t, 'AG ' || s.d, 'BS', '2026-03-01', '2026-03-31'
from (values ('a1','a1','arztzeugnis'), ('a3','a1','lohnabrechnung'), ('b1','a2','arztzeugnis')) as s(d, u, t);
insert into public.permit_profiles (id, user_id, permit_type, nationality_group, canton)
values ('30000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', 'B', 'THIRD_COUNTRY', 'BS');

-- Sin concesión no hay nada que ver
set local role reviewer;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"reviewer"}';
select is_empty($$ select id from public.documents $$, 'sin concesión: ningún documento');
select is_empty($$ select id from public.permit_profiles $$, 'sin concesión: ningún permiso');
select throws_ok($$ select public.review_document('10000000-0000-4000-8000-0000000000a1') $$, '42501', null, 'sin concesión: lectura denegada');

-- El titular concede
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
select lives_ok($$ insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000a1', 'v1', now() + interval '7 days') $$,
  'el titular concede acceso a un documento');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a1', 'v1', now() + interval '1 day') $$,
  '23514', null, 'no hay autoconcesión');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000b1', 'v1', now() + interval '1 day') $$,
  '23503', null, 'no se concede un documento ajeno');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000b1', 'v1', now() + interval '1 day') $$,
  '42501', null, 'no se concede en nombre de otro');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000a3', 'v1', now() + interval '31 days') $$,
  '23514', null, 'expiración máxima 30 días');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', 'v1', now() + interval '1 day') $$,
  '23514', null, 'no existe concesión sin recurso (nada global)');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at, created_at)
  values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000a3', 'v1', now(), now() - interval '2 days') $$,
  '42501', null, 'el titular no fija la fecha de consentimiento');
select throws_ok($$ select public.review_document('10000000-0000-4000-8000-0000000000a1') $$, '42501', null, 'authenticated no ejecuta la lectura de revisión');

-- Un segundo titular no ve concesiones ajenas
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
select is_empty($$ select * from public.case_review_grants $$, 'otro usuario no ve la concesión');

-- Reviewer con concesión
set local role reviewer;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"reviewer"}';
select results_eq($$ select id from public.documents $$, array['10000000-0000-4000-8000-0000000000a1'::uuid], 'solo el documento concedido');
select throws_ok($$ select employer_name from public.documents $$, '42501', null, 'no lee contenido con SELECT directo');
select throws_ok($$ select * from public.permit_profiles $$, '42501', null, 'ni el permiso');
select is((select public.review_document('10000000-0000-4000-8000-0000000000a1') ->> 'employer_name'), 'AG a1', 'lee por la función');
select ok(not (public.review_document('10000000-0000-4000-8000-0000000000a1') ?| array['storage_path','content_sha256']), 'sin ruta ni hash');
select throws_ok($$ select public.review_document('10000000-0000-4000-8000-0000000000a3') $$, '42501', null, 'otro documento del mismo titular, no');
select throws_ok($$ select public.review_permit('30000000-0000-4000-8000-0000000000a1') $$, '42501', null, 'permiso no concedido');
select throws_ok($$ insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000a3', 'v1', now() + interval '1 day') $$,
  '42501', null, 'el reviewer no se concede acceso');
select throws_ok($$ update public.case_review_grants set revoked_at = null $$, '42501', null, 'ni modifica concesiones');

-- Otro reviewer no hereda la concesión
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000f2","role":"reviewer"}';
select is_empty($$ select id from public.documents $$, 'otro reviewer no ve nada');
select throws_ok($$ select public.review_document('10000000-0000-4000-8000-0000000000a1') $$, '42501', null, 'ni lee');

reset role;
select is((select count(*)::int from public.audit_log where action = 'REVIEW_READ'
    and user_id = '00000000-0000-4000-8000-0000000000a1' and actor = '00000000-0000-4000-8000-0000000000f1'
    and row_id = '10000000-0000-4000-8000-0000000000a1' and table_name = 'documents'
    and old_data is null and new_data is null), 2, 'cada lectura queda auditada, sin copia del contenido');

-- Permiso concedido
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
select lives_ok($$ insert into public.case_review_grants (user_id, reviewer_id, permit_id, consent_text_version, expires_at)
  values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', '30000000-0000-4000-8000-0000000000a1', 'v1', now() + interval '1 day') $$,
  'concesión de un permiso');
set local role reviewer;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"reviewer"}';
select is((select public.review_permit('30000000-0000-4000-8000-0000000000a1') ->> 'permit_type'), 'B', 'lee el permiso concedido');

-- Revocación inmediata y definitiva
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
select lives_ok($$ update public.case_review_grants set revoked_at = now() where document_id = '10000000-0000-4000-8000-0000000000a1' $$, 'el titular revoca');
select throws_ok($$ update public.case_review_grants set revoked_at = null where document_id = '10000000-0000-4000-8000-0000000000a1' $$, 'P0001', null, 'no se deshace');
select throws_ok($$ update public.case_review_grants set expires_at = now() + interval '20 days' $$, '42501', null, 'no se prorroga');
select throws_ok($$ delete from public.case_review_grants $$, '42501', null, 'no se borra el rastro');
set local role reviewer;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"reviewer"}';
select throws_ok($$ select public.review_document('10000000-0000-4000-8000-0000000000a1') $$, '42501', null, 'revocada: lectura denegada');
select is_empty($$ update public.documents set verification_status = 'rejected' where id = '10000000-0000-4000-8000-0000000000a1' returning id $$, 'revocada: no actualiza');

-- Expirada
reset role;
insert into public.case_review_grants (user_id, reviewer_id, document_id, consent_text_version, created_at, expires_at)
values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000a3', 'v1', now() - interval '3 days', now() - interval '1 day');
set local role reviewer;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"reviewer"}';
select throws_ok($$ select public.review_document('10000000-0000-4000-8000-0000000000a3') $$, '42501', null, 'expirada: lectura denegada');
select is_empty($$ select id from public.documents $$, 'expirada o revocada: no ve filas');

reset role;
select results_eq($$ select proname::text collate "default" from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
  and prosrc ~* '(insert\s+into|update|delete\s+from)\s+(public\.)?(documents|ledger_entries|permit_profiles)\y' order by 1 $$,
  array['erase_user_data'], 'solo la supresión (service_role) escribe en tablas protegidas');

select * from finish();
rollback;
