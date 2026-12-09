-- =====================================================================
-- Almacén GPC · Esquema de base de datos (Supabase / Postgres)
-- Pegar completo en Supabase → SQL Editor → Run. Se puede correr de nuevo
-- sin dañar datos (usa "if not exists" / "create or replace").
-- =====================================================================

-- ---------- Administradores ----------
-- Solo los correos de esta tabla pueden entrar al panel admin.
create table if not exists public.admins (
  email text primary key check (email = lower(email))
);

create or replace function public.es_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ---------- Materiales ----------
create table if not exists public.items (
  id       text primary key,
  sku      text unique,
  nombre   text not null check (length(nombre) between 1 and 120),
  cat      text not null check (cat in ('consumible','materia','herramienta','epp')),
  unidad   text not null check (length(unidad) between 1 and 30),
  ubic     text check (length(ubic) <= 60),
  min      numeric not null default 0 check (min >= 0),
  stock    numeric check (stock >= 0),          -- null = sin contar
  activo   boolean not null default true,
  creado   timestamptz not null default now()
);

-- ---------- Remisiones (el log de todo lo que se pide) ----------
create table if not exists public.remisiones (
  folio          bigint generated always as identity primary key,
  creada         timestamptz not null default now(),
  operario       text not null check (length(operario) between 1 and 80),
  obra           text check (length(obra) <= 120),
  observaciones  text check (length(observaciones) <= 500),
  lineas         jsonb not null check (jsonb_typeof(lineas) = 'array' and jsonb_array_length(lineas) between 1 and 60),
  estado         text not null default 'pendiente' check (estado in ('pendiente','despachada','rechazada')),
  entregado      jsonb,
  motivo         text check (length(motivo) <= 300),
  despachada     timestamptz,
  fecha          date            -- fecha de solicitud que pone el operario
);
-- Para bases creadas antes de que existiera la fecha de solicitud
alter table public.remisiones add column if not exists fecha date;
create index if not exists remisiones_creada_idx on public.remisiones (creada desc);
create index if not exists remisiones_estado_idx on public.remisiones (estado);

-- ---------- Movimientos de kardex ----------
create table if not exists public.movimientos (
  id             bigint generated always as identity primary key,
  fecha          timestamptz not null default now(),
  item_id        text references public.items(id) on delete set null,
  nombre         text,
  unidad         text,
  tipo           text not null check (tipo in ('entrada','salida','ajuste','devolucion')),
  cantidad       numeric not null,
  stock_antes    numeric,
  stock_despues  numeric,
  referencia     text,
  operario       text,
  obra           text,
  folio          bigint references public.remisiones(folio) on delete set null
);
create index if not exists movimientos_fecha_idx on public.movimientos (fecha desc);

-- ---------- Préstamos de herramientas ----------
create table if not exists public.prestamos (
  id          bigint generated always as identity primary key,
  salida      timestamptz not null default now(),
  item_id     text references public.items(id) on delete set null,
  nombre      text not null,
  cantidad    numeric not null check (cantidad > 0),
  operario    text not null,
  folio       bigint references public.remisiones(folio) on delete set null,
  devuelto    boolean not null default false,
  devolucion  timestamptz
);

-- ---------- Configuración visible (listas para autocompletar) ----------
create table if not exists public.config (
  id         int primary key default 1 check (id = 1),
  operarios  text[] not null default '{}',
  obras      text[] not null default '{}'
);
insert into public.config (id) values (1) on conflict do nothing;

-- ---------- Configuración privada (PIN de planta) ----------
create table if not exists public.secreto (
  id          int primary key default 1 check (id = 1),
  pin_planta  text
);
insert into public.secreto (id) values (1) on conflict do nothing;

-- =====================================================================
-- Permisos (Row Level Security)
-- anon = operarios sin login · authenticated = sesión iniciada (se exige es_admin())
-- =====================================================================
alter table public.admins      enable row level security;
alter table public.items       enable row level security;
alter table public.remisiones  enable row level security;
alter table public.movimientos enable row level security;
alter table public.prestamos   enable row level security;
alter table public.config      enable row level security;
alter table public.secreto     enable row level security;

