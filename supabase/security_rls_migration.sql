-- ============================================================================
-- OVERPLAY ESPORTS — MIGRACIÓN DE SEGURIDAD (RLS ESTRICTO + SUPABASE AUTH)
-- ============================================================================
-- Ejecutar este script en: Supabase Dashboard -> SQL Editor -> New Query
-- IMPORTANTE: Antes de ejecutar, crea tu usuario Superadmin en:
--   Supabase Dashboard -> Authentication -> Users -> Add User
--   con tu correo (pamacheyt@gmail.com) y una contraseña segura.
-- ============================================================================

-- 1. Funciones auxiliares SECURITY DEFINER (evitan recursión infinita en RLS)
CREATE OR REPLACE FUNCTION public.is_approved_builder_user()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.builder_users
    WHERE lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      AND status = 'approved'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_builder_superadmin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.builder_users
    WHERE lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      AND status = 'approved'
      AND role = 'superadmin'
  );
$$;

-- ============================================================================
-- 2. TABLA: builder_users (Usuarios y permisos del Builder)
-- ============================================================================
ALTER TABLE public.builder_users ENABLE ROW LEVEL SECURITY;

-- Eliminar TODAS las políticas previas de builder_users sin importar su nombre
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'builder_users'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.builder_users', pol.policyname);
  END LOOP;
END $$;

-- Cada usuario autenticado puede ver su propio registro; el superadmin ve todos
CREATE POLICY "builder_users_select_own_or_admin"
  ON public.builder_users FOR SELECT
  TO authenticated
  USING (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    OR public.is_builder_superadmin()
  );

-- Un usuario recién registrado en Supabase Auth solo puede crear su propio registro como 'editor' + 'pending'
CREATE POLICY "builder_users_insert_pending_self"
  ON public.builder_users FOR INSERT
  TO authenticated
  WITH CHECK (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    AND role = 'editor'
    AND status = 'pending'
  );

-- Solo el superadmin puede aprobar, rechazar, cambiar roles, secciones o eliminar usuarios
CREATE POLICY "builder_users_superadmin_update"
  ON public.builder_users FOR UPDATE
  TO authenticated
  USING (public.is_builder_superadmin())
  WITH CHECK (public.is_builder_superadmin());

CREATE POLICY "builder_users_superadmin_delete"
  ON public.builder_users FOR DELETE
  TO authenticated
  USING (public.is_builder_superadmin());

-- ============================================================================
-- 3. TABLA: tournament_registrations (Inscripciones con datos personales PII)
-- ============================================================================
ALTER TABLE public.tournament_registrations ENABLE ROW LEVEL SECURITY;

-- Eliminar políticas inseguras previas
DROP POLICY IF EXISTS "Allow public insert tournament_registrations" ON public.tournament_registrations;
DROP POLICY IF EXISTS "Allow public read tournament_registrations" ON public.tournament_registrations;
DROP POLICY IF EXISTS "Allow public update tournament_registrations" ON public.tournament_registrations;
DROP POLICY IF EXISTS "Allow public delete tournament_registrations" ON public.tournament_registrations;
DROP POLICY IF EXISTS "registrations_public_insert" ON public.tournament_registrations;
DROP POLICY IF EXISTS "registrations_staff_select" ON public.tournament_registrations;
DROP POLICY IF EXISTS "registrations_staff_update" ON public.tournament_registrations;
DROP POLICY IF EXISTS "registrations_staff_delete" ON public.tournament_registrations;

-- Cualquier jugador puede enviar su inscripción (INSERT únicamente)
CREATE POLICY "registrations_public_insert"
  ON public.tournament_registrations FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- SOLO staff autenticado y aprobado en el Builder puede leer, aprobar/rechazar o borrar inscripciones
CREATE POLICY "registrations_staff_select"
  ON public.tournament_registrations FOR SELECT
  TO authenticated
  USING (public.is_approved_builder_user());

CREATE POLICY "registrations_staff_update"
  ON public.tournament_registrations FOR UPDATE
  TO authenticated
  USING (public.is_approved_builder_user())
  WITH CHECK (public.is_approved_builder_user());

CREATE POLICY "registrations_staff_delete"
  ON public.tournament_registrations FOR DELETE
  TO authenticated
  USING (public.is_approved_builder_user());

-- ============================================================================
-- 4. TABLA: team_groups (Contenido CMS público de la web)
-- ============================================================================
ALTER TABLE public.team_groups ENABLE ROW LEVEL SECURITY;

-- Eliminar posibles políticas permisivas previas (ajusta el nombre si creaste otra manualmente)
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'team_groups'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.team_groups', pol.policyname);
  END LOOP;
END $$;

-- La web pública solo puede LEER el contenido
CREATE POLICY "team_groups_public_select"
  ON public.team_groups FOR SELECT
  TO anon, authenticated
  USING (true);

-- Solo staff autenticado y aprobado en el Builder puede crear/editar/borrar contenido
CREATE POLICY "team_groups_staff_insert"
  ON public.team_groups FOR INSERT
  TO authenticated
  WITH CHECK (public.is_approved_builder_user());

CREATE POLICY "team_groups_staff_update"
  ON public.team_groups FOR UPDATE
  TO authenticated
  USING (public.is_approved_builder_user())
  WITH CHECK (public.is_approved_builder_user());

CREATE POLICY "team_groups_staff_delete"
  ON public.team_groups FOR DELETE
  TO authenticated
  USING (public.is_approved_builder_user());

-- ============================================================================
-- 5. TABLA: team_members (Si existe en tu proyecto)
-- ============================================================================
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'team_members'
  ) THEN
    EXECUTE 'ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY';

    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'team_members'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.team_members', pol.policyname);
    END LOOP;

    EXECUTE 'CREATE POLICY "team_members_public_select" ON public.team_members FOR SELECT TO anon, authenticated USING (true)';
    EXECUTE 'CREATE POLICY "team_members_staff_insert" ON public.team_members FOR INSERT TO authenticated WITH CHECK (public.is_approved_builder_user())';
    EXECUTE 'CREATE POLICY "team_members_staff_update" ON public.team_members FOR UPDATE TO authenticated USING (public.is_approved_builder_user()) WITH CHECK (public.is_approved_builder_user())';
    EXECUTE 'CREATE POLICY "team_members_staff_delete" ON public.team_members FOR DELETE TO authenticated USING (public.is_approved_builder_user())';
  END IF;
END $$;
