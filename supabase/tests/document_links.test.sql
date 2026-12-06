-- T3.1: aislamiento y supresión de los vínculos documento <-> contrato (EARS-LEG-002, EARS-SEC-002).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a7', 'la@example.test'),
  ('00000000-0000-4000-8000-0000000000b7', 'lb@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a7","role":"authenticated"}';

set local role service_role;
insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end)
select i, '00000000-0000-4000-8000-0000000000a7', 'pdf', '00000000-0000-4000-8000-0000000000a7/' || i || '.pdf', t,
  'X AG', 'BS', '2026-03-01', '2026-03-31'
from (values ('d0000000-0000-4000-8000-000000000001'::uuid, 'lohnabrechnung'),
             ('d0000000-0000-4000-8000-000000000002'::uuid, 'einsatzvertrag')) v(i, t);
set local role authenticated;
update public.documents set verification_status = 'self_declared';

select lives_ok($$ insert into public.document_links (user_id, document_id, contract_document_id) values
  ('00000000-0000-4000-8000-0000000000a7', 'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002') $$,
  'el dueño vincula documentos ya confirmados');
select is((select count(*) from public.document_links)::int, 1, 'el dueño lo ve');
select throws_ok($$ insert into public.document_links (user_id, document_id, contract_document_id) values
  ('00000000-0000-4000-8000-0000000000a7', 'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001') $$,
  '23514', null, 'un documento no se vincula consigo mismo');
select throws_ok($$ update public.document_links set document_id = contract_document_id $$, '42501', null, 'sin UPDATE');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b7","role":"authenticated"}';
select is((select count(*) from public.document_links)::int, 0, 'otro usuario no ve el vínculo');
select throws_ok($$ insert into public.document_links (user_id, document_id, contract_document_id) values
  ('00000000-0000-4000-8000-0000000000b7', 'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002') $$,
  '23503', null, 'no puede enlazar documentos ajenos');
select throws_ok($$ insert into public.document_links (user_id, document_id, contract_document_id) values
  ('00000000-0000-4000-8000-0000000000a7', 'd0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'no puede insertar a nombre de otro');
delete from public.document_links;
reset role;
select is((select count(*) from public.document_links where user_id = '00000000-0000-4000-8000-0000000000a7')::int, 1,
  'otro usuario no borra');

select public.erase_user_data('00000000-0000-4000-8000-0000000000a7');
select is((select count(*) from public.document_links where user_id = '00000000-0000-4000-8000-0000000000a7')::int, 0,
  'la supresión borra los vínculos');
select is((select count(*) from public.audit_log where user_id = '00000000-0000-4000-8000-0000000000a7'
  and (old_data is not null or new_data is not null))::int, 0, 'sin copias de datos en auditoría');
select table_privs_are('public', 'document_links', 'anon', array[]::text[], 'anon sin privilegios');

select * from finish();
rollback;
