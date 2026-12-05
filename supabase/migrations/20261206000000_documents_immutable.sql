-- Gate 1, subida directa (revisión Opus B1): una URL de subida firmada CON upsert antes de que exista el objeto
-- permitía sobrescribir el original después de registrarlo o confirmarlo (Storage la concede y no pasa por RLS).
-- Los originales son inmutables: ningún cambio de contenido ni de ruta en el bucket, sea cual sea el rol.
-- El borrado (backend, supresión nDSG) no se ve afectado: es DELETE, no UPDATE.
create function public.reject_document_object_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.bucket_id = 'documents' or new.bucket_id = 'documents' then
    raise exception 'documents are immutable';
  end if;
  return new;
end $$;
revoke all on function public.reject_document_object_update() from public, anon, authenticated;
create trigger documents_objects_immutable before update on storage.objects
  for each row execute function public.reject_document_object_update();
