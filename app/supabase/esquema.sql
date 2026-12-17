-- =====================================================================================================
-- Base de datos en Supabase
-- Pégalo entero en Supabase → SQL Editor → New query → Run. Se puede volver a ejecutar sin romper nada.
--
-- Quién ve qué (lo hace cumplir la base de datos, no la app):
--   estudiante  sube sus grabaciones (con consentimiento), ve y borra solo las suyas. No ve calificaciones.
--   profesor    ve todas las grabaciones con consentimiento y el nombre del estudiante; crea, ve y cambia solo
--               sus propias calificaciones.
--   admin       (entra con el enlace ?admin, sin botón en la app) marca en cada grabación el segundo del video en
--               que se hace cada una de las 21 posiciones y la aprueba. Solo las aprobadas ven los profesores.
--   Por ahora cualquiera puede registrarse como profesor (perfiles.aprobado = true por defecto). Para exigir
--   aprobación más adelante: ver «Aprobar profesores» al final.
-- =====================================================================================================

-- ------------------------------------------------------------------------------------------- tablas
create table if not exists public.perfiles (
  id        uuid primary key references auth.users (id) on delete cascade,
  nombre    text not null check (char_length(nombre) between 1 and 80),
  rol       text not null check (rol in ('estudiante', 'profesor')),
  aprobado  boolean not null default true,
  creado    timestamptz not null default now()
);
-- Admite el rol 'admin' (la tabla se creó antes con solo dos roles).
alter table public.perfiles drop constraint if exists perfiles_rol_check;
alter table public.perfiles add constraint perfiles_rol_check check (rol in ('estudiante', 'profesor', 'admin'));

create table if not exists public.grabaciones (
  id              uuid primary key,
  estudiante      uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  kata            text not null default 'heian_shodan',
  grabada         timestamptz not null,               -- cuándo se grabó en el teléfono
  subida          timestamptz not null default now(),
  duracion_s      real,
  video           text,                               -- ruta en el almacén «grabaciones»
  analisis        text,                               -- ruta del JSON con el esqueleto y la evaluación
  resultado       jsonb not null,                     -- evaluación automática: por movimiento, momento y tramo
  consentimiento  jsonb not null,                     -- texto aceptado, versión, fecha, menor/tutor
  version_app     text,
  version_modelo  text,
  lista           boolean not null default false      -- true cuando el video y el análisis ya están subidos
);
-- Las marca el admin: segundos del video de cada una de las 21 posiciones. «aprobada» deja verla a los profesores.
alter table public.grabaciones add column if not exists posiciones jsonb;
alter table public.grabaciones add column if not exists aprobada boolean not null default false;
create index if not exists grabaciones_estudiante on public.grabaciones (estudiante);

create table if not exists public.calificaciones (
  grabacion   uuid not null references public.grabaciones (id) on delete cascade,
  profesor    uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  movimiento  smallint not null check (movimiento >= 1),
  nota        smallint check (nota between 1 and 5),
  errores     text[] not null default '{}',
  comentario  text check (char_length(comentario) <= 2000),
  inicio_s    real,                                   -- tramo corregido por el profesor (null = el del modelo)
  fin_s       real,
  actualizada timestamptz not null default now(),
  primary key (grabacion, profesor, movimiento)
);
create index if not exists calificaciones_profesor on public.calificaciones (profesor);

-- ------------------------------------------------------------------------------------------- funciones
-- ¿El usuario que hace la petición es un profesor aprobado? (security definer: puede leer perfiles sin RLS)
create or replace function public.es_profesor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfiles where id = (select auth.uid()) and rol = 'profesor' and aprobado);
$$;

-- ¿El usuario que hace la petición es estudiante?
create or replace function public.es_estudiante() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfiles where id = (select auth.uid()) and rol = 'estudiante');
$$;

-- ¿El usuario que hace la petición es admin?
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfiles where id = (select auth.uid()) and rol = 'admin');
$$;

-- Al crear una cuenta se crea su perfil con el nombre y el rol elegidos en la app.
create or replace function public.nuevo_usuario() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfiles (id, nombre, rol)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'nombre'), ''), split_part(new.email, '@', 1)), 80),
    case new.raw_user_meta_data ->> 'rol' when 'profesor' then 'profesor' when 'admin' then 'admin' else 'estudiante' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users for each row execute function public.nuevo_usuario();

-- Borra la cuenta de quien lo pide, con su perfil, sus grabaciones y sus calificaciones (en cascada).
-- La app borra antes los archivos del almacén.
create or replace function public.borrar_mi_cuenta() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;

revoke all on function public.es_profesor(), public.es_estudiante(), public.es_admin(), public.borrar_mi_cuenta() from public, anon;
grant execute on function public.es_profesor(), public.es_estudiante(), public.es_admin(), public.borrar_mi_cuenta() to authenticated;

-- ------------------------------------------------------------------------------------------- permisos (RLS)
alter table public.perfiles enable row level security;
alter table public.grabaciones enable row level security;
alter table public.calificaciones enable row level security;