drop policy if exists admins_admin on public.admins;
create policy admins_admin on public.admins for select to authenticated using (public.es_admin());

drop policy if exists items_leer on public.items;
create policy items_leer on public.items for select to anon, authenticated using (activo or public.es_admin());
drop policy if exists items_admin on public.items;
create policy items_admin on public.items for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- Los operarios ven las remisiones para saber si ya les despacharon.
-- No pueden crearlas directo: solo con la función crear_remision().
drop policy if exists remisiones_leer on public.remisiones;
create policy remisiones_leer on public.remisiones for select to anon, authenticated using (true);
drop policy if exists remisiones_admin on public.remisiones;
create policy remisiones_admin on public.remisiones for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists movimientos_admin on public.movimientos;
create policy movimientos_admin on public.movimientos for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists prestamos_leer on public.prestamos;
create policy prestamos_leer on public.prestamos for select to anon, authenticated using (true);
drop policy if exists prestamos_admin on public.prestamos;
create policy prestamos_admin on public.prestamos for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists config_leer on public.config;
create policy config_leer on public.config for select to anon, authenticated using (true);
drop policy if exists config_admin on public.config;
create policy config_admin on public.config for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists secreto_admin on public.secreto;
create policy secreto_admin on public.secreto for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- =====================================================================
-- Acceso de la API a las tablas (explícito: funciona aunque el proyecto
-- se haya creado sin "Grant API access to new tables automatically").
-- Las reglas de arriba (RLS) siguen decidiendo qué filas ve y cambia cada uno.
-- =====================================================================
grant usage on schema public to anon, authenticated;
revoke all on public.admins, public.items, public.remisiones, public.movimientos,
              public.prestamos, public.config, public.secreto from anon, authenticated;
-- Operarios sin login: solo leer catálogo, remisiones, préstamos y listas
grant select on public.items, public.remisiones, public.prestamos, public.config to anon;
-- Sesión iniciada: el RLS exige que el correo esté en "admins"
grant select on public.admins to authenticated;
grant select, insert, update, delete on public.items, public.remisiones, public.movimientos,
                                        public.prestamos, public.config, public.secreto to authenticated;

-- =====================================================================
-- Funciones
-- =====================================================================

-- ¿La planta pide PIN? (no revela el PIN)
create or replace function public.pin_requerido()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(length(pin_planta) > 0, false) from public.secreto where id = 1; $$;

-- Operario: crear solicitud. Todo lo que escribe el operario se guarda en MAYÚSCULAS.
-- Cada línea de p_lineas es una de dos cosas:
--   a) Material escrito por el operario, en este orden:
--      {"cant": 15, "unidad": "und", "producto": "Lámina", "espesor": "5/16",
--       "medida": "4x8", "material": "Acero Inox", "obs": "..."}
--      La descripción se arma aquí en ese orden: "Lámina 5/16 4x8 Acero Inox".
--   b) Material del inventario: {"id": "pegante-pl-galon", "cant": 2}
-- Máximo 13 líneas, igual que el formato de solicitud de material de la empresa.
drop function if exists public.crear_remision(text, text, text, text, jsonb);
create or replace function public.crear_remision(
  p_pin text, p_operario text, p_obra text, p_observaciones text, p_lineas jsonb, p_fecha date default null
) returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_pin text; v_lineas jsonb := '[]'::jsonb; v_el jsonb; v_cant numeric; v_it public.items; v_folio bigint;
  v_prod text; v_esp text; v_med text; v_mat text; v_uni text; v_obs text; v_nombre text;
  v_hoy date := (now() at time zone 'America/Bogota')::date;
