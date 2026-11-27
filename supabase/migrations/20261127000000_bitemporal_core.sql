-- EARS-DOC-001, EARS-FLT-002/003, EARS-SEC-002. Solo entorno local hasta Gate 1.

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  source_type text not null check (source_type in ('pdf','image','email')),
  storage_path text not null,
  doc_type text not null check (doc_type in
    ('rahmenvertrag','einsatzvertrag','unbefristet','lohnabrechnung','arbeitgeberbescheinigung','arztzeugnis','otro')),
  employer_name text not null,
  target_company text,
  mission_reference text,
  contract_document_id uuid,
  contract_type text check (contract_type in ('rahmenvertrag','einsatzvertrag','unbefristet')),
  canton text not null check (canton ~ '^[A-Z]{2}$'),
  period_start date not null,
  period_end date not null,
  verification_status text not null default 'pending' check (verification_status in ('pending','verified','rejected')),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  check (period_start <= period_end),
  check (split_part(storage_path, '/', 1) = user_id::text),
  foreign key (contract_document_id, user_id) references public.documents (id, user_id)
);

-- Bitemporal: accrual_* = periodo real (devengo); settlement_date = nómina; created_at = registro.
create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  document_id uuid not null,
  parent_entry_id uuid,
  entry_type text not null check (entry_type in ('normalstunden','krankentaggeld','unfall_taggeld','ferien','lohn_basis')),
  accrual_start date not null,
  accrual_end date not null,
  settlement_date date not null,
  quantity numeric(12,4) not null,
  unit text not null check (unit in ('hours','days','chf')),
  amount_chf numeric(12,2),
  note text,
  status text not null default 'proposed' check (status in ('proposed','confirmed')),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  -- permite exigir que una corrección conserve concepto y unidad del original
  unique (id, user_id, entry_type, unit),
  check (accrual_start <= accrual_end),
  check (parent_entry_id is distinct from id),
  -- FKs compuestas: nadie puede enlazar filas de otro usuario
  foreign key (document_id, user_id) references public.documents (id, user_id),
  foreign key (parent_entry_id, user_id, entry_type, unit)
    references public.ledger_entries (id, user_id, entry_type, unit)
);

create table public.permit_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  permit_type text not null check (permit_type in ('L','B','C')),
  nationality_group text not null check (nationality_group in ('EU_EFTA','THIRD_COUNTRY')),
  valid_until date,
  canton text not null check (canton ~ '^[A-Z]{2}$'),
  work_authorized boolean,
  employer_restriction text,
  back_side_verified boolean not null default false
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  table_name text not null,
  row_id uuid not null,
  action text not null,
  at timestamptz not null default now()
);

create index on public.documents (user_id, period_start, period_end);
create index on public.ledger_entries (user_id, accrual_start, accrual_end);
create index on public.ledger_entries (parent_entry_id);
create index on public.permit_profiles (user_id);
create index on public.audit_log (user_id, at);

-- Inmutabilidad (aplica también a service_role y al propietario)
create function public.reject_ledger_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'ledger_entries is append-only';
  end if;
  if old.status = 'confirmed' then
    raise exception 'confirmed ledger entries are append-only';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.id <> old.id or new.user_id <> old.user_id or new.created_at <> old.created_at then
    raise exception 'immutable ledger columns';
  end if;
  return new;
end $$;

create trigger ledger_append_only before update or delete on public.ledger_entries
  for each row execute function public.reject_ledger_mutation();
create trigger ledger_no_truncate before truncate on public.ledger_entries
  for each statement execute function public.reject_ledger_mutation();

create function public.reject_document_relink() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id <> old.id or new.user_id <> old.user_id or new.storage_path <> old.storage_path
     or new.source_type <> old.source_type or new.created_at <> old.created_at then
    raise exception 'link to original document is immutable';
  end if;
  return new;
end $$;

create trigger documents_immutable_link before update on public.documents
  for each row execute function public.reject_document_relink();

-- Registro de auditoría de escrituras
create function public.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  insert into public.audit_log (user_id, table_name, row_id, action) values (r.user_id, tg_table_name, r.id, tg_op);
  return null;
end $$;
revoke all on function public.write_audit() from public, anon, authenticated;

create trigger documents_audit after insert or update or delete on public.documents
  for each row execute function public.write_audit();
create trigger ledger_audit after insert or update or delete on public.ledger_entries
  for each row execute function public.write_audit();
create trigger permits_audit after insert or update or delete on public.permit_profiles
  for each row execute function public.write_audit();

-- Privilegios mínimos
revoke all on public.documents, public.ledger_entries, public.permit_profiles, public.audit_log from anon, authenticated;
grant select, insert, update on public.documents to authenticated;
grant select, insert, update, delete on public.ledger_entries to authenticated;
grant select, insert, update, delete on public.permit_profiles to authenticated;
grant select on public.audit_log to authenticated;

alter table public.documents enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.permit_profiles enable row level security;
alter table public.audit_log enable row level security;

create policy documents_select on public.documents for select to authenticated using ((select auth.uid()) = user_id);
create policy documents_insert on public.documents for insert to authenticated with check ((select auth.uid()) = user_id);
create policy documents_update on public.documents for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy ledger_select on public.ledger_entries for select to authenticated using ((select auth.uid()) = user_id);
-- EARS-DOC-002: todo apunte nace como propuesta; confirmar es una acción posterior explícita.
create policy ledger_insert on public.ledger_entries for insert to authenticated
  with check ((select auth.uid()) = user_id and status = 'proposed');
create policy ledger_update on public.ledger_entries for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy ledger_delete on public.ledger_entries for delete to authenticated using ((select auth.uid()) = user_id);

create policy permits_all on public.permit_profiles for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy audit_select on public.audit_log for select to authenticated using ((select auth.uid()) = user_id);

-- Storage privado: carpeta por usuario; los originales no se sobrescriben ni se borran.
insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
  on conflict (id) do update set public = false;

create policy documents_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy documents_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
