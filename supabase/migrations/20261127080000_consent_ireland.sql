-- El propietario eligió Irlanda (región única). Las filas anteriores, si las hubiera, se conservan como prueba.
alter table public.extraction_consents drop constraint extraction_consents_region_check;
alter table public.extraction_consents add constraint extraction_consents_region_check
  check (region = 'eu-west-1') not valid;
