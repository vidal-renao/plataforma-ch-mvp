-- Gate 1: límite de fallos de contraseña por cuenta DENTRO de GoTrue (hook "Password Verification Attempt").
-- La acción de servidor ya limita por cuenta, IP y subred, pero la URL y la clave anon son públicas:
-- `POST /auth/v1/token?grant_type=password` directo no pasa por ella. GoTrue llama a este hook tras comprobar la
-- contraseña (`valid`), en los dos caminos. Ventana deslizante de 15 min: con 50 fallos la cuenta rechaza todo
-- intento, también el correcto, hasta que caducan. Los intentos rechazados no se registran (no alargan el bloqueo).
-- Retención máxima 1 h (se borra en cada intento); el id de cuenta no sale de la base de datos.

create table public.auth_password_failures (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  failed_at timestamptz not null default now()
);
create index auth_password_failures_user_idx on public.auth_password_failures (user_id, failed_at);
create index auth_password_failures_age_idx on public.auth_password_failures (failed_at);

alter table public.auth_password_failures enable row level security;
revoke all on table public.auth_password_failures from public, anon, authenticated, reviewer, service_role;
revoke all on sequence public.auth_password_failures_id_seq from public, anon, authenticated, reviewer, service_role;
-- el proyecto remoto no lo garantiza (guía de hooks de Supabase)
grant usage on schema public to supabase_auth_admin;
grant select, insert, delete on table public.auth_password_failures to supabase_auth_admin;
grant usage on sequence public.auth_password_failures_id_seq to supabase_auth_admin;
create policy auth_password_failures_gotrue on public.auth_password_failures
  for all to supabase_auth_admin using (true) with check (true);

create function public.hook_password_verification_attempt(event jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_user uuid := (event ->> 'user_id')::uuid;
  v_failures integer;
begin
  -- GoTrue siempre envía la cuenta; sin ella, cerrado
  if v_user is null then
    return jsonb_build_object('decision', 'reject', 'message', 'Invalid login credentials', 'should_logout_user', false);
  end if;
  -- contar y registrar en serie por cuenta: los intentos simultáneos no pasan todos
  perform pg_advisory_xact_lock(hashtextextended('auth_password_failures:' || v_user::text, 0));
  delete from public.auth_password_failures where failed_at < now() - interval '1 hour';
  select count(*) into v_failures from public.auth_password_failures
    where user_id = v_user and failed_at > now() - interval '15 minutes';
  if v_failures >= 50 then
    -- mismo mensaje que una contraseña errónea: un bloqueo no revela que la cuenta existe
    return jsonb_build_object('decision', 'reject', 'message', 'Invalid login credentials', 'should_logout_user', false);
  end if;
  if coalesce((event ->> 'valid')::boolean, false) is false then
    insert into public.auth_password_failures (user_id) values (v_user);
  end if;
  return jsonb_build_object('decision', 'continue');
end $$;

revoke all on function public.hook_password_verification_attempt(jsonb) from public, anon, authenticated, reviewer, service_role;
grant execute on function public.hook_password_verification_attempt(jsonb) to supabase_auth_admin;
