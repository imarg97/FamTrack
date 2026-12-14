import { useEffect, useState } from 'react';
import { saveFamilyContactPhone } from '../services/famtrackApi';
import { isSupabaseConfigured, supabase } from '../services/supabase';
import { MemberRole, UserProfile } from '../types';

interface AuthViewProps {
  onAuthenticated: (profile: UserProfile) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [step, setStep] = useState<'auth' | 'family' | 'created_code' | 'reset_password'>('auth');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [familyMode, setFamilyMode] = useState<'join' | 'create'>('join');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [createdCode, setCreatedCode] = useState('');
  const [createdProfile, setCreatedProfile] = useState<UserProfile | null>(null);
  const [copied, setCopied] = useState(false);
  const [role, setRole] = useState<MemberRole>('both');
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setStep('reset_password');
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  async function completeFamilySetup(userId: string) {
    const deviceId = `web-${userId.slice(0, 8)}`;
    if (familyMode === 'create') {
      const { data, error } = await supabase.rpc('create_family_with_member', {
        family_name: familyName.trim(),
        display_name: displayName.trim(),
        device_id: deviceId,
        member_role: role,
        preferred_language: 'en',
        member_phone: phone.trim(),
      });
      if (error || !data || !data[0]) {
        throw new Error(error?.message ?? 'Could not create family.');
      }
      const created = data[0] as { family_id: string; invite_code: string };
      if (phone.trim()) {
        saveFamilyContactPhone(userId, displayName.trim(), phone.trim());
      }
      setCreatedCode(created.invite_code);
      setCreatedProfile({
        userId,
        familyId: created.family_id,
        deviceId,
        displayName: displayName.trim(),
        phone: phone.trim(),
        memberRole: role,
        sharingPaused: false,
        isDemo: false,
      });
      setStep('created_code');
    } else {
      const { data: familyId, error } = await supabase.rpc(
        'join_family_by_code',
        {
          code: inviteCode.trim().toUpperCase(),
          display_name: displayName.trim(),
          device_id: deviceId,
          member_role: role,
          preferred_language: 'en',
          member_phone: phone.trim(),
        }
      );
      if (error || !familyId) {
        throw new Error(error?.message ?? 'Invalid family invite code.');
      }
      if (phone.trim()) {
        saveFamilyContactPhone(userId, displayName.trim(), phone.trim());
      }
      onAuthenticated({
        userId,
        familyId: String(familyId),
        deviceId,
        displayName: displayName.trim(),
        phone: phone.trim(),
        memberRole: role,
        sharingPaused: false,
        isDemo: false,
      });
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!isSupabaseConfigured) {
      setErrorMsg('Supabase is not configured in environment variables.');
      return;
    }
    if (!email.trim() || password.length < 6) {
      setErrorMsg('Enter a valid email and password (at least 6 characters).');
      return;
    }

    setLoading(true);
    try {
      if (authMode === 'signup') {
        if (!displayName.trim()) {
          setErrorMsg('Please enter your name.');
          return;
        }
        if (!phone.trim()) {
          setErrorMsg('Please enter your mobile number.');
          return;
        }
        if (familyMode === 'join' && !inviteCode.trim()) {
          setErrorMsg('Enter the 6-character family code (or switch to Create new family).');
          return;
        }
        if (familyMode === 'create' && !familyName.trim()) {
          setErrorMsg('Enter a family name (e.g. Nair Family).');
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) {
          // If the user already registered (e.g. retrying after a failed family code), sign them in seamlessly
          if (error.message.toLowerCase().includes('already registered')) {
            const { data: signInData, error: signInErr } =
              await supabase.auth.signInWithPassword({
                email: email.trim(),
                password,
              });
            if (signInErr || !signInData.user) {
              setErrorMsg(
                'Account already exists. Switch to "Sign in" with your password.'
              );
              return;
            }
            const { data: existingMember } = await supabase
              .from('family_members')
              .select(
                'family_id, device_id, display_name, phone, member_role, sharing_paused'
              )
              .eq('user_id', signInData.user.id)
              .maybeSingle();

            if (existingMember) {
              onAuthenticated({
                userId: signInData.user.id,
                familyId: String(existingMember.family_id),
                deviceId: String(existingMember.device_id),
                displayName: String(existingMember.display_name),
                phone: existingMember.phone ? String(existingMember.phone) : '',
                memberRole:
                  existingMember.member_role === 'parent' ||
                  existingMember.member_role === 'caregiver'
                    ? existingMember.member_role
                    : 'both',
                sharingPaused: Boolean(existingMember.sharing_paused),
                isDemo: false,
              });
              return;
            }
            await completeFamilySetup(signInData.user.id);
            return;
          }
          setErrorMsg(error.message);
          return;
        }
        if (!data.user) {
          setErrorMsg('Could not create account.');
          return;
        }
        if (!data.session) {
          setInfoMsg(
            'Account created! Confirm your email (or turn off Confirm email in Supabase), then Sign in.'
          );
          setAuthMode('signin');
          return;
        }

        await completeFamilySetup(data.user.id);
        return;
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error || !data.user) {
        setErrorMsg(error?.message ?? 'Unable to sign in.');
        return;
      }

      const { data: member, error: memberError } = await supabase
        .from('family_members')
        .select(
          'family_id, device_id, display_name, phone, member_role, sharing_paused'
        )
        .eq('user_id', data.user.id)
        .maybeSingle();

      if (memberError) {
        setErrorMsg(`Could not load your family profile: ${memberError.message}`);
        return;
      }

      if (!member) {
        setPendingUserId(data.user.id);
        setStep('family');
        return;
      }

      if (member.phone) {
        saveFamilyContactPhone(
          data.user.id,
          String(member.display_name),
          String(member.phone)
        );
      }

      onAuthenticated({
        userId: data.user.id,
        familyId: String(member.family_id),
        deviceId: String(member.device_id),
        displayName: String(member.display_name),
        phone: member.phone ? String(member.phone) : '',
        memberRole:
          member.member_role === 'parent' || member.member_role === 'caregiver'
            ? member.member_role
            : 'both',
        sharingPaused: Boolean(member.sharing_paused),
        isDemo: false,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setErrorMsg('Enter your email above first, then tap Forgot password.');
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        { redirectTo: window.location.origin }
      );
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setInfoMsg('Password reset link sent to your email.');
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdatePassword(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (password.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setInfoMsg('Password updated! You can now sign in.');
      setStep('auth');
      setAuthMode('signin');
    } finally {
      setLoading(false);
    }
  }

  async function handleFamilySubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!pendingUserId || !displayName.trim()) {
      setErrorMsg('Please enter your name.');
      return;
    }
    if (familyMode === 'join' && !inviteCode.trim()) {
      setErrorMsg('Enter the 6-character family code.');
      return;
    }
    if (familyMode === 'create' && !familyName.trim()) {
      setErrorMsg('Please enter a family name.');
      return;
    }

    setLoading(true);
    try {
      await completeFamilySetup(pendingUserId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not set up family.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="scroll-area"
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        paddingTop: 28,
        paddingBottom: 36,
      }}
    >
      {/* Hero Brand Header */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          marginBottom: 24,
        }}
      >
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: 20,
            background: 'rgba(212, 163, 115, 0.14)',
            border: '1px solid rgba(212, 163, 115, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 14,
            boxShadow: '0 0 28px rgba(212, 163, 115, 0.12)',
          }}
        >
          <span
            className="material-symbols-outlined icon-filled"
            style={{ fontSize: 34, color: 'var(--primary-bright)' }}
          >
            shield_with_heart
          </span>
        </div>

        <h1
          className="font-headline"
          style={{
            margin: 0,
            fontSize: 32,
            fontWeight: 700,
            letterSpacing: '-0.02em',
          }}
        >
          FamTrack
        </h1>
        <p
          style={{
            margin: '6px 0 12px',
            color: 'var(--text-secondary)',
            fontSize: 15,
            lineHeight: '22px',
            maxWidth: 320,
          }}
        >
          Know your loved ones reached safely, without constant calls.
        </p>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 14px',
            borderRadius: 9999,
            background: 'var(--sage-bg)',
            color: 'var(--sage)',
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 15 }}>
            lock
          </span>
          <span>Private 4-member family circle · Encrypted</span>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            background: 'var(--danger-bg)',
            border: '1px solid var(--danger-border)',
            borderRadius: 14,
            padding: '12px 14px',
            marginBottom: 14,
            fontSize: 13,
            color: 'var(--danger-text)',
          }}
        >
          {errorMsg}
        </div>
      )}

      {infoMsg && (
        <div
          style={{
            background: 'rgba(212, 163, 115, 0.14)',
            border: '1px solid var(--primary)',
            borderRadius: 14,
            padding: '12px 14px',
            marginBottom: 14,
            fontSize: 13,
            color: 'var(--primary-bright)',
            lineHeight: '19px',
          }}
        >
          {infoMsg}
        </div>
      )}

      {step === 'auth' && (
        <>
          <form className="card" onSubmit={handleAuthSubmit}>
            <div
              style={{
                display: 'flex',
                gap: 6,
                background: 'var(--surface-mid)',
                padding: 4,
                borderRadius: 9999,
                marginBottom: 18,
              }}
            >
              {(['signin', 'signup'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setAuthMode(m);
                    setErrorMsg(null);
                  }}
                  style={{
                    flex: 1,
                    padding: '10px 0',
                    borderRadius: 9999,
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: 14,
                    background:
                      authMode === m ? 'var(--primary)' : 'transparent',
                    color:
                      authMode === m
                        ? 'var(--on-primary)'
                        : 'var(--text-secondary)',
                  }}
                >
                  {m === 'signin' ? 'Sign in' : 'Create account'}
                </button>
              ))}
            </div>

            {authMode === 'signup' && (
              <>
                <label
                  style={{
                    display: 'block',
                    fontSize: 13,
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                    marginBottom: 6,
                  }}
                >
                  Your name
                </label>
                <input
                  className="input"
                  placeholder="e.g. Anurag, Abhiram, Gangadharan, Jalaja"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  style={{ marginBottom: 14 }}
                />

                <label
                  style={{
                    display: 'block',
                    fontSize: 13,
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                    marginBottom: 6,
                  }}
                >
                  Mobile number
                </label>
                <input
                  className="input"
                  type="tel"
                  placeholder="+91 98..."
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ marginBottom: 14 }}
                />
              </>
            )}

            <label
              style={{
                display: 'block',
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--text-secondary)',
                marginBottom: 6,
              }}
            >
              Email
            </label>
            <input
              className="input"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ marginBottom: 14 }}
            />

            <label
              style={{
                display: 'block',
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--text-secondary)',
                marginBottom: 6,
              }}
            >
              Password
            </label>
            <div style={{ position: 'relative', marginBottom: 14 }}>
              <input
                className="input"
                type={showPassword ? 'text' : 'password'}
                placeholder="At least 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ paddingRight: 48 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label="Toggle password visibility"
                style={{
                  position: 'absolute',
                  right: 8,
                  top: 7,
                  width: 40,
                  height: 40,
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>

            {authMode === 'signup' && (
              <div
                style={{
                  background: 'var(--surface-mid)',
                  borderRadius: 16,
                  padding: 14,
                  marginBottom: 16,
                  border: '1px solid var(--border)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    gap: 6,
                    marginBottom: 12,
                  }}
                >
                  {(['join', 'create'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setFamilyMode(m)}
                      style={{
                        flex: 1,
                        padding: '8px 0',
                        borderRadius: 10,
                        border: `1px solid ${
                          familyMode === m ? 'var(--sage)' : 'var(--border)'
                        }`,
                        cursor: 'pointer',
                        fontWeight: 700,
                        fontSize: 12,
                        background:
                          familyMode === m ? 'var(--sage-bg)' : 'var(--surface)',
                        color:
                          familyMode === m
                            ? 'var(--sage)'
                            : 'var(--text-secondary)',
                      }}
                    >
                      {m === 'join' ? 'Join with code' : 'Create new family'}
                    </button>
                  ))}
                </div>

                {familyMode === 'join' ? (
                  <input
                    className="input"
                    placeholder="6-digit family code (e.g. 9624B3)"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    style={{ letterSpacing: 2, fontWeight: 700 }}
                  />
                ) : (
                  <input
                    className="input"
                    placeholder="Family name (e.g. Nair Family)"
                    value={familyName}
                    onChange={(e) => setFamilyName(e.target.value)}
                  />
                )}
              </div>
            )}

            <button className="btn btn-primary" type="submit" disabled={loading}>
              {loading
                ? 'Please wait...'
                : authMode === 'signin'
                ? 'Sign in to family'
                : familyMode === 'join'
                ? 'Create account & join family'
                : 'Create account & get code'}
            </button>

            {authMode === 'signin' && (
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={loading}
                style={{
                  width: '100%',
                  marginTop: 12,
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Forgot password?
              </button>
            )}
          </form>

          {/* 3-Step Visual Guide */}
          <div className="card" style={{ padding: '16px 18px' }}>
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: 'var(--text-secondary)',
                marginBottom: 12,
              }}
            >
              How your private family code works
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                { num: '1', text: 'Create your account with name & mobile number' },
                { num: '2', text: 'Join with an existing 6-digit code or create a family' },
                { num: '3', text: 'Share the code with up to 4 family members' },
              ].map((item) => (
                <div
                  key={item.num}
                  style={{ display: 'flex', alignItems: 'center', gap: 10 }}
                >
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      background: 'var(--surface-high)',
                      color: 'var(--primary-bright)',
                      fontSize: 12,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {item.num}
                  </span>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    {item.text}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {step === 'family' && (
        <form className="card" onSubmit={handleFamilySubmit}>
          <h2 style={{ margin: '0 0 14px', fontSize: 20 }}>
            Join or create your family
          </h2>
          <div
            style={{
              display: 'flex',
              gap: 6,
              background: 'var(--surface-mid)',
              padding: 4,
              borderRadius: 9999,
              marginBottom: 16,
            }}
          >
            {(['join', 'create'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setFamilyMode(m)}
                style={{
                  flex: 1,
                  padding: '9px 0',
                  borderRadius: 9999,
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: 13,
                  background:
                    familyMode === m ? 'var(--primary)' : 'transparent',
                  color:
                    familyMode === m
                      ? 'var(--on-primary)'
                      : 'var(--text-secondary)',
                }}
              >
                {m === 'join' ? 'Join with code' : 'Create family'}
              </button>
            ))}
          </div>

          <input
            className="input"
            placeholder="Your name (e.g. Anurag, Jalaja)"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            style={{ marginBottom: 12 }}
          />

          <input
            className="input"
            type="tel"
            placeholder="Your mobile number (+91...)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            style={{ marginBottom: 12 }}
          />

          {familyMode === 'create' ? (
            <input
              className="input"
              placeholder="Family name (e.g. Nair Family)"
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
              style={{ marginBottom: 14 }}
            />
          ) : (
            <input
              className="input"
              placeholder="6-digit family code (e.g. 9624B3)"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              style={{ marginBottom: 14, letterSpacing: 2, fontWeight: 700 }}
            />
          )}

          <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
            {(['parent', 'caregiver', 'both'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                style={{
                  flex: 1,
                  padding: '10px 0',
                  borderRadius: 12,
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: 13,
                  background:
                    role === r ? 'var(--sage-bg)' : 'var(--surface-high)',
                  color: role === r ? 'var(--sage)' : 'var(--text-secondary)',
                  border: `1px solid ${
                    role === r ? 'var(--sage)' : 'var(--border)'
                  }`,
                }}
              >
                {r[0].toUpperCase() + r.slice(1)}
              </button>
            ))}
          </div>

          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading
              ? 'Saving...'
              : familyMode === 'create'
              ? 'Create family & get code'
              : 'Join family'}
          </button>
        </form>
      )}

      {step === 'reset_password' && (
        <form className="card" onSubmit={handleUpdatePassword}>
          <h2 style={{ margin: '0 0 12px', fontSize: 20 }}>Set new password</h2>
          <input
            className="input"
            type="password"
            placeholder="New password (6+ characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ marginBottom: 16 }}
          />
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? 'Updating...' : 'Save new password'}
          </button>
        </form>
      )}

      {step === 'created_code' && createdProfile && (
        <div className="card" style={{ textAlign: 'center', padding: 26 }}>
          <div style={{ fontSize: 14, color: 'var(--sage)', fontWeight: 700 }}>
            Family circle ready
          </div>
          <h2 style={{ margin: '8px 0 6px', fontSize: 22 }}>
            Your 6-digit invite code
          </h2>
          <p
            style={{
              margin: '0 0 18px',
              fontSize: 14,
              color: 'var(--text-secondary)',
            }}
          >
            Share this code with your family members so they can join on their
            phones.
          </p>

          <div
            className="font-headline"
            style={{
              fontSize: 34,
              fontWeight: 800,
              letterSpacing: 6,
              color: 'var(--primary-bright)',
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: 16,
              padding: '16px 12px',
              marginBottom: 14,
            }}
          >
            {createdCode}
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(createdCode);
              setCopied(true);
            }}
            style={{ marginBottom: 10 }}
          >
            {copied ? 'Code copied' : 'Copy invite code'}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onAuthenticated(createdProfile)}
          >
            Continue to FamTrack
          </button>
        </div>
      )}

      <p
        style={{
          margin: '16px 0 0',
          textAlign: 'center',
          fontSize: 12,
          color: 'var(--text-muted)',
          lineHeight: '18px',
        }}
      >
        Location is shared only inside your family circle and can be paused
        anytime.
      </p>
    </div>
  );
}
