import { useState } from 'react';
import {
  confirmArrival,
  formatTravelModeLabel,
  loadFamilyContacts,
  saveFamilyContactPhone,
  sendCheckin,
  sendSosAlert,
  startTrip,
} from '../services/famtrackApi';
import { requestNotificationPermission } from '../services/notifications';
import {
  FamilyContact,
  Journey,
  Language,
  TravelMode,
  UserProfile,
} from '../types';

interface HomeViewProps {
  profile: UserProfile;
  activeJourney: Journey | null;
  gpsPointCount: number;
  gpsError: string | null;
  onProfileChange: (p: UserProfile) => void;
  onRefresh: () => Promise<void>;
}

const DEFAULT_DESTINATIONS = [
  'Office',
  'Home',
  'Groceries',
  'Market',
  'Hospital',
  'Travel',
];
const RECENT_PLACES_KEY = 'famtrack_recent_places_v1';

function loadRecentPlaces(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_PLACES_KEY);
    if (!raw) return DEFAULT_DESTINATIONS;
    const saved = JSON.parse(raw) as string[];
    return Array.from(new Set([...saved, ...DEFAULT_DESTINATIONS])).slice(0, 8);
  } catch {
    return DEFAULT_DESTINATIONS;
  }
}

function saveCustomPlace(place: string): string[] {
  const trimmed = place.trim();
  if (!trimmed) return loadRecentPlaces();
  const current = loadRecentPlaces().filter(
    (p) => p.toLowerCase() !== trimmed.toLowerCase()
  );
  const next = [trimmed, ...current].slice(0, 8);
  try {
    const customOnly = next.filter((p) => !DEFAULT_DESTINATIONS.includes(p));
    localStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(customOnly));
  } catch {
    // ignore
  }
  return next;
}

const TRAVEL_MODES: { key: TravelMode; label: string; icon: string }[] = [
  { key: 'walk', label: 'Walk', icon: 'directions_walk' },
  { key: 'drive', label: 'Car / Bike', icon: 'directions_car' },
  { key: 'train', label: 'Train', icon: 'train' },
  { key: 'bus', label: 'Bus', icon: 'directions_bus' },
];

