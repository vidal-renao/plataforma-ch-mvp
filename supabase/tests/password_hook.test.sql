-- Gate 1: hook "Password Verification Attempt" de Supabase. Límite de fallos por cuenta DENTRO de GoTrue: cubre
-- también POST /auth/v1/token directo (la clave anon es pública), que no pasa por la acción de servidor.
begin;
select plan(28);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000d1', 'd1@hook.test'),
  ('00000000-0000-4000-8000-0000000000d2', 'd2@hook.test');

-- solo GoTrue (supabase_auth_admin) ejecuta el hook y toca los fallos
select ok(has_function_privilege('supabase_auth_admin', 'public.hook_password_verification_attempt(jsonb)', 'execute'), 'GoTrue ejecuta el hook');
select ok(not has_function_privilege('public', 'public.hook_password_verification_attempt(jsonb)', 'execute'), 'PUBLIC no lo ejecuta');
select ok(not has_function_privilege('authenticated', 'public.hook_password_verification_attempt(jsonb)', 'execute'), 'authenticated no lo ejecuta');
select ok(not has_function_privilege('anon', 'public.hook_password_verification_attempt(jsonb)', 'execute'), 'anon no lo ejecuta');
select ok(not exists (select 1 from pg_proc where proname = 'hook_password_verification_attempt' and prosecdef), 'SECURITY INVOKER');
-- lo que GoTrue necesita también en el proyecto remoto, y nada para la API ni service_role
select ok(has_schema_privilege('supabase_auth_admin', 'public', 'usage'), 'GoTrue usa el esquema public');
select ok(has_table_privilege('supabase_auth_admin', 'public.auth_password_failures', 'insert'), 'GoTrue registra fallos');
select ok(has_sequence_privilege('supabase_auth_admin', 'public.auth_password_failures_id_seq', 'usage'), 'GoTrue usa la secuencia');
select ok(not has_table_privilege('service_role', 'public.auth_password_failures', 'select'), 'service_role no lee los fallos');
select ok(not has_sequence_privilege('service_role', 'public.auth_password_failures_id_seq', 'usage'), 'service_role no usa la secuencia');
select ok(not has_function_privilege('service_role', 'public.hook_password_verification_attempt(jsonb)', 'execute'), 'service_role no ejecuta el hook');
-- recuperación: el servidor borra los fallos de la cuenta tras fijar la contraseña, sin leer nada más
select ok(has_table_privilege('service_role', 'public.auth_password_failures', 'delete'), 'service_role borra fallos (recuperación)');
select ok(has_column_privilege('service_role', 'public.auth_password_failures', 'user_id', 'select'), 'filtrando solo por cuenta');
select ok(not has_column_privilege('service_role', 'public.auth_password_failures', 'failed_at', 'select'), 'sin leer cuándo falló');
set local role authenticated;
select throws_ok($$ select count(*) from public.auth_password_failures $$, '42501', null, 'authenticated no lee los fallos');
reset role;
set local role anon;
select throws_ok($$ insert into public.auth_password_failures (user_id) values ('00000000-0000-4000-8000-0000000000d1') $$, '42501', null, 'anon no inserta fallos');
reset role;

-- como propietario: postgres no puede adoptar el rol de GoTrue; sus permisos se comprueban arriba
-- un acceso correcto no cuenta; los fallos sí
select is(public.hook_password_verification_attempt('{"valid":true}') ->> 'decision', 'reject', 'evento sin cuenta: rechaza (cerrado)');
select is(public.hook_password_verification_attempt('{"user_id":"00000000-0000-4000-8000-0000000000d1","valid":true}') ->> 'decision', 'continue', 'acceso correcto: continúa');
select is((select count(*)::int from public.auth_password_failures where user_id = '00000000-0000-4000-8000-0000000000d1'), 0, 'un acierto no se registra');
select is((select count(*)::int from (select public.hook_password_verification_attempt('{"user_id":"00000000-0000-4000-8000-0000000000d1","valid":false}') ->> 'decision' d
  from generate_series(1, 50)) x where d = 'continue'), 50, 'hasta 50 fallos: continúa (con su error de contraseña)');
select is(public.hook_password_verification_attempt('{"user_id":"00000000-0000-4000-8000-0000000000d1","valid":true}') ->> 'decision', 'reject', 'tras 50 fallos, ni la contraseña correcta entra');
select is(public.hook_password_verification_attempt('{"user_id":"00000000-0000-4000-8000-0000000000d1","valid":false}') ->> 'decision', 'reject', 'ni otro intento');
select is(public.hook_password_verification_attempt('{"user_id":"00000000-0000-4000-8000-0000000000d1","valid":true}') ->> 'message', 'Invalid login credentials', 'el bloqueo no revela que la cuenta existe');
select is((select count(*)::int from public.auth_password_failures where user_id = '00000000-0000-4000-8000-0000000000d1'), 50, 'un intento rechazado no alarga el bloqueo');
select is(public.hook_password_verification_attempt('{"user_id":"00000000-0000-4000-8000-0000000000d2","valid":true}') ->> 'decision', 'continue', 'otra cuenta no se ve afectada');
reset role;

-- ventana deslizante de 15 minutos y retención máxima de 1 h
update public.auth_password_failures set failed_at = now() - interval '16 minutes' where user_id = '00000000-0000-4000-8000-0000000000d1';
-- como propietario: postgres no puede adoptar el rol de GoTrue; sus permisos se comprueban arriba
select is(public.hook_password_verification_attempt('{"user_id":"00000000-0000-4000-8000-0000000000d1","valid":true}') ->> 'decision', 'continue', 'pasados 15 min vuelve a entrar');
reset role;
update public.auth_password_failures set failed_at = now() - interval '2 hours' where user_id = '00000000-0000-4000-8000-0000000000d1';
-- como propietario: postgres no puede adoptar el rol de GoTrue; sus permisos se comprueban arriba
select lives_ok($$ select public.hook_password_verification_attempt('{"user_id":"00000000-0000-4000-8000-0000000000d2","valid":false}') $$, 'cualquier intento limpia');
reset role;
select is((select count(*)::int from public.auth_password_failures where user_id = '00000000-0000-4000-8000-0000000000d1'), 0, 'lo de más de 1 h se borra');

select * from finish();
rollback;
