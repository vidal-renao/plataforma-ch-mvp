-- Gate 1, bloqueador 2 (EARS-SEC-002): presupuesto de uso del lector de PDF y del registro, compartido entre
-- instancias. Solo entorno local hasta Gate 1.
-- Las claves llegan ya seudonimizadas desde el servidor (HMAC de usuario, IP o subred): la base nunca ve una IP
-- ni un id en claro. Retención máxima: 1 h (la ventana más larga). Solo service_role reserva o ajusta: si un
-- usuario pudiera llamar a estas funciones podría agotar cupos ajenos.

create table public.abuse_charges (
  id bigint generated always as identity primary key,
  key text not null check (char_length(key) between 3 and 100),
  units integer not null check (units between 0 and 600000),
  charged_at timestamptz not null default now()
);
create index abuse_charges_key_at on public.abuse_charges (key, charged_at);
create index abuse_charges_at on public.abuse_charges (charged_at);

alter table public.abuse_charges enable row level security;
-- sin políticas: nadie con RLS lee ni escribe; además sin privilegios para los roles de la API
revoke all on public.abuse_charges from public, anon, authenticated;
revoke all on sequence public.abuse_charges_id_seq from public, anon, authenticated;
grant select, insert, update, delete on public.abuse_charges to service_role;

-- Comprueba y reserva EN UNA SOLA OPERACIÓN: bloqueo por clave (en orden, sin interbloqueos), suma de la
-- ventana y, solo si caben `p_units` en todas las claves, inserción. Devuelve
-- {"retry_after": segundos hasta que vuelvan a caber (0 si se reservó), "ids": filas reservadas}.
-- SECURITY INVOKER: service_role ya tiene los privilegios; nadie más puede ejecutarla.
create function public.abuse_budget_take(p_keys text[], p_limits integer[], p_units integer, p_window_ms integer)
returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  win interval;
  wait integer := 0;
  k text;
  i integer;
  need bigint;
  freed bigint;
  c record;
  ids bigint[];
begin
  if p_window_ms is null or p_window_ms < 1000 or p_window_ms > 3600000 then
    raise exception 'window out of range' using errcode = '22023';
  end if;
  if p_units is null or p_units < 1 or p_units > 600000 then
    raise exception 'units out of range' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_keys), 0) = 0 or cardinality(p_keys) > 10 or cardinality(p_keys) <> coalesce(cardinality(p_limits), 0)
     or array_position(p_keys, null) is not null or array_position(p_limits, null) is not null
     or exists (select 1 from unnest(p_limits) l where l < 1) then
    raise exception 'invalid keys or limits' using errcode = '22023';
  end if;
  win := make_interval(secs => p_window_ms / 1000.0);

  -- un único escritor por clave a la vez: sin esto, varias instancias pasarían la comprobación a la vez
  for k in select distinct x from unnest(p_keys) x order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('abuse_charges:' || k, 0));
  end loop;
  delete from public.abuse_charges where charged_at < now() - interval '1 hour';

  for i in 1 .. cardinality(p_keys) loop
    select coalesce(sum(a.units), 0) + p_units - p_limits[i] into need
      from public.abuse_charges a where a.key = p_keys[i] and a.charged_at > now() - win;
    if need > 0 then
      -- espera hasta que caduquen, de la más antigua a la más reciente, cobros suficientes para que quepa
      freed := 0;
      for c in select a.units, a.charged_at from public.abuse_charges a
               where a.key = p_keys[i] and a.charged_at > now() - win order by a.charged_at loop
        freed := freed + c.units;
        if freed >= need then
          wait := greatest(wait, 1, ceil(extract(epoch from (c.charged_at + win - now())))::integer);
          exit;
        end if;
      end loop;
      -- ni vaciando la ventana cabría: la ventana entera
      if freed < need then
        wait := greatest(wait, ceil(p_window_ms / 1000.0)::integer);
      end if;
    end if;
  end loop;
  if wait > 0 then
    return jsonb_build_object('retry_after', wait, 'ids', '[]'::jsonb);
  end if;

  with inserted as (
    insert into public.abuse_charges (key, units) select x, p_units from unnest(p_keys) x returning id
  ) select array_agg(id) into ids from inserted;
  return jsonb_build_object('retry_after', 0, 'ids', to_jsonb(ids));
end $$;

-- Sustituye una reserva por el consumo real (puede ser mayor o menor).
create function public.abuse_budget_settle(p_ids bigint[], p_units integer)
returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_units is null or p_units < 0 or p_units > 600000 then
    raise exception 'units out of range' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_ids), 0) > 10 then
    raise exception 'too many ids' using errcode = '22023';
  end if;
  update public.abuse_charges set units = p_units where id = any(p_ids);
end $$;

revoke all on function public.abuse_budget_take(text[], integer[], integer, integer) from public, anon, authenticated;
revoke all on function public.abuse_budget_settle(bigint[], integer) from public, anon, authenticated;
grant execute on function public.abuse_budget_take(text[], integer[], integer, integer) to service_role;
grant execute on function public.abuse_budget_settle(bigint[], integer) to service_role;
