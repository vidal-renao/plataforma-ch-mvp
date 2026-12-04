-- Gate 1: recuperación de contraseña. Tras fijar una contraseña nueva con el enlace del email, el servidor borra
-- los fallos de esa cuenta: si no, el hook la seguiría bloqueando hasta 15 min. service_role solo puede borrar
-- filtrando por cuenta (sin leer cuándo ni cuántas veces falló).
grant select (user_id), delete on table public.auth_password_failures to service_role;
