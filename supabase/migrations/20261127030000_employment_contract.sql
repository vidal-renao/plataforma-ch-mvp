-- EARS-LEG-002 (T2.1): contrato de trabajo directo como tipo de documento propio.
alter table public.documents drop constraint documents_doc_type_check;
alter table public.documents add constraint documents_doc_type_check check (doc_type in
  ('rahmenvertrag','einsatzvertrag','unbefristet','arbeitsvertrag','lohnabrechnung','arbeitgeberbescheinigung','arztzeugnis','otro'));
