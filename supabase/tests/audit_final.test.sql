-- Hallazgos de la revisión final de seguridad (T2.10).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000b7', 'b7@final.test');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b7","role":"authenticated"}';

-- la fecha de registro la pone el servidor
set local role service_role;
insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end, created_at)
values ('10000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-0000000000b7', 'pdf', '00000000-0000-4000-8000-0000000000b7/a.pdf', 'otro', 'AG', 'BS', '2026-03-01', '2026-03-31', '2020-01-01');
set local role authenticated;
insert into public.ledger_entries (id, user_id, document_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit, created_at)
values ('20000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-0000000000b7', '10000000-0000-4000-8000-0000000000b7', 'ferien', '2026-03-01', '2026-03-01', '2026-04-05', 1, 'hours', '2099-01-01');
select is((select created_at from public.documents where id = '10000000-0000-4000-8000-0000000000b7'), now(), 'documento: fecha de registro del servidor');
select is((select created_at from public.ledger_entries where id = '20000000-0000-4000-8000-0000000000b7'), now(), 'apunte: fecha de registro del servidor');
select throws_ok($$ select public.is_erased('00000000-0000-4000-8000-0000000000b7') $$, '42883', null, 'no se puede consultar quién fue suprimido');

-- una URL firmada antes de la supresión salta RLS: lo frena un trigger
reset role;
select public.erase_user_data('00000000-0000-4000-8000-0000000000b7');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-4000-8000-0000000000b7/cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.pdf') $$,
  'P0001', 'account data was erased', 'ni saltando RLS se guarda un archivo de un suprimido');
set local role service_role;
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-4000-8000-0000000000b7/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.pdf') $$,
  'P0001', 'account data was erased', 'tampoco con service_role');
reset role;
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-4000-8000-0000000000ff/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff.pdf') $$, 'otros usuarios no se ven afectados');

select * from finish();
rollback;
