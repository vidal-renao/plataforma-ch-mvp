-- Revisión final de seguridad de la Fase 2.

-- EARS-FLT-002: la fecha de registro (eje bitemporal) la pone siempre el servidor.
create function public.stamp_created_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.created_at := now();
  return new;
end $$;
create trigger documents_stamp before insert on public.documents for each row execute function public.stamp_created_at();
create trigger ledger_stamp before insert on public.ledger_entries for each row execute function public.stamp_created_at();

-- EARS-SEC-002: nadie consulta quién fue suprimido; el trigger lee la marca con privilegios propios.
create or replace function public.reject_erased_reviewer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended(new.reviewer_id::text, 0));
  if exists (select 1 from public.erased_users e where e.user_id = new.reviewer_id) then
    raise exception 'reviewer account was erased';
  end if;
  return new;
end $$;
drop function public.is_erased(uuid);

-- Una URL de subida firmada antes de la supresión no pasa por RLS: lo frena un trigger.
create function public.reject_erased_storage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bucket_id = 'documents' and exists (
    select 1 from public.erased_users e where e.user_id::text = split_part(new.name, '/', 1)) then
    raise exception 'account data was erased';
  end if;
  return new;
end $$;
revoke all on function public.reject_erased_storage(), public.reject_erased_reviewer() from public, anon, authenticated;
create trigger documents_objects_not_erased before insert or update on storage.objects
  for each row execute function public.reject_erased_storage();