revoke all on public.perfiles, public.grabaciones, public.calificaciones from anon;
revoke all on public.perfiles, public.grabaciones, public.calificaciones from authenticated;
grant select on public.perfiles to authenticated;
grant update (nombre) on public.perfiles to authenticated;               -- el rol no se puede cambiar desde la app
grant select, insert, delete on public.grabaciones to authenticated;
grant update (lista) on public.grabaciones to authenticated;
grant update (posiciones, aprobada) on public.grabaciones to authenticated;  -- solo el admin (ver solo_admin_etiqueta)              -- solo marcar «ya subida»
grant select, insert, update, delete on public.calificaciones to authenticated;

drop policy if exists "perfil propio o profesor" on public.perfiles;
create policy "perfil propio o profesor" on public.perfiles for select to authenticated
  using (id = (select auth.uid()) or (select public.es_profesor()) or (select public.es_admin()));
drop policy if exists "cambiar mi nombre" on public.perfiles;
create policy "cambiar mi nombre" on public.perfiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "estudiante sube las suyas" on public.grabaciones;
create policy "estudiante sube las suyas" on public.grabaciones for insert to authenticated
  with check (estudiante = (select auth.uid()) and (select public.es_estudiante()));
drop policy if exists "ver: las mías o, si soy profesor, las listas" on public.grabaciones;
create policy "ver: las mías o, si soy profesor, las listas" on public.grabaciones for select to authenticated
  using (
    estudiante = (select auth.uid())
    or (lista and aprobada and (select public.es_profesor()))
    or (lista and (select public.es_admin()))
  );
drop policy if exists "marcar como subida" on public.grabaciones;
create policy "marcar como subida" on public.grabaciones for update to authenticated
  using (estudiante = (select auth.uid())) with check (estudiante = (select auth.uid()));
drop policy if exists "estudiante borra las suyas" on public.grabaciones;
create policy "estudiante borra las suyas" on public.grabaciones for delete to authenticated
  using (estudiante = (select auth.uid()));

-- El admin marca las posiciones y aprueba; nadie más puede cambiarlas (ni siquiera el dueño de la grabación).
drop policy if exists "admin etiqueta" on public.grabaciones;
create policy "admin etiqueta" on public.grabaciones for update to authenticated
  using (lista and (select public.es_admin())) with check ((select public.es_admin()));
create or replace function public.solo_admin_etiqueta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.posiciones is distinct from old.posiciones or new.aprobada is distinct from old.aprobada)
     and not (select public.es_admin()) then
    raise exception 'Solo el admin puede marcar las posiciones y aprobar' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists solo_admin_etiqueta on public.grabaciones;
create trigger solo_admin_etiqueta before update on public.grabaciones for each row execute function public.solo_admin_etiqueta();

drop policy if exists "profesor: sus calificaciones" on public.calificaciones;
create policy "profesor: sus calificaciones" on public.calificaciones for all to authenticated
  using (profesor = (select auth.uid()) and (select public.es_profesor()))
  with check (
    profesor = (select auth.uid()) and (select public.es_profesor())
    and exists (select 1 from public.grabaciones g where g.id = grabacion and g.lista and g.aprobada)
  );

-- ------------------------------------------------------------------------------------------- almacén de archivos
-- Privado: los videos solo se ven con enlaces temporales que da Supabase a quien tiene permiso.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('grabaciones', 'grabaciones', false, 52428800, array['video/webm', 'video/mp4', 'application/json'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Cada estudiante escribe solo en su carpeta: grabaciones/<su id>/<id de la grabación>.webm|.json
drop policy if exists "grabaciones: subir a mi carpeta" on storage.objects;
create policy "grabaciones: subir a mi carpeta" on storage.objects for insert to authenticated
  with check (bucket_id = 'grabaciones' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "grabaciones: reemplazar en mi carpeta" on storage.objects;
create policy "grabaciones: reemplazar en mi carpeta" on storage.objects for update to authenticated
  using (bucket_id = 'grabaciones' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "grabaciones: borrar de mi carpeta" on storage.objects;
create policy "grabaciones: borrar de mi carpeta" on storage.objects for delete to authenticated
  using (bucket_id = 'grabaciones' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- El admin puede reemplazar un video (p. ej. para rehacer la censura) en la misma ruta, sin tocar la fila.
drop policy if exists "admin: subir videos" on storage.objects;
create policy "admin: subir videos" on storage.objects for insert to authenticated
  with check (bucket_id = 'grabaciones' and (select public.es_admin()));
drop policy if exists "admin: reemplazar videos" on storage.objects;
create policy "admin: reemplazar videos" on storage.objects for update to authenticated
  using (bucket_id = 'grabaciones' and (select public.es_admin()));
drop policy if exists "grabaciones: ver las mías o, si soy profesor, las listas" on storage.objects;
create policy "grabaciones: ver las mías o, si soy profesor, las listas" on storage.objects for select to authenticated
  using (
    bucket_id = 'grabaciones' and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.es_admin())
      or ((select public.es_profesor()) and exists (
        select 1 from public.grabaciones g where g.lista and g.aprobada and (g.video = storage.objects.name or g.analisis = storage.objects.name)))
    )
  );

-- =====================================================================================================
-- Aprobar profesores (para más adelante, cuando la app no sea solo para conocidos):
--   alter table public.perfiles alter column aprobado set default false;   -- nuevos profesores sin acceso
--   update public.perfiles set aprobado = true where id = '<id del profesor>';  -- aprobar a uno
-- (Para los estudiantes «aprobado» no se usa.)
-- =====================================================================================================