begin
  select pin_planta into v_pin from public.secreto where id = 1;
  if coalesce(v_pin, '') <> '' and coalesce(p_pin, '') <> v_pin then
    raise exception 'PIN de planta incorrecto' using errcode = 'P0001';
  end if;
  if coalesce(trim(p_operario), '') = '' then
    raise exception 'Falta el nombre de quien pide' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'La solicitud está vacía' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lineas) > 13 then
    raise exception 'Máximo 13 materiales por solicitud. Envía el resto en otra.' using errcode = 'P0001';
  end if;
  if p_fecha is not null and (p_fecha < v_hoy - 60 or p_fecha > v_hoy + 120) then
    raise exception 'La fecha no es válida' using errcode = 'P0001';
  end if;

  for v_el in select * from jsonb_array_elements(p_lineas) loop
    v_cant := nullif(v_el ->> 'cant', '')::numeric;
    if v_cant is null or v_cant <= 0 or v_cant > 100000 then
      raise exception 'Cantidad no válida' using errcode = 'P0001';
    end if;
    v_obs := upper(nullif(left(trim(coalesce(v_el ->> 'obs', '')), 200), ''));

    if coalesce(v_el ->> 'id', '') <> '' then
      select * into v_it from public.items where id = v_el ->> 'id' and activo;
      if not found then
        raise exception 'Material no encontrado: %', v_el ->> 'id' using errcode = 'P0001';
      end if;
      v_lineas := v_lineas || jsonb_build_object(
        'id', v_it.id, 'sku', v_it.sku, 'nombre', v_it.nombre, 'unidad', v_it.unidad, 'cat', v_it.cat, 'cant', v_cant, 'obs', v_obs);
    else
      v_prod := upper(left(regexp_replace(trim(coalesce(v_el ->> 'producto', '')), '\s+', ' ', 'g'), 60));
      if v_prod = '' then
        raise exception 'Falta decir qué material es' using errcode = 'P0001';
      end if;
      v_esp := upper(left(regexp_replace(trim(coalesce(v_el ->> 'espesor', '')), '\s+', ' ', 'g'), 40));
      v_med := upper(left(regexp_replace(trim(coalesce(v_el ->> 'medida', '')), '\s+', ' ', 'g'), 40));
      v_mat := upper(left(regexp_replace(trim(coalesce(v_el ->> 'material', '')), '\s+', ' ', 'g'), 60));
      v_uni := upper(coalesce(nullif(left(trim(coalesce(v_el ->> 'unidad', '')), 30), ''), 'und'));
      v_nombre := regexp_replace(concat_ws(' ', v_prod, nullif(v_esp, ''), nullif(v_med, ''), nullif(v_mat, '')), '\s+', ' ', 'g');
      v_lineas := v_lineas || jsonb_build_object(
        'nombre', v_nombre, 'unidad', v_uni, 'cant', v_cant,
        'producto', v_prod, 'espesor', nullif(v_esp, ''), 'medida', nullif(v_med, ''), 'material', nullif(v_mat, ''), 'obs', v_obs);
    end if;
  end loop;

  insert into public.remisiones (operario, obra, observaciones, lineas, fecha)
  values (upper(left(trim(p_operario), 80)), upper(nullif(left(trim(coalesce(p_obra, '')), 120), '')),
          upper(nullif(left(trim(coalesce(p_observaciones, '')), 500), '')), v_lineas, coalesce(p_fecha, v_hoy))
  returning folio into v_folio;
  return v_folio;
end;
$$;

