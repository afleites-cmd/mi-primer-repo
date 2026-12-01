-- ============================================================================
--  Billetera Pro — Configuración de la base de datos en Supabase
--  Cómo usarlo:
--    1. Entra a tu proyecto en https://supabase.com
--    2. Menú izquierdo → "SQL Editor" → "New query"
--    3. Pega TODO este archivo y presiona "Run"
--  Esto crea la tabla de movimientos y la seguridad para que cada usuario
--  vea SOLO sus propios datos.
-- ============================================================================

create table if not exists public.movimientos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tipo        text not null check (tipo in ('Ingreso','Egreso')),
  descripcion text,
  monto       numeric not null default 0,
  categoria   text,
  fecha       date not null default current_date,
  created_at  timestamptz not null default now()
);

-- Índice para que la consulta por usuario y fecha sea rápida
create index if not exists movimientos_user_fecha_idx
  on public.movimientos (user_id, fecha desc);

-- Activar seguridad a nivel de fila (Row Level Security)
alter table public.movimientos enable row level security;

-- Políticas: cada usuario solo puede ver/crear/editar/borrar SUS movimientos
drop policy if exists "ver propios"     on public.movimientos;
drop policy if exists "crear propios"   on public.movimientos;
drop policy if exists "editar propios"  on public.movimientos;
drop policy if exists "borrar propios"  on public.movimientos;

create policy "ver propios"
  on public.movimientos for select
  using (auth.uid() = user_id);

create policy "crear propios"
  on public.movimientos for insert
  with check (auth.uid() = user_id);

create policy "editar propios"
  on public.movimientos for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "borrar propios"
  on public.movimientos for delete
  using (auth.uid() = user_id);


-- ============================================================================
--  ACTUALIZACIÓN — comprobantes adjuntos y grupos para dividir gastos
--  Si ya tenías la app funcionando, volvé a pegar y ejecutar TODO este archivo:
--  se puede correr todas las veces que haga falta, no borra ningún dato.
-- ============================================================================

-- ---- 1) Movimientos: de dónde vino cada carga y su comprobante adjunto ------
alter table public.movimientos add column if not exists origen      text;
alter table public.movimientos add column if not exists comprobante text;
-- Moneda de cada movimiento: 'ARS' (pesos) o 'USD' (dólares).
alter table public.movimientos add column if not exists moneda text not null default 'ARS';

-- ---- 2) Carpeta privada para guardar las fotos / PDF de los comprobantes ----
insert into storage.buckets (id, name, public)
values ('comprobantes', 'comprobantes', false)
on conflict (id) do nothing;

drop policy if exists "comprobantes ver propios"    on storage.objects;
drop policy if exists "comprobantes subir propios"  on storage.objects;
drop policy if exists "comprobantes borrar propios" on storage.objects;

-- Cada usuario guarda sus archivos dentro de una carpeta con su propio id.
create policy "comprobantes ver propios"
  on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "comprobantes subir propios"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "comprobantes borrar propios"
  on storage.objects for delete to authenticated
  using (bucket_id = 'comprobantes' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---- 3) Grupos (un viaje, una cena…) ---------------------------------------
create table if not exists public.grupos (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre     text not null,
  tipo       text not null default 'otro',          -- 'viaje' | 'cena' | 'otro'
  miembros   jsonb not null default '[]'::jsonb,    -- [{ "id": "...", "nombre": "..." }]
  codigo     text not null unique,                  -- código de invitación
  created_at timestamptz not null default now()
);

