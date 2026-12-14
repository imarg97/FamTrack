-- 1. Direct self-select policy on family_members so login lookup never fails
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'family_members' AND policyname = 'family_members_select_self'
  ) THEN
    CREATE POLICY "family_members_select_self" ON public.family_members
      FOR SELECT USING (user_id = auth.uid());
  END IF;
END;
$$;

-- 2. Make create_family_with_member idempotent: return existing family if user already has one
CREATE OR REPLACE FUNCTION public.create_family_with_member(
  family_name TEXT,
  display_name TEXT,
  device_id TEXT,
  member_role TEXT DEFAULT 'both',
  preferred_language TEXT DEFAULT 'en',
  member_phone TEXT DEFAULT ''
)
RETURNS TABLE (
  family_id UUID,
  invite_code TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_family_id UUID;
  v_code TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT f.id, f.invite_code INTO v_family_id, v_code
  FROM public.family_members fm
  JOIN public.families f ON f.id = fm.family_id
  WHERE fm.user_id = v_user_id
  LIMIT 1;

  IF v_family_id IS NOT NULL THEN
    RETURN QUERY SELECT v_family_id, v_code;
    RETURN;
  END IF;

  v_code := UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));

  INSERT INTO public.families (name, invite_code, max_members)
  VALUES (TRIM(family_name), v_code, 4)
  RETURNING id INTO v_family_id;

  INSERT INTO public.family_members (
    user_id, family_id, device_id, display_name, role,
    member_role, preferred_language, phone, consent_accepted_at
  )
  VALUES (
    v_user_id, v_family_id, device_id, TRIM(display_name), 'admin',
    member_role, preferred_language, TRIM(COALESCE(member_phone, '')), NOW()
  );

  RETURN QUERY SELECT v_family_id, v_code;
END;
$$;
