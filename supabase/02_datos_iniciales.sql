-- =====================================================================
-- Almacén GPC · Datos iniciales
-- Correr DESPUÉS de 01_esquema.sql. Carga los materiales de uso diario
-- (sin contar todavía), las obras activas y te registra como administrador.
-- Los demás materiales se agregan desde el panel: Inventario → Crear referencia nueva.
-- =====================================================================

-- 1) CAMBIA ESTE CORREO por el que vas a usar para entrar al panel admin
insert into public.admins (email) values (lower('tu-correo@empresa.com'))
on conflict do nothing;

-- 2) Materiales de uso diario (stock en null = sin contar; se llena en el panel)
insert into public.items (id, sku, nombre, cat, unidad, ubic, min, stock) values
  ('pegante-pl-cunete', 'CON-101', 'Pegante PL (cuñete)',     'consumible', 'cuñete', null, 0, null),
  ('pegante-pl-galon',  'CON-102', 'Pegante PL (galón)',      'consumible', 'galón',  null, 0, null),
  ('pegante-carpincol', 'CON-103', 'Pegante Carpincol',       'consumible', 'galón',  null, 0, null),
  ('tapabocas-industrial', 'EPP-401', 'Tapabocas industrial', 'epp',        'und',    null, 0, null)
on conflict (id) do nothing;

-- 3) Obras activas para autocompletar (se editan en el panel → Ajustes)
update public.config set
  obras = array['GPC177 Beer Stations Portal 80','GPC180 Corral Tradicional Guatapé','GPC181 Starbucks','Mantenimiento taller'],
  operarios = '{}'
where id = 1;