-- Qué usuarios pueden entrar a cada grupo y qué integrante es cada uno.
create table if not exists public.grupo_accesos (
  grupo_id   uuid not null references public.grupos(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  miembro_id text not null,
  created_at timestamptz not null default now(),
  primary key (grupo_id, user_id)
);

-- Gastos del grupo y pagos entre integrantes.
create table if not exists public.grupo_gastos (
  id          uuid primary key default gen_random_uuid(),
  grupo_id    uuid not null references public.grupos(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tipo        text not null default 'gasto' check (tipo in ('gasto','pago')),
  descripcion text,
  monto       numeric not null default 0,
  pagado_por  text not null,                        -- id del integrante que pagó
  reparto     jsonb not null default '{}'::jsonb,   -- { "idIntegrante": cuánto le toca }
  modo        text,                                 -- 'igual' | 'montos' | 'items'
  items       jsonb,                                -- detalle cuando se reparte por ítems
  fecha       date not null default current_date,
  created_at  timestamptz not null default now()
);

create index if not exists grupo_gastos_grupo_idx on public.grupo_gastos (grupo_id, fecha desc);
create index if not exists grupo_accesos_user_idx on public.grupo_accesos (user_id);

-- ¿El usuario actual participa de este grupo?
create or replace function public.es_del_grupo(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.grupo_accesos a where a.grupo_id = g and a.user_id = auth.uid());
$$;

-- Al crear un grupo, quien lo crea queda adentro como el primer integrante.
create or replace function public.grupo_alta_creador()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.grupo_accesos (grupo_id, user_id, miembro_id)
  values (new.id, new.user_id, new.miembros->0->>'id')
  on conflict do nothing;
  return new;
end $$;

drop trigger if exists grupo_alta_creador on public.grupos;
create trigger grupo_alta_creador after insert on public.grupos
  for each row execute function public.grupo_alta_creador();

alter table public.grupos        enable row level security;
alter table public.grupo_accesos enable row level security;
alter table public.grupo_gastos  enable row level security;

drop policy if exists "grupos ver"      on public.grupos;
drop policy if exists "grupos crear"    on public.grupos;
drop policy if exists "grupos editar"   on public.grupos;
drop policy if exists "grupos borrar"   on public.grupos;
drop policy if exists "accesos ver"     on public.grupo_accesos;
drop policy if exists "accesos salir"   on public.grupo_accesos;
drop policy if exists "gastos grupo ver"    on public.grupo_gastos;
drop policy if exists "gastos grupo crear"  on public.grupo_gastos;
drop policy if exists "gastos grupo editar" on public.grupo_gastos;
drop policy if exists "gastos grupo borrar" on public.grupo_gastos;

create policy "grupos ver"    on public.grupos for select
  using (user_id = auth.uid() or public.es_del_grupo(id));
create policy "grupos crear"  on public.grupos for insert
  with check (user_id = auth.uid());
create policy "grupos editar" on public.grupos for update
  using (user_id = auth.uid() or public.es_del_grupo(id))
  with check (user_id = auth.uid() or public.es_del_grupo(id));
create policy "grupos borrar" on public.grupos for delete
  using (user_id = auth.uid());

-- Los accesos se crean solos (al crear el grupo o al unirse con el código).
create policy "accesos ver"   on public.grupo_accesos for select
  using (user_id = auth.uid() or public.es_del_grupo(grupo_id));
create policy "accesos salir" on public.grupo_accesos for delete
  using (user_id = auth.uid());

create policy "gastos grupo ver"    on public.grupo_gastos for select
  using (public.es_del_grupo(grupo_id));
create policy "gastos grupo crear"  on public.grupo_gastos for insert
  with check (user_id = auth.uid() and public.es_del_grupo(grupo_id));
create policy "gastos grupo editar" on public.grupo_gastos for update
  using (public.es_del_grupo(grupo_id)) with check (public.es_del_grupo(grupo_id));
create policy "gastos grupo borrar" on public.grupo_gastos for delete
  using (public.es_del_grupo(grupo_id));

-- Ver un grupo con su código de invitación (antes de unirse).
create or replace function public.ver_grupo_por_codigo(p_codigo text)
returns json language plpgsql stable security definer set search_path = public as $$
declare g public.grupos;
begin
  if auth.uid() is null then raise exception 'Hay que iniciar sesión'; end if;
  select * into g from public.grupos where codigo = upper(trim(p_codigo));
  if not found then return null; end if;
  return json_build_object(
    'id', g.id, 'nombre', g.nombre, 'tipo', g.tipo, 'miembros', g.miembros,
    'ocupados', (select coalesce(json_agg(a.miembro_id), '[]'::json) from public.grupo_accesos a where a.grupo_id = g.id),
    'ya_soy', exists (select 1 from public.grupo_accesos a where a.grupo_id = g.id and a.user_id = auth.uid())
  );
end $$;

-- Unirse a un grupo con su código: como un integrante que ya figura, o como uno nuevo.
create or replace function public.unirse_a_grupo(p_codigo text, p_miembro text default null, p_nombre text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare g public.grupos; v_miembro text;
begin
  if auth.uid() is null then raise exception 'Hay que iniciar sesión'; end if;
  select * into g from public.grupos where codigo = upper(trim(p_codigo)) for update;
  if not found then raise exception 'No existe un grupo con ese código'; end if;
  if exists (select 1 from public.grupo_accesos where grupo_id = g.id and user_id = auth.uid()) then
    return g.id;
  end if;

  if p_miembro is not null then
    if not exists (select 1 from jsonb_array_elements(g.miembros) m where m->>'id' = p_miembro) then
      raise exception 'Ese integrante no está en el grupo';
    end if;
    if exists (select 1 from public.grupo_accesos where grupo_id = g.id and miembro_id = p_miembro) then
      raise exception 'Ese integrante ya está vinculado a otra cuenta';
    end if;
    v_miembro := p_miembro;
  else
    if coalesce(trim(p_nombre), '') = '' then raise exception 'Falta tu nombre'; end if;
    v_miembro := 'm' || replace(gen_random_uuid()::text, '-', '');
    update public.grupos
       set miembros = miembros || jsonb_build_array(jsonb_build_object('id', v_miembro, 'nombre', left(trim(p_nombre), 40)))
     where id = g.id;
  end if;

  insert into public.grupo_accesos (grupo_id, user_id, miembro_id) values (g.id, auth.uid(), v_miembro);
  return g.id;
end $$;

revoke all on function public.ver_grupo_por_codigo(text) from public, anon;
revoke all on function public.unirse_a_grupo(text, text, text) from public, anon;
grant execute on function public.ver_grupo_por_codigo(text) to authenticated;
grant execute on function public.unirse_a_grupo(text, text, text) to authenticated;
grant execute on function public.es_del_grupo(uuid) to authenticated;

-- ---- Permisos para la app --------------------------------------------------
-- En proyectos nuevos de Supabase las tablas no siempre quedan habilitadas para
-- la app automáticamente. Se habilitan acá solo para usuarios con sesión
-- iniciada; qué filas ve cada uno lo siguen decidiendo las políticas de arriba.
grant usage on schema public to authenticated;
grant select, insert, update, delete
  on public.movimientos, public.grupos, public.grupo_accesos, public.grupo_gastos
  to authenticated;

-- Avisar a la API que hay tablas nuevas.
notify pgrst, 'reload schema';
