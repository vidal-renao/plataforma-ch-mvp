-- Consentimiento explícito, por documento y envío, para la extracción con un proveedor externo en la UE.
create table public.extraction_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  document_id uuid not null,
  provider text not null check (provider = 'bedrock-eu'),
  region text not null check (region = 'eu-central-1'),
  consent_text_version text not null check (length(trim(consent_text_version)) > 0),
  created_at timestamptz not null default now(),
  foreign key (document_id, user_id) references public.documents (id, user_id)
);
create index on public.extraction_consents (user_id, document_id);

revoke all on public.extraction_consents from anon, authenticated, service_role;
grant select on public.extraction_consents to authenticated, service_role;
grant insert (user_id, document_id, provider, region, consent_text_version) on public.extraction_consents to authenticated;
alter table public.extraction_consents enable row level security;
create policy consents_select on public.extraction_consents for select to authenticated using ((select auth.uid()) = user_id);
create policy consents_insert on public.extraction_consents for insert to authenticated with check ((select auth.uid()) = user_id);

create trigger consents_not_erased before insert on public.extraction_consents
  for each row execute function public.reject_erased_user();
create trigger consents_audit after insert or update or delete on public.extraction_consents
  for each row execute function public.write_audit();
