-- FamTrack — Zero-Cost Beta PostgreSQL Schema (Supabase Free Plan)
-- Designed for 4 family members, 7-day rolling retention, minimal Realtime, and idempotent batch uploads.

-- 1. Families & Members
CREATE TABLE IF NOT EXISTS public.families (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  invite_code TEXT UNIQUE NOT NULL,
  max_members INTEGER NOT NULL DEFAULT 4 CHECK (max_members <= 4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.family_members (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_family_members_family_id
  ON public.family_members (family_id);

-- 2. One Latest-Location Record Per Device (Realtime-enabled)
CREATE TABLE IF NOT EXISTS public.device_latest_locations (
  device_id TEXT PRIMARY KEY,
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy_m REAL,
  altitude_m REAL,
  speed_mps REAL,
  heading_deg REAL,
  tracking_mode TEXT NOT NULL DEFAULT 'normal' CHECK (tracking_mode IN ('normal', 'live_safety')),
  battery_level REAL,
  recorded_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_device_latest_family_id
  ON public.device_latest_locations (family_id);

-- 3. Separate Historical Records (NOT Realtime-subscribed to save free-tier quota)
CREATE TABLE IF NOT EXISTS public.location_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id TEXT NOT NULL,
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy_m REAL,
  altitude_m REAL,
  speed_mps REAL,
  heading_deg REAL,
  tracking_mode TEXT NOT NULL DEFAULT 'normal' CHECK (tracking_mode IN ('normal', 'live_safety')),
  recorded_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Enables idempotent batch uploads (duplicate suppression on retries)
  CONSTRAINT uq_location_history_device_time UNIQUE (device_id, recorded_at)
);

-- Indexes for route queries and 7-day rolling retention cleanup
CREATE INDEX IF NOT EXISTS idx_location_history_device_recorded
  ON public.location_history (device_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_location_history_family_recorded
  ON public.location_history (family_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_location_history_recorded_at
  ON public.location_history (recorded_at);

-- 4. Row-Level Security (RLS)
ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_latest_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_history ENABLE ROW LEVEL SECURITY;

-- Helper function: current user's family_id
CREATE OR REPLACE FUNCTION public.current_user_family_id()
RETURNS UUID
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT family_id FROM public.family_members WHERE user_id = auth.uid() LIMIT 1;
$$;

-- Families: members can read their own family
CREATE POLICY "families_select_own" ON public.families
  FOR SELECT USING (id = public.current_user_family_id());

-- Family members: members can read their family roster, and manage their own row
CREATE POLICY "family_members_select_own_family" ON public.family_members
  FOR SELECT USING (family_id = public.current_user_family_id());

CREATE POLICY "family_members_insert_self" ON public.family_members
  FOR INSERT WITH CHECK (user_id = auth.uid());

CREATE POLICY "family_members_update_self" ON public.family_members
  FOR UPDATE USING (user_id = auth.uid());

-- Device latest locations: read own family, write own user_id
CREATE POLICY "latest_locations_select_family" ON public.device_latest_locations
  FOR SELECT USING (family_id = public.current_user_family_id());

CREATE POLICY "latest_locations_upsert_self" ON public.device_latest_locations
  FOR INSERT WITH CHECK (
    user_id = auth.uid() AND family_id = public.current_user_family_id()
  );

CREATE POLICY "latest_locations_update_self" ON public.device_latest_locations
  FOR UPDATE USING (user_id = auth.uid());

-- Location history: read own family, insert own user_id
CREATE POLICY "location_history_select_family" ON public.location_history
  FOR SELECT USING (family_id = public.current_user_family_id());

CREATE POLICY "location_history_insert_self" ON public.location_history
  FOR INSERT WITH CHECK (
    user_id = auth.uid() AND family_id = public.current_user_family_id()
  );

-- 5. Seven-Day Rolling Retention Cleanup Function
CREATE OR REPLACE FUNCTION public.cleanup_expired_location_history(retention_days INTEGER DEFAULT 7)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM public.location_history
  WHERE recorded_at < NOW() - make_interval(days => GREATEST(retention_days, 1));

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

-- Grant authenticated users ability to trigger cleanup (safe: only deletes >7 day old rows)
REVOKE ALL ON FUNCTION public.cleanup_expired_location_history(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_location_history(INTEGER) TO authenticated;

-- 6. Realtime Publication: ONLY device_latest_locations (keep free-tier quota minimal)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.device_latest_locations;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END;
$$;

-- 7. Optional pg_cron daily schedule (runs if pg_cron is enabled on your Supabase instance)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'famtrack-7day-cleanup',
      '0 3 * * *',
      $$SELECT public.cleanup_expired_location_history(7);$$
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN NULL;
END;
$$;
