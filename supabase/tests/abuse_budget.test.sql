-- Gate 1, bloqueador 2: presupuesto del lector y del registro en Postgres (compartido entre instancias).
-- `abuse_budget_take` comprueba y reserva en una sola operación con bloqueo por clave; `abuse_budget_settle`
-- ajusta la reserva al consumo real.
begin;
select plan(24);

-- nadie salvo service_role toca la tabla ni las funciones
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}';
select throws_ok($$ select count(*) from public.abuse_charges $$, '42501', null, 'authenticated no lee los cobros');
select throws_ok($$ insert into public.abuse_charges (key, units) values ('user:x', 1) $$, '42501', null, 'authenticated no inserta cobros');
select throws_ok($$ select public.abuse_budget_take(array['user:x'], array[10], 1, 60000) $$, '42501', null, 'authenticated no reserva (ni agota cupos ajenos)');
select throws_ok($$ select public.abuse_budget_settle(array[1::bigint], 0) $$, '42501', null, 'authenticated no ajusta');
reset role;
set local role anon;
select throws_ok($$ select public.abuse_budget_take(array['user:x'], array[10], 1, 60000) $$, '42501', null, 'anon no reserva');
reset role;
select ok(not has_function_privilege('public', 'public.abuse_budget_take(text[], integer[], integer, integer)', 'execute'), 'PUBLIC no ejecuta take');
select ok(not has_function_privilege('public', 'public.abuse_budget_settle(bigint[], integer)', 'execute'), 'PUBLIC no ejecuta settle');
select ok(not exists (select 1 from pg_proc where proname like 'abuse_budget_%' and prosecdef), 'SECURITY INVOKER: sin privilegios elevados');
select ok(not has_sequence_privilege('authenticated', 'public.abuse_charges_id_seq', 'usage'), 'la secuencia tampoco es de la API');

set local role service_role;
-- validación de parámetros
select throws_ok($$ select public.abuse_budget_take(array['user:a'], array[null::integer], 1, 60000) $$, '22023', null, 'límite nulo');
select throws_ok($$ select public.abuse_budget_take(array['user:a'], array[0], 1, 60000) $$, '22023', null, 'límite cero o negativo');
select throws_ok($$ select public.abuse_budget_take(array[null::text], array[5], 1, 60000) $$, '22023', null, 'clave nula');
select throws_ok($$ select public.abuse_budget_take(null, null, 1, 60000) $$, '22023', null, 'sin claves');
select throws_ok($$ select public.abuse_budget_take(array['user:a'], array[1, 2], 1, 60000) $$, '22023', null, 'claves y límites emparejados');
select throws_ok($$ select public.abuse_budget_take(array['user:a'], array[5], 0, 60000) $$, '22023', null, 'unidades fuera de rango');
select throws_ok($$ select public.abuse_budget_take(array['user:a'], array[5], 1, 7200000) $$, '22023', null, 'ventana de una hora como máximo');

-- reservar, rechazar con espera exacta y ajustar
select is((public.abuse_budget_take(array['user:a', 'ip:h'], array[1000, 5000], 600, 60000) ->> 'retry_after')::int, 0, 'primera reserva aceptada');
select is(jsonb_array_length(public.abuse_budget_take(array['user:a'], array[1000], 400, 60000) -> 'ids'), 1, 'devuelve los ids reservados');
select ok((public.abuse_budget_take(array['user:a'], array[1000], 1, 60000) ->> 'retry_after')::int between 1 and 60,
  'agotado: rechaza sin reservar');
select is((select sum(units)::int from public.abuse_charges where key = 'user:a'), 1000, 'el rechazo no cobra');
select lives_ok($$ select public.abuse_budget_settle(array(select id from public.abuse_charges where key = 'user:a'), 100) $$, 'ajuste al consumo real');
select is((public.abuse_budget_take(array['user:a'], array[1000], 1, 60000) ->> 'retry_after')::int, 0, 'tras ajustar vuelve a haber cupo');
select throws_ok($$ select public.abuse_budget_settle(array[1::bigint], -1) $$, '22023', null, 'ajuste fuera de rango');
reset role;

-- retención mínima: lo que pasa de una hora se borra (claves seudonimizadas, pero datos personales)
insert into public.abuse_charges (key, units, charged_at) values ('ip:viejo', 1, now() - interval '61 minutes');
set local role service_role;
select public.abuse_budget_take(array['user:b'], array[5], 1, 60000);
reset role;
select is((select count(*)::int from public.abuse_charges where key = 'ip:viejo'), 0, 'retención máxima de una hora');

select * from finish();
rollback;
