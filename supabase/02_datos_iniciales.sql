-- =====================================================================
-- Almacén GPC · Datos iniciales
-- Correr DESPUÉS de 01_esquema.sql, solo la primera vez. Te registra como
-- administrador y carga las obras activas (se editan en el panel → Ajustes).
-- =====================================================================

-- 1) CAMBIA ESTE CORREO por el que vas a usar para entrar al panel admin
insert into public.admins (email) values (lower('tu-correo@empresa.com'))
on conflict do nothing;

-- 2) Obras activas para autocompletar (se editan en el panel → Ajustes)
update public.config set
  obras = array['GPC177 Beer Stations Portal 80','GPC180 Corral Tradicional Guatapé','GPC181 Starbucks','Mantenimiento taller'],
  operarios = '{}'
where id = 1;