export function HomeView({
  profile,
  activeJourney,
  gpsPointCount,
  gpsError,
  onProfileChange,
  onRefresh,
}: HomeViewProps) {
  const [lang, setLang] = useState<Language>('en');
  const [places, setPlaces] = useState<string[]>(() => loadRecentPlaces());
  const [destination, setDestination] = useState('Office');
  const [travelMode, setTravelMode] = useState<TravelMode>('train');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showCallSheet, setShowCallSheet] = useState(false);
  const [contacts, setContacts] = useState<FamilyContact[]>(() =>
    loadFamilyContacts()
  );
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [phoneInput, setPhoneInput] = useState('');
  const [notifGranted, setNotifGranted] = useState(
    typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
  );

  function showToast(msg: string) {
    const time = new Date().toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
    setToast(`${msg} · ${time}`);
  }

  async function handleEnableNotifs() {
    const ok = await requestNotificationPermission();
    setNotifGranted(ok);
  }

  async function handleStart() {
    const dest = destination.trim() || 'Outside';
    setBusy(true);
    try {
      setPlaces(saveCustomPlace(dest));
      await startTrip(profile, dest, travelMode, 60, (err) => {
        if (err) setToast(err);
        void onRefresh();
      });
      await onRefresh();
      showToast(`Started (${formatTravelModeLabel(travelMode)}) to ${dest}`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not start trip');
    } finally {
      setBusy(false);
    }
  }

  async function handleReached() {
    if (!activeJourney) return;
    setBusy(true);
    try {
      await confirmArrival(profile, activeJourney, () => {
        void onRefresh();
      });
      await onRefresh();
      showToast(`Notified family: reached ${activeJourney.destinationLabel}`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not confirm arrival');
    } finally {
      setBusy(false);
    }
  }

  async function handleSafe() {
    setBusy(true);
    try {
      const res = await sendCheckin(profile, 'okay');
      await onRefresh();
      showToast(res.error ? res.error : 'Family notified you are safe');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not send check-in');
    } finally {
      setBusy(false);
    }
  }

  function handleDial(contact: FamilyContact) {
    if (!contact.phone) {
      setEditingUserId(contact.userId);
      setPhoneInput('');
      return;
    }
    void sendCheckin(profile, 'call_me').then(() => onRefresh());
    window.location.href = `tel:${contact.phone}`;
  }

  function handleSaveContactPhone(contact: FamilyContact) {
    if (!phoneInput.trim()) return;
    const updated = saveFamilyContactPhone(
      contact.userId,
      contact.displayName,
      phoneInput
    );
    setContacts(updated);
    setEditingUserId(null);
    setPhoneInput('');
  }

  async function handleSos() {
    if (
      !window.confirm(
        'Send an urgent help alert with your GPS location to your family?'
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await sendSosAlert(profile);
      await onRefresh();
      showToast('Urgent help alert sent');
    } finally {
      setBusy(false);
    }
  }

  const otherMembers = contacts.filter((c) => c.userId !== profile.userId);

  return (
    <div className="scroll-area">
      {/* Top App Bar */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            className="material-symbols-outlined icon-filled"
            style={{ color: 'var(--primary-bright)', fontSize: 26 }}
          >
            shield_with_heart
          </span>
          <span className="font-headline" style={{ fontSize: 20, fontWeight: 700 }}>
            FamTrack
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={() => setLang((l) => (l === 'en' ? 'hi' : 'en'))}
            style={{
              height: 40,
              padding: '0 14px',
              borderRadius: 9999,
              border: '1px solid var(--border)',
              background: 'var(--surface-high)',
              color: 'var(--text-secondary)',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {lang === 'en' ? 'EN / हिं' : 'हिं / EN'}
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            aria-label="Reload app"
            style={{
              width: 42,
              height: 42,
              borderRadius: 9999,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              color: 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 21 }}>
              refresh
            </span>
          </button>
        </div>
      </header>

      {/* Greeting & Sharing Pill */}
      <section style={{ marginBottom: 20 }}>
        <h1
          style={{
            margin: '0 0 10px',
            fontSize: 28,
            fontWeight: 600,
            lineHeight: '36px',
            letterSpacing: '-0.015em',
          }}
        >
          {lang === 'hi'
            ? `नमस्ते, ${profile.displayName}`
            : `Hello, ${profile.displayName}`}
        </h1>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            onClick={() =>
              onProfileChange({ ...profile, sharingPaused: !profile.sharingPaused })
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '7px 14px',
              borderRadius: 9999,
              border: 'none',
              background: profile.sharingPaused
                ? 'var(--surface-high)'
                : 'var(--sage-bg)',
              color: profile.sharingPaused ? 'var(--text-secondary)' : 'var(--sage)',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <span
              className={profile.sharingPaused ? '' : 'pulse-sage'}
              style={{
                width: 9,
                height: 9,
                borderRadius: 9999,
                background: profile.sharingPaused
                  ? 'var(--warning)'
                  : 'var(--sage)',
              }}
            />
            <span>
              {profile.sharingPaused ? 'Sharing paused' : 'Sharing with family'}
            </span>
          </button>

          {!notifGranted && (
            <button
              type="button"
              onClick={handleEnableNotifs}
              style={{
                padding: '7px 14px',
                borderRadius: 9999,
                border: '1px solid var(--border)',
                background: 'var(--surface)',
                color: 'var(--primary-bright)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Enable alerts
            </button>
          )}
        </div>
      </section>

      {/* Hero Focus Card */}
      {activeJourney ? (
        <section
          className="card"
          style={{
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 18,
            padding: 26,
            borderColor: 'var(--primary)',
          }}
        >
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 9999,
              background: 'rgba(212, 163, 115, 0.16)',
              color: 'var(--primary-bright)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <span
              className="material-symbols-outlined icon-filled"
              style={{ fontSize: 34 }}
            >
              {activeJourney.travelMode === 'train'
                ? 'train'
                : activeJourney.travelMode === 'drive'
                ? 'directions_car'
                : activeJourney.travelMode === 'bus'
                ? 'directions_bus'
                : 'directions_walk'}
            </span>
          </div>

          <div>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: gpsError ? 'var(--danger-icon)' : 'var(--sage)',
                marginBottom: 4,
              }}
            >
              {gpsError
                ? gpsError
                : `Live GPS: ${gpsPointCount} point${
                    gpsPointCount === 1 ? '' : 's'
                  } recorded · ${formatTravelModeLabel(activeJourney.travelMode)}`}
            </div>
            <h2 style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>
              Heading to {activeJourney.destinationLabel}
            </h2>
            <p
              style={{
                margin: '6px 0 0',
                color: 'var(--text-secondary)',
                fontSize: 15,
              }}
            >
              Started at{' '}
              {new Date(activeJourney.startedAt).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              })}
            </p>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={handleReached}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 22 }}>
              check_circle
            </span>
            <span>I&apos;ve reached {activeJourney.destinationLabel}</span>
          </button>
        </section>
      ) : (
        <section className="card" style={{ padding: 22 }}>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>
            {lang === 'hi' ? 'कहाँ जा रहे हैं?' : 'Heading out?'}
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              marginBottom: 12,
            }}
          >
            {places.map((place) => {
              const active = destination === place;
              return (
                <button
                  key={place}
                  type="button"
                  onClick={() => setDestination(place)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 9999,
                    border: `1px solid ${
                      active ? 'var(--primary)' : 'var(--border)'
                    }`,
                    background: active
                      ? 'rgba(212, 163, 115, 0.16)'
                      : 'var(--surface-mid)',
                    color: active
                      ? 'var(--primary-bright)'
                      : 'var(--text-secondary)',
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {place}
                </button>
              );
            })}
          </div>

          <input
            className="input"
            placeholder="Or type any place..."
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            style={{ marginBottom: 14 }}
          />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 8,
              marginBottom: 18,
            }}
          >
            {TRAVEL_MODES.map((m) => {
              const active = travelMode === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setTravelMode(m.key)}
                  style={{
                    padding: '10px 4px',
                    borderRadius: 14,
                    border: `1px solid ${
                      active ? 'var(--sage)' : 'var(--border)'
                    }`,
                    background: active ? 'var(--sage-bg)' : 'var(--surface-mid)',
                    color: active ? 'var(--sage)' : 'var(--text-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <span
                    className="material-symbols-outlined"
                    style={{ fontSize: 20 }}
                  >
                    {m.icon}
                  </span>
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={handleStart}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 22 }}>
              directions_walk
            </span>
            <span>I&apos;ve started</span>
          </button>
        </section>
      )}

      {/* Quick Reassurance Row */}
      <section
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          marginBottom: 18,
        }}
      >
        <div
          style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={handleSafe}
            style={{
              minHeight: 84,
              borderRadius: 20,
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontSize: 16,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 26, color: 'var(--sage)' }}
            >
              verified_user
            </span>
            <span>I&apos;m safe</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCallSheet((s) => !s)}
            style={{
              minHeight: 84,
              borderRadius: 20,
              background: showCallSheet ? 'var(--surface-high)' : 'var(--surface)',
              border: `1px solid ${
                showCallSheet ? 'var(--primary)' : 'var(--border)'
              }`,
              color: 'var(--text-primary)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontSize: 16,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 26, color: 'var(--primary-bright)' }}
            >
              call
            </span>
            <span>Call family</span>
          </button>
        </div>

        {/* Direct Call Picker */}
        {showCallSheet && (
          <div className="card" style={{ padding: 16, marginBottom: 4 }}>
            <div
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: 'var(--text-secondary)',
                marginBottom: 10,
              }}
            >
              Tap to call directly
            </div>
            {otherMembers.map((c) => (
              <div
                key={c.userId}
                style={{
                  padding: '10px 0',
                  borderBottom: '1px solid rgba(234, 230, 223, 0.08)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>
                      {c.displayName}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                      {c.phone ? c.phone : 'No number saved yet'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUserId(
                          editingUserId === c.userId ? null : c.userId
                        );
                        setPhoneInput(c.phone);
                      }}
                      style={{
                        background: 'var(--surface-high)',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--border)',
                        borderRadius: 9999,
                        padding: '7px 12px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {c.phone ? 'Edit' : 'Add #'}
                    </button>
                    {c.phone && (
                      <button
                        type="button"
                        onClick={() => handleDial(c)}
                        style={{
                          background: 'var(--primary)',
                          color: 'var(--on-primary)',
                          border: 'none',
                          borderRadius: 9999,
                          padding: '7px 14px',
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Call
                      </button>
                    )}
                  </div>
                </div>

                {editingUserId === c.userId && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <input
                      className="input"
                      type="tel"
                      placeholder="+91 98..."
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      style={{ height: 42, fontSize: 14 }}
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveContactPhone(c)}
                      style={{
                        background: 'var(--sage-bg)',
                        color: 'var(--sage)',
                        border: '1px solid var(--sage)',
                        borderRadius: 12,
                        padding: '0 14px',
                        fontWeight: 700,
                        fontSize: 13,
                        cursor: 'pointer',
                      }}
                    >
                      Save
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {toast && (
          <div
            style={{
              alignSelf: 'center',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '9px 16px',
              borderRadius: 9999,
              background: 'var(--surface-mid)',
              color: 'var(--text-secondary)',
              fontSize: 14,
            }}
          >
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 18, color: 'var(--sage)' }}
            >
              check_circle
            </span>
            <span>{toast}</span>
          </div>
        )}
      </section>

      {/* Emergency Trigger */}
      <button
        type="button"
        className="btn btn-danger"
        disabled={busy}
        onClick={handleSos}
      >
        <span
          className="material-symbols-outlined"
          style={{ fontSize: 22, color: 'var(--danger-icon)' }}
        >
          sos
        </span>
        <span>Need urgent help</span>
      </button>
    </div>
  );
}
