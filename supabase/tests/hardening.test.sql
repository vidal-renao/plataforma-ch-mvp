-- Hallazgos de la auditoría: EARS-LEG-002, EARS-DOC-002, EARS-FLT-002/003, EARS-SEC-002.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c1', 'c@example.test'),
  ('00000000-0000-4000-8000-0000000000d1', 'd@example.test');

create function pg_temp.doc(n int, path text, status text default 'pending') returns text language sql as $f$
  select format($q$insert into public.documents (id, user_id, source_type, storage_path, doc_type, employer_name, canton, period_start, period_end, verification_status)
    values ('10000000-0000-4000-8000-0000000000%s', '00000000-0000-4000-8000-0000000000c1', 'pdf',
    '00000000-0000-4000-8000-0000000000c1/%s', 'einsatzvertrag', 'AG', 'BS', '2026-03-01', '2026-03-31', '%s')$q$, lpad(n::text, 2, '0'), path, status)
$f$;
create function pg_temp.entry(n int, qty numeric, parent int default null, day text default '2026-03-10', kind text default 'normalstunden', unit text default 'hours', status text default 'proposed')
returns text language sql as $f$
  select format($q$insert into public.ledger_entries (id, user_id, document_id, parent_entry_id, entry_type, accrual_start, accrual_end, settlement_date, quantity, unit, status)
    values ('20000000-0000-4000-8000-0000000000%s', '00000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-000000000001', %s,
    %L, %L, %L, '2026-04-05', %s, %L, %L)$q$, lpad(n::text, 2, '0'),
    case when parent is null then 'null' else quote_literal('20000000-0000-4000-8000-0000000000' || lpad(parent::text, 2, '0')) end,
    kind, day, day, qty, unit, status)
$f$;
create function pg_temp.confirm(n int) returns text language sql as $f$
  select format($q$update public.ledger_entries set status = 'confirmed' where id = '20000000-0000-4000-8000-0000000000%s'$q$, lpad(n::text, 2, '0'))
$f$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}';

set local role service_role;
select throws_ok(pg_temp.doc(9, 'v.pdf', 'verified'), 'P0001', null, 'un documento nace pendiente');
set local role authenticated;
set local role service_role;
select lives_ok(pg_temp.doc(1, 'a.pdf'), 'alta pendiente');
set local role authenticated;
set local role service_role;
select throws_ok(pg_temp.doc(2, 'a.pdf'), '23505', null, 'el mismo original no se registra dos veces');
set local role authenticated;
select throws_ok($$ update public.documents set verification_status = 'officially_verified' $$, 'P0001', null, 'sin autoverificación');
select lives_ok($$ update public.documents set verification_status = 'self_declared' $$, 'confirmación explícita');
select throws_ok($$ update public.documents set period_start = '2020-01-01' $$, 'P0001', null, 'datos confirmados congelados');
select throws_ok($$ update public.documents set verification_status = 'pending' $$, 'P0001', null, 'no vuelve a pendiente');

select lives_ok(pg_temp.entry(1, 160), 'original propuesto');
select lives_ok(pg_temp.entry(2, -8, 1), 'storno propuesto');
select throws_ok(pg_temp.confirm(2), 'P0001', null, 'no se confirma con el original sin confirmar');
select throws_ok($$ update public.ledger_entries set parent_entry_id = null, quantity = 1 where id = '20000000-0000-4000-8000-000000000002' $$,
  'P0001', null, 'el enlace al original es inmutable');
select lives_ok(pg_temp.confirm(1), 'confirma original');
select lives_ok(pg_temp.confirm(2), 'confirma storno');
select throws_ok(pg_temp.entry(3, -1, 2), 'P0001', null, 'una corrección enlaza al original, no a otra corrección');
select throws_ok(pg_temp.entry(4, -1, 1, '2026-07-01'), 'P0001', null, 'devengo dentro del original');
select throws_ok(pg_temp.entry(5, -8), '23514', null, 'negativo sin original');
select lives_ok(pg_temp.entry(6, -200, 1), 'storno excesivo propuesto');
select throws_ok(pg_temp.confirm(6), 'P0001', null, 'el neto no puede quedar negativo');
select throws_ok(pg_temp.entry(7, 8, null, '2026-03-10', 'normalstunden', 'chf'), '23514', null, 'unidad no admitida');

select ok((select bool_and(new_data is not null and case
    -- A1: el alta de un documento la hace el backend; el dueño queda en user_id y el rol en db_role
    when db_role = 'service_role' then table_name = 'documents' and action = 'INSERT' and user_id = '00000000-0000-4000-8000-0000000000c1'
    else actor = '00000000-0000-4000-8000-0000000000c1' and db_role = 'authenticated' end)
  from public.audit_log), 'auditoría con actor y valores (alta de documentos: backend, con dueño)');

set local role service_role;
select throws_ok(pg_temp.entry(8, 1, null, '2026-03-10', 'normalstunden', 'hours', 'confirmed'), 'P0001', null,
  'ni service_role inserta confirmado');

reset role;
select throws_ok($$ delete from public.audit_log $$, 'P0001', null, 'auditoría append-only');

select * from finish();
rollback;
