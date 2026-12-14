-- FamTrack PRD Migration 002: Smart Journey Assurance, Check-ins, Emergency Alerts & Privacy Controls
-- Zero-Cost Beta compliant (Supabase Free Plan, RLS isolated, minimal Realtime)

-- 1. Extend family_members with PRD role, consent, language, and sharing pause state
ALTER TABLE public.family_members
  ADD COLUMN IF NOT EXISTS member_role TEXT NOT NULL DEFAULT 'both'
    CHECK (member_role IN ('parent', 'caregiver', 'both')),
  ADD COLUMN IF NOT EXISTS sharing_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS consent_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS preferred_language TEXT NOT NULL DEFAULT 'en'
    CHECK (preferred_language IN ('en', 'hi'));

-- 2. Journeys (Smart Journey Assurance)
CREATE TABLE IF NOT EXISTS public.journeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  title TEXT NOT NULL, -- e.g. "Evening Walk", "Market Visit"
  start_label TEXT NOT NULL DEFAULT 'Home',
  destination_label TEXT NOT NULL,
  expected_arrival_at TIMESTAMPTZ NOT NULL,
  grace_period_minutes INTEGER NOT NULL DEFAULT 10 CHECK (grace_period_minutes BETWEEN 1 AND 120),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'reached', 'overdue', 'escalated', 'cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_journeys_family_status
  ON public.journeys (family_id, status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_journeys_user_started
  ON public.journeys (user_id, started_at DESC);

-- 3. Journey Check-ins & One-Tap Reassurance
CREATE TABLE IF NOT EXISTS public.journey_checkins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  journey_id UUID REFERENCES public.journeys(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  action_type TEXT NOT NULL
    CHECK (action_type IN ('okay', 'reached', 'running_late', 'call_me', 'sos')),
  extra_minutes INTEGER,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_journey_checkins_family_created
  ON public.journey_checkins (family_id, created_at DESC);

-- 4. Emergency Alerts (One-Tap SOS & Escalation)
CREATE TABLE IF NOT EXISTS public.emergency_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  triggered_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  triggered_by_name TEXT NOT NULL,
  journey_id UUID REFERENCES public.journeys(id) ON DELETE SET NULL,
  alert_type TEXT NOT NULL DEFAULT 'sos' CHECK (alert_type IN ('sos', 'missed_checkin')),
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'resolved')),
  acknowledged_by UUID REFERENCES auth.users(id),
  acknowledged_by_name TEXT,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emergency_alerts_family_status
  ON public.emergency_alerts (family_id, status, created_at DESC);

-- 5. Privacy & Consent Audit Events
CREATE TABLE IF NOT EXISTS public.audit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_family_created
  ON public.audit_events (family_id, created_at DESC);

-- 6. Row-Level Security
ALTER TABLE public.journeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journey_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;

-- Journeys policies
CREATE POLICY "journeys_select_family" ON public.journeys
  FOR SELECT USING (family_id = public.current_user_family_id());

CREATE POLICY "journeys_insert_self" ON public.journeys
  FOR INSERT WITH CHECK (
    user_id = auth.uid() AND family_id = public.current_user_family_id()
  );

CREATE POLICY "journeys_update_family" ON public.journeys
  FOR UPDATE USING (family_id = public.current_user_family_id());

-- Check-ins policies
CREATE POLICY "checkins_select_family" ON public.journey_checkins
  FOR SELECT USING (family_id = public.current_user_family_id());

CREATE POLICY "checkins_insert_self" ON public.journey_checkins
  FOR INSERT WITH CHECK (
    user_id = auth.uid() AND family_id = public.current_user_family_id()
  );

-- Emergency alerts policies
CREATE POLICY "alerts_select_family" ON public.emergency_alerts
  FOR SELECT USING (family_id = public.current_user_family_id());

CREATE POLICY "alerts_insert_self" ON public.emergency_alerts
  FOR INSERT WITH CHECK (
    triggered_by = auth.uid() AND family_id = public.current_user_family_id()
  );

CREATE POLICY "alerts_update_family" ON public.emergency_alerts
  FOR UPDATE USING (family_id = public.current_user_family_id());

-- Audit events policies
CREATE POLICY "audit_select_family" ON public.audit_events
  FOR SELECT USING (family_id = public.current_user_family_id());

CREATE POLICY "audit_insert_self" ON public.audit_events
  FOR INSERT WITH CHECK (
    user_id = auth.uid() AND family_id = public.current_user_family_id()
  );

-- 7. Realtime Publication for Journeys & Emergency Alerts
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.journeys;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.emergency_alerts;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.journey_checkins;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END;
$$;
