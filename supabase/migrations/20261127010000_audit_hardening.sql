-- Endurecimiento tras auditoría: EARS-LEG-002, EARS-DOC-002, EARS-FLT-002/003, EARS-SEC-002.

-- Un original se registra una sola vez (evita contar dos veces la misma nómina).
alter table public.documents add column content_sha256 text check (content_sha256 ~ '^[0-9a-f]{64}$');
alter table public.documents add unique (user_id, storage_path);
alter table public.documents add unique (user_id, content_sha256);

alter table public.ledger_entries add constraint ledger_negative_needs_parent
  check (quantity >= 0 or parent_entry_id is not null);
alter table public.ledger_entries add constraint ledger_allowed_units check (
  (entry_type = 'normalstunden' and unit = 'hours')
  or (entry_type = 'lohn_basis' and unit = 'chf')
  or entry_type in ('krankentaggeld','unfall_taggeld','ferien'));

-- Documentos: nacen pendientes; la evidencia revisada o ya usada queda congelada. Aplica a todo rol.
create function public.guard_document() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.verification_status <> 'pending' then
      raise exception 'documents start as pending';
    end if;
    return new;
  end if;
  if new.verification_status <> old.verification_status
     and not (old.verification_status = 'pending' and new.verification_status in ('verified','rejected'))
     and not (old.verification_status = 'verified' and new.verification_status = 'rejected') then
    raise exception 'invalid verification transition';
  end if;
  if (to_jsonb(new) - 'verification_status') <> (to_jsonb(old) - 'verification_status')
     and (old.verification_status <> 'pending' or exists (
       select 1 from public.ledger_entries l where l.document_id = old.id and l.status = 'confirmed')) then
    raise exception 'evidence is frozen; register a new document';
  end if;
  return new;
end $$;

create trigger documents_guard before insert or update on public.documents
  for each row execute function public.guard_document();

-- Libro mayor: nace propuesto; las correcciones enlazan solo al original y dentro de su devengo.
create function public.guard_ledger_entry() returns trigger
language plpgsql set search_path = '' as $$
declare
  parent public.ledger_entries;
  corrections numeric;
begin
  if tg_op = 'INSERT' and new.status <> 'proposed' then
    raise exception 'ledger entries start as proposed';
  end if;
  if tg_op = 'UPDATE' and (new.parent_entry_id is distinct from old.parent_entry_id or new.document_id <> old.document_id) then
    raise exception 'ledger links are immutable';
  end if;
  if new.parent_entry_id is null then
    return new;
  end if;

  select * into parent from public.ledger_entries p where p.id = new.parent_entry_id and p.user_id = new.user_id for update;
  if not found then
    return new; -- la FK compuesta rechaza el enlace
  end if;
  if parent.parent_entry_id is not null then
    raise exception 'corrections must link to the original entry';
  end if;
  if new.accrual_start < parent.accrual_start or new.accrual_end > parent.accrual_end then
    raise exception 'correction accrual must fall within the original';
  end if;
  if new.status = 'confirmed' then
    if parent.status <> 'confirmed' then
      raise exception 'confirm the original entry first';
    end if;
    select coalesce(sum(s.quantity), 0) into corrections from public.ledger_entries s
      where s.parent_entry_id = parent.id and s.status = 'confirmed' and s.id <> new.id;
    if parent.quantity + corrections + new.quantity < 0 then
      raise exception 'corrections exceed the original entry';
    end if;
  end if;
  return new;
end $$;

create trigger ledger_guard before insert or update on public.ledger_entries
  for each row execute function public.guard_ledger_entry();

-- Auditoría con actor y valores, append-only.
alter table public.audit_log
  add column actor uuid,
  add column db_role text,
  add column old_data jsonb,
  add column new_data jsonb;

create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  insert into public.audit_log (user_id, table_name, row_id, action, actor, db_role, old_data, new_data)
  values (r.user_id, tg_table_name, r.id, tg_op, auth.uid(),
    coalesce(nullif(current_setting('role', true), 'none'), session_user),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;

create function public.reject_audit_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only';
end $$;

create trigger audit_append_only before update or delete or truncate on public.audit_log
  for each statement execute function public.reject_audit_mutation();

update storage.buckets
  set file_size_limit = 20971520,
      allowed_mime_types = array['application/pdf','image/png','image/jpeg','message/rfc822']
  where id = 'documents';
