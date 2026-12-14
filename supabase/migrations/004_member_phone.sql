-- FamTrack Migration 004: Store member mobile phone for direct family calling
ALTER TABLE public.family_members
  ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';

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
  )
  ON CONFLICT (user_id) DO UPDATE SET
    family_id = EXCLUDED.family_id,
    display_name = EXCLUDED.display_name,
    member_role = EXCLUDED.member_role,
    preferred_language = EXCLUDED.preferred_language,
    phone = EXCLUDED.phone;

  RETURN QUERY SELECT v_family_id, v_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_family_by_code(
  code TEXT,
  display_name TEXT,
  device_id TEXT,
  member_role TEXT DEFAULT 'both',
  preferred_language TEXT DEFAULT 'en',
  member_phone TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_family_id UUID;
  v_member_count INTEGER;
  v_max_members INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id, max_members INTO v_family_id, v_max_members
  FROM public.families
  WHERE invite_code = UPPER(TRIM(code))
  LIMIT 1;

  IF v_family_id IS NULL THEN
    RAISE EXCEPTION 'Invalid family invite code';
  END IF;

  SELECT COUNT(*) INTO v_member_count
  FROM public.family_members
  WHERE family_id = v_family_id;

  IF v_member_count >= v_max_members THEN
    RAISE EXCEPTION 'This family group is already full (% members)', v_max_members;
  END IF;

  INSERT INTO public.family_members (
    user_id, family_id, device_id, display_name, role,
    member_role, preferred_language, phone, consent_accepted_at
  )
  VALUES (
    v_user_id, v_family_id, device_id, TRIM(display_name), 'member',
    member_role, preferred_language, TRIM(COALESCE(member_phone, '')), NOW()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    family_id = EXCLUDED.family_id,
    display_name = EXCLUDED.display_name,
    member_role = EXCLUDED.member_role,
    preferred_language = EXCLUDED.preferred_language,
    phone = EXCLUDED.phone;

  RETURN v_family_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_family_with_member(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_family_with_member(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.join_family_by_code(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_family_by_code(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
