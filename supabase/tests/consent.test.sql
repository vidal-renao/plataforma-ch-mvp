-- Consentimiento para la extracción externa (nDSG/RGPD art. 7.1: debe poder demostrarse).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000ca1', 'ca1@consent.test'),
  ('00000000-0000-4000-8000-000000000ca2', 'ca2@consent.test');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000ca1","role":"authenticated"}';
set local role service_role;
insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
values ('10000000-0000-4000-8000-000000000ca1', '00000000-0000-4000-8000-000000000ca1', 'pdf', '00000000-0000-4000-8000-000000000ca1/a.pdf', 'otro', 'AG', 'BS', '2026-03-01', '2026-03-31');
set local role authenticated;

select lives_ok($$ insert into public.extraction_consents (user_id, document_id, provider, region, consent_text_version)
  values ('00000000-0000-4000-8000-000000000ca1', '10000000-0000-4000-8000-000000000ca1', 'bedrock-eu', 'eu-west-1', 'v1') $$, 'el titular consiente');
select throws_ok($$ insert into public.extraction_consents (user_id, document_id, provider, region, consent_text_version)
  values ('00000000-0000-4000-8000-000000000ca1', '10000000-0000-4000-8000-000000000ca1', 'bedrock-eu', 'us-east-1', 'v1') $$, '23514', null, 'solo Irlanda');
select throws_ok($$ insert into public.extraction_consents (user_id, document_id, provider, region, consent_text_version, created_at)
  values ('00000000-0000-4000-8000-000000000ca1', '10000000-0000-4000-8000-000000000ca1', 'bedrock-eu', 'eu-west-1', 'v1', '2020-01-01') $$, '42501', null, 'la fecha la pone el servidor');
select throws_ok($$ update public.extraction_consents set consent_text_version = 'x' $$, '42501', null, 'no se modifica');
select throws_ok($$ delete from public.extraction_consents $$, '42501', null, 'no se borra');
select throws_ok($$ insert into public.extraction_consents (user_id, document_id, provider, region, consent_text_version)
  values ('00000000-0000-4000-8000-000000000ca1', '10000000-0000-4000-8000-000000000ca1', 'bedrock-eu', 'eu-central-1', 'v1') $$, '23514', null, 'Frankfurt ya no se admite');
select ok(exists (select 1 from public.audit_log where table_name = 'extraction_consents' and action = 'INSERT'), 'queda auditado');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000ca2","role":"authenticated"}';
select is_empty($$ select * from public.extraction_consents $$, 'otro usuario no lo ve');
select throws_ok($$ insert into public.extraction_consents (user_id, document_id, provider, region, consent_text_version)
  values ('00000000-0000-4000-8000-000000000ca2', '10000000-0000-4000-8000-000000000ca1', 'bedrock-eu', 'eu-west-1', 'v1') $$, '23503', null, 'ni consiente por un documento ajeno');
select throws_ok($$ insert into public.extraction_consents (user_id, document_id, provider, region, consent_text_version)
  values ('00000000-0000-4000-8000-000000000ca1', '10000000-0000-4000-8000-000000000ca1', 'bedrock-eu', 'eu-west-1', 'v1') $$, '42501', null, 'ni en nombre de otro');

reset role;
select public.erase_user_data('00000000-0000-4000-8000-000000000ca1');
select throws_ok($$ insert into public.extraction_consents (user_id, document_id, provider, region, consent_text_version)
  values ('00000000-0000-4000-8000-000000000ca1', '10000000-0000-4000-8000-000000000ca1', 'bedrock-eu', 'eu-west-1', 'v1') $$, 'P0001', null, 'sin consentimientos tras la supresión');

select * from finish();
rollback;
