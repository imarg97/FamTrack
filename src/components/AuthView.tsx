import { useState } from 'react';
import {
  FAMILY_PRESETS,
  loadFamilyContacts,
  saveFamilyContactPhone,
} from '../services/famtrackApi';
import { isSupabaseConfigured, supabase } from '../services/supabase';
import { MemberRole, UserProfile } from '../types';

interface AuthViewProps {
  onAuthenticated: (profile: UserProfile) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [step, setStep] = useState<'auth' | 'family'>('auth');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [familyMode, setFamilyMode] = useState<'create' | 'join'>('create');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [role, setRole] = useState<MemberRole>('both');
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!isSupabaseConfigured) {
      setErrorMsg(
        'Supabase keys are not configured in .env yet. Use "Try offline demo" below.'
      );
      return;
    }
    if (!email.trim() || password.length < 6) {
      setErrorMsg('Enter a valid email and password (6+ characters).');
      return;
    }

    setLoading(true);
    try {
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (!data.user) {
          setErrorMsg('Check your email to confirm your account, then sign in.');
          return;
        }
        setPendingUserId(data.user.id);
        setStep('family');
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

      const { data: member } = await supabase
        .from('family_members')
        .select('family_id, device_id, display_name, member_role, sharing_paused')
        .eq('user_id', data.user.id)
        .maybeSingle();

      if (!member) {
        setPendingUserId(data.user.id);
        setStep('family');
        return;
      }

      onAuthenticated({
        userId: data.user.id,
        familyId: String(member.family_id),
        deviceId: String(member.device_id),
        displayName: String(member.display_name),
        memberRole:
          member.member_role === 'parent' || member.member_role === 'caregiver'
            ? member.member_role
            : 'both',
        sharingPaused: Boolean(member.sharing_paused),
        isDemo: false,
      });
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

    const deviceId = `web-${pendingUserId.slice(0, 8)}`;
    setLoading(true);
    try {
      if (familyMode === 'create') {
        if (!familyName.trim()) {
          setErrorMsg('Please enter a family name.');
          return;
        }
        const { data, error } = await supabase.rpc('create_family_with_member', {
          family_name: familyName.trim(),
          display_name: displayName.trim(),
          device_id: deviceId,
          member_role: role,
          preferred_language: 'en',
        });
        if (error || !data || !data[0]) {
          setErrorMsg(error?.message ?? 'Could not create family.');
          return;
        }
        const created = data[0] as { family_id: string; invite_code: string };
        alert(`Family created! Share invite code: ${created.invite_code}`);
        onAuthenticated({
          userId: pendingUserId,
          familyId: created.family_id,
          deviceId,
          displayName: displayName.trim(),
          memberRole: role,
          sharingPaused: false,
          isDemo: false,
        });
      } else {
        if (!inviteCode.trim()) {
          setErrorMsg('Enter the 6-character invite code.');
          return;
        }
        const { data: familyId, error } = await supabase.rpc('join_family_by_code', {
          code: inviteCode.trim().toUpperCase(),
          display_name: displayName.trim(),
          device_id: deviceId,
          member_role: role,
          preferred_language: 'en',
        });
        if (error || !familyId) {
          setErrorMsg(error?.message ?? 'Invalid invite code.');
          return;
        }
        onAuthenticated({
          userId: pendingUserId,
          familyId: String(familyId),
          deviceId,
          displayName: displayName.trim(),
          memberRole: role,
          sharingPaused: false,
          isDemo: false,
        });
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="scroll-area" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ margin: 0, fontSize: 32, letterSpacing: -0.5 }}>FamTrack</h1>
        <p style={{ margin: '6px 0 0', color: 'var(--text-secondary)', fontSize: 15 }}>
          Quiet reassurance for families, right from your home screen.
        </p>
      </div>

      {errorMsg && (
        <div
          style={{
            background: 'var(--danger-bg)',
            border: '1px solid var(--danger)',
            borderRadius: 12,
            padding: 12,
            marginBottom: 14,
            fontSize: 13,
          }}
        >
          {errorMsg}
        </div>
      )}

      {step === 'auth' ? (
        <form className="card" onSubmit={handleAuthSubmit}>
          <div style={{ display: 'flex', gap: 6, background: 'var(--surface-mid)', padding: 4, borderRadius: 14, marginBottom: 16 }}>
            {(['signin', 'signup'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setAuthMode(m)}
                style={{
                  flex: 1,
                  padding: '10px 0',
                  borderRadius: 9,
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: 600,
                  background: authMode === m ? 'var(--surface)' : 'transparent',
                  color: authMode === m ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {m === 'signin' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6 }}>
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

          <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6 }}>
            Password
          </label>
          <input
            className="input"
            type="password"
            placeholder="At least 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ marginBottom: 18 }}
          />

          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? 'Please wait...' : authMode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      ) : (
        <form className="card" onSubmit={handleFamilySubmit}>
          <h2 style={{ margin: '0 0 14px', fontSize: 18 }}>Set up your family circle</h2>
          <div style={{ display: 'flex', gap: 6, background: 'var(--surface-alt)', padding: 4, borderRadius: 12, marginBottom: 14 }}>
            {(['create', 'join'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setFamilyMode(m)}
                style={{
                  flex: 1,
                  padding: '9px 0',
                  borderRadius: 9,
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: 600,
                  background: familyMode === m ? 'var(--surface)' : 'transparent',
                  color: familyMode === m ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {m === 'create' ? 'Create family' : 'Join with code'}
              </button>
            ))}
          </div>

          <input
            className="input"
            placeholder="Your name (e.g. Father, Mom)"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            style={{ marginBottom: 12 }}
          />

          {familyMode === 'create' ? (
            <input
              className="input"
              placeholder="Family name (e.g. Sharma Family)"
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
              style={{ marginBottom: 12 }}
            />
          ) : (
            <input
              className="input"
              placeholder="6-character invite code"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              style={{ marginBottom: 12 }}
            />
          )}

          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            {(['parent', 'caregiver', 'both'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                style={{
                  flex: 1,
                  padding: '10px 0',
                  borderRadius: 10,
                  cursor: 'pointer',
                  fontWeight: 600,
                  background: role === r ? 'var(--sage-bg)' : 'var(--surface-high)',
                  color: role === r ? 'var(--sage)' : 'var(--text-secondary)',
                  border: `1px solid ${role === r ? 'var(--sage)' : 'var(--border)'}`,
                }}
              >
                {r[0].toUpperCase() + r.slice(1)}
              </button>
            ))}
          </div>

          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? 'Saving...' : familyMode === 'create' ? 'Create family' : 'Join family'}
          </button>
        </form>
      )}

      <div className="card" style={{ marginTop: 6 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 10 }}>
          Sign in on this phone (one-time)
        </div>
        <input
          className="input"
          type="tel"
          placeholder="Your mobile number (for family Call button)"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          style={{ marginBottom: 12 }}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {FAMILY_PRESETS.map((member) => {
            const existing = loadFamilyContacts().find(
              (c) => c.userId === member.userId
            );
            return (
              <button
                key={member.userId}
                type="button"
                onClick={() => {
                  const chosenPhone = phone.trim() || existing?.phone || '';
                  if (chosenPhone) {
                    saveFamilyContactPhone(
                      member.userId,
                      member.displayName,
                      chosenPhone
                    );
                  }
                  onAuthenticated({ ...member, phone: chosenPhone });
                }}
                style={{
                  background: 'var(--surface-high)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: '12px 10px',
                  color: 'var(--text-primary)',
                  fontWeight: 600,
                  fontSize: 14,
                  cursor: 'pointer',
                }}
              >
                {member.displayName}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