-- Admin: despachar. p_entregado = [{"i": 0, "cant": 3}, ...] donde "i" es la posición
-- de la línea en la solicitud (empieza en 0). También acepta {"id": "...", "cant": 3}.
-- Solo las líneas que son materiales del inventario mueven stock; las escritas a mano
-- quedan registradas en el kardex como salida sin stock.
create or replace function public.despachar(p_folio bigint, p_entregado jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_r public.remisiones; v_rec record; v_lin jsonb; v_cant numeric; v_it public.items; v_hay boolean;
  v_antes numeric; v_despues numeric; v_ent jsonb := '[]'::jsonb;
begin
  if not public.es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  select * into v_r from public.remisiones where folio = p_folio for update;
  if not found then raise exception 'La remisión no existe' using errcode = 'P0001'; end if;
  if v_r.estado <> 'pendiente' then raise exception 'La remisión ya fue %', v_r.estado using errcode = 'P0001'; end if;

  for v_rec in select value as lin, (ordinality - 1)::int as idx from jsonb_array_elements(v_r.lineas) with ordinality loop
    v_lin := v_rec.lin;
    select nullif(e ->> 'cant', '')::numeric into v_cant
    from jsonb_array_elements(coalesce(p_entregado, '[]'::jsonb)) e
    where (e ? 'i' and (e ->> 'i')::int = v_rec.idx)
       or (not (e ? 'i') and coalesce(e ->> 'id', '') <> '' and e ->> 'id' = v_lin ->> 'id')
    limit 1;
    v_cant := coalesce(v_cant, 0);
    continue when v_cant <= 0;

    v_hay := false; v_antes := null; v_despues := null;
    if coalesce(v_lin ->> 'id', '') <> '' then
      select * into v_it from public.items where id = v_lin ->> 'id' for update;
      v_hay := found;
      if v_hay and v_it.stock is not null then
        v_antes := v_it.stock;
        v_despues := greatest(0, v_it.stock - v_cant);
        update public.items set stock = v_despues where id = v_it.id;
      end if;
    end if;

    insert into public.movimientos (item_id, nombre, unidad, tipo, cantidad, stock_antes, stock_despues, operario, obra, folio)
    values (case when v_hay then v_it.id end, v_lin ->> 'nombre', v_lin ->> 'unidad', 'salida', v_cant,
            v_antes, v_despues, v_r.operario, v_r.obra, v_r.folio);
    if v_hay and v_it.cat = 'herramienta' then
      insert into public.prestamos (item_id, nombre, cantidad, operario, folio)
      values (v_it.id, v_lin ->> 'nombre', v_cant, v_r.operario, v_r.folio);
    end if;
    v_ent := v_ent || jsonb_set(v_lin, '{cant}', to_jsonb(v_cant));
  end loop;

  if jsonb_array_length(v_ent) = 0 then
    raise exception 'No hay nada para entregar. Si no hay material, usa Rechazar.' using errcode = 'P0001';
  end if;
  update public.remisiones set estado = 'despachada', entregado = v_ent, despachada = now() where folio = p_folio;
end;
$$;

-- Admin: rechazar
create or replace function public.rechazar(p_folio bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  update public.remisiones set estado = 'rechazada', motivo = nullif(left(trim(coalesce(p_motivo, '')), 300), ''), despachada = now()
  where folio = p_folio and estado = 'pendiente';
  if not found then raise exception 'La remisión no está pendiente' using errcode = 'P0001'; end if;
end;
$$;

-- Admin: devolución de herramienta
create or replace function public.devolver(p_prestamo bigint)
returns void language plpgsql security definer set search_path = public
as $$
declare v_p public.prestamos; v_it public.items; v_despues numeric;
begin
  if not public.es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  select * into v_p from public.prestamos where id = p_prestamo and not devuelto for update;
  if not found then raise exception 'El préstamo no existe o ya se devolvió' using errcode = 'P0001'; end if;
  update public.prestamos set devuelto = true, devolucion = now() where id = p_prestamo;
  select * into v_it from public.items where id = v_p.item_id for update;
  if found and v_it.stock is not null then
    v_despues := v_it.stock + v_p.cantidad;
    update public.items set stock = v_despues where id = v_it.id;
  end if;
  insert into public.movimientos (item_id, nombre, unidad, tipo, cantidad, stock_antes, stock_despues, operario, folio)
  values (v_p.item_id, v_p.nombre, v_it.unidad, 'devolucion', v_p.cantidad, v_it.stock, v_despues, v_p.operario, v_p.folio);
end;
$$;

-- Admin: entrada de material (compras)
create or replace function public.registrar_entrada(p_item text, p_cant numeric, p_ref text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_it public.items; v_despues numeric;
begin
  if not public.es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if p_cant is null or p_cant <= 0 then raise exception 'Cantidad no válida' using errcode = 'P0001'; end if;
  select * into v_it from public.items where id = p_item for update;
  if not found then raise exception 'Material no encontrado' using errcode = 'P0001'; end if;
  v_despues := coalesce(v_it.stock, 0) + p_cant;
  update public.items set stock = v_despues where id = p_item;
  insert into public.movimientos (item_id, nombre, unidad, tipo, cantidad, stock_antes, stock_despues, referencia)
  values (v_it.id, v_it.nombre, v_it.unidad, 'entrada', p_cant, v_it.stock, v_despues, nullif(trim(coalesce(p_ref, '')), ''));
end;
$$;

-- Admin: ajuste de stock (conteo físico)
create or replace function public.ajustar_stock(p_item text, p_stock numeric)
returns void language plpgsql security definer set search_path = public
as $$
declare v_it public.items;
begin
  if not public.es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if p_stock is not null and p_stock < 0 then raise exception 'El stock no puede ser negativo' using errcode = 'P0001'; end if;
  select * into v_it from public.items where id = p_item for update;
  if not found then raise exception 'Material no encontrado' using errcode = 'P0001'; end if;
  if v_it.stock is not distinct from p_stock then return; end if;
  update public.items set stock = p_stock where id = p_item;
  insert into public.movimientos (item_id, nombre, unidad, tipo, cantidad, stock_antes, stock_despues, referencia)
  values (v_it.id, v_it.nombre, v_it.unidad, 'ajuste', coalesce(p_stock, 0), v_it.stock, p_stock, 'Conteo');
end;
$$;

-- Admin: cambiar el PIN de planta ('' lo quita)
create or replace function public.cambiar_pin(p_pin text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  update public.secreto set pin_planta = nullif(trim(coalesce(p_pin, '')), '') where id = 1;
end;
$$;

-- Admin: borrar una solicitud (por ejemplo, las de prueba). Deshace todo lo que hizo:
-- si ya se había despachado, devuelve al stock lo que se descontó de materiales del
-- inventario, quita la devolución de herramientas si la hubo, y borra sus movimientos
-- de kardex y préstamos. No se puede deshacer.
create or replace function public.eliminar_remision(p_folio bigint)
returns void language plpgsql security definer set search_path = public
as $$
declare v_m public.movimientos;
begin
  if not public.es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  perform 1 from public.remisiones where folio = p_folio for update;
  if not found then raise exception 'La solicitud no existe o ya se borró' using errcode = 'P0001'; end if;

  for v_m in select * from public.movimientos where folio = p_folio and item_id is not null and stock_despues is not null loop
    if v_m.tipo = 'salida' then
      update public.items set stock = stock + v_m.cantidad where id = v_m.item_id and stock is not null;
    elsif v_m.tipo = 'devolucion' then
      update public.items set stock = greatest(0, stock - v_m.cantidad) where id = v_m.item_id and stock is not null;
    end if;
  end loop;

  delete from public.movimientos where folio = p_folio;
  delete from public.prestamos where folio = p_folio;
  delete from public.remisiones where folio = p_folio;
end;
$$;

-- Quién puede llamar qué
revoke all on function public.crear_remision(text, text, text, text, jsonb, date) from public;
revoke all on function public.despachar(bigint, jsonb) from public;
revoke all on function public.rechazar(bigint, text) from public;
revoke all on function public.devolver(bigint) from public;
revoke all on function public.registrar_entrada(text, numeric, text) from public;
revoke all on function public.ajustar_stock(text, numeric) from public;
revoke all on function public.cambiar_pin(text) from public;
revoke all on function public.eliminar_remision(bigint) from public;
grant execute on function public.pin_requerido() to anon, authenticated;
grant execute on function public.crear_remision(text, text, text, text, jsonb, date) to anon, authenticated;
grant execute on function public.despachar(bigint, jsonb) to authenticated;
grant execute on function public.rechazar(bigint, text) to authenticated;
grant execute on function public.devolver(bigint) to authenticated;
grant execute on function public.registrar_entrada(text, numeric, text) to authenticated;
grant execute on function public.ajustar_stock(text, numeric) to authenticated;
grant execute on function public.cambiar_pin(text) to authenticated;
grant execute on function public.eliminar_remision(bigint) to authenticated;

-- Tiempo real: el panel ve llegar las remisiones sin recargar
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.remisiones; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.items;      exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.prestamos;  exception when duplicate_object then null; end;
  end if;
end $$;
