-- FamTrack Migration 006: Least-privilege table grants & security audit fixes
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, PUBLIC;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

GRANT SELECT ON public.families TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.family_members TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.device_latest_locations TO authenticated;
GRANT SELECT, INSERT ON public.location_history TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.journeys TO authenticated;
GRANT SELECT, INSERT ON public.journey_checkins TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.emergency_alerts TO authenticated;
GRANT SELECT, INSERT ON public.audit_events TO authenticated;

REVOKE EXECUTE ON FUNCTION public.current_user_family_id() FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_family_id() TO authenticated;

DROP FUNCTION IF EXISTS public.create_family_with_member(TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.join_family_by_code(TEXT, TEXT, TEXT, TEXT, TEXT);
