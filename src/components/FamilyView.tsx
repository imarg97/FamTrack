import { useState } from 'react';
import {
  acknowledgeAlert,
  FAMILY_PRESETS,
  formatTravelModeLabel,
} from '../services/famtrackApi';
import {
  CheckinItem,
  EmergencyAlert,
  FamilyInfo,
  Journey,
  MemberLocation,
  RoutePoint,
  UserProfile,
} from '../types';
import { MiniRouteMap } from './MiniRouteMap';

interface FamilyViewProps {
  profile: UserProfile;
  familyInfo: FamilyInfo | null;
  locations: MemberLocation[];
  routePoints: RoutePoint[];
  journeys: Journey[];
  checkins: CheckinItem[];
  alerts: EmergencyAlert[];
  onRefresh: () => Promise<void>;
  onSwitchDemoMember: (member: UserProfile) => void;
  onSignOut: () => void;
}

export function FamilyView({
  profile,
  familyInfo,
  locations,
  routePoints,
  journeys,
  checkins,
  alerts,
  onRefresh,
  onSwitchDemoMember,
  onSignOut,
}: FamilyViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  async function handleAcknowledge(id: string) {
    await acknowledgeAlert(profile, id);
    await onRefresh();
  }

  function handleCopyCode() {
    if (!familyInfo?.inviteCode) return;
    void navigator.clipboard?.writeText(familyInfo.inviteCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  function getPointsForCheckin(c: CheckinItem): {
    pts: RoutePoint[];
    journey?: Journey;
  } {
    const linkedJourney = c.journeyId
      ? journeys.find((j) => j.id === c.journeyId)
      : journeys.find((j) => j.userId === c.userId);

    if (c.journeyId) {
      const byJourney = routePoints.filter((p) => p.journeyId === c.journeyId);
      if (byJourney.length > 0) return { pts: byJourney, journey: linkedJourney };
    }

    if (linkedJourney) {
      const startMs = Date.parse(linkedJourney.startedAt) - 60_000;
      const endMs = linkedJourney.confirmedAt
        ? Date.parse(linkedJourney.confirmedAt) + 60_000
        : Date.now();
      const byWindow = routePoints.filter(
        (p) =>
          p.userId === c.userId &&
          Date.parse(p.recordedAt) >= startMs &&
          Date.parse(p.recordedAt) <= endMs
      );
      if (byWindow.length > 0) return { pts: byWindow, journey: linkedJourney };
    }

    return {
      pts: routePoints.filter((p) => p.userId === c.userId),
      journey: linkedJourney,
    };
  }

  const displayMembers = profile.isDemo
    ? FAMILY_PRESETS.map((preset) => {
        const loc = locations.find((l) => l.userId === preset.userId) ?? null;
        const activeTrip =
          journeys.find(
            (j) => j.userId === preset.userId && j.status === 'active'
          ) ?? null;
        const lastReached =
          journeys.find(
            (j) => j.userId === preset.userId && j.status === 'reached'
          ) ?? null;
        return {
          userId: preset.userId,
          displayName: preset.displayName,
          loc,
          activeTrip,
          lastReached,
        };
      })
    : locations.map((loc) => ({
        userId: loc.userId,
        displayName: loc.displayName,
        loc,
        activeTrip:
          journeys.find((j) => j.userId === loc.userId && j.status === 'active') ??
          null,
        lastReached:
          journeys.find((j) => j.userId === loc.userId && j.status === 'reached') ??
          null,
      }));

  return (
    <div className="scroll-area">
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 18,
        }}
      >
        <div>
          <h1
            style={{
              margin: 0,
              fontSize: 28,
              fontWeight: 600,
              letterSpacing: '-0.015em',
            }}
          >
            {familyInfo?.name ?? 'Family'}
          </h1>
          <p
            style={{
              margin: '4px 0 0',
              fontSize: 15,
              color: 'var(--text-secondary)',
            }}
          >
            Live trips and arrivals
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh family"
          style={{
            width: 44,
            height: 44,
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
          <span className="material-symbols-outlined" style={{ fontSize: 22 }}>
            refresh
          </span>
        </button>
      </header>

      {/* Family Invite Code Card */}
      {familyInfo && !profile.isDemo && (
        <div
          className="card"
          style={{
            padding: '14px 18px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
              Invite code (share with family)
            </div>
            <div
              className="font-headline"
              style={{
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: 3,
                color: 'var(--primary-bright)',
                marginTop: 2,
              }}
            >
              {familyInfo.inviteCode}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            style={{
              background: 'var(--surface-high)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border)',
              borderRadius: 9999,
              padding: '8px 14px',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {copiedCode ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}

      {profile.isDemo && (
        <div className="card" style={{ padding: 16 }}>
          <div
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: 'var(--text-secondary)',
              marginBottom: 10,
            }}
          >
            Switch phone view (Demo)
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 6,
            }}
          >
            {FAMILY_PRESETS.map((m) => {
              const active = m.userId === profile.userId;
              return (
                <button
                  key={m.userId}
                  type="button"
                  onClick={() => onSwitchDemoMember(m)}
                  style={{
                    padding: '8px 4px',
                    borderRadius: 10,
                    border: `1px solid ${
                      active ? 'var(--primary)' : 'var(--border)'
                    }`,
                    background: active
                      ? 'rgba(212, 163, 115, 0.16)'
                      : 'var(--surface-mid)',
                    color: active
                      ? 'var(--primary-bright)'
                      : 'var(--text-secondary)',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {m.displayName}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {alerts.map((a) => (
        <div
          key={a.id}
          className="card"
          style={{
            background: 'var(--danger-bg)',
            borderColor: 'var(--danger-border)',
          }}
        >
          <div
            style={{
              fontWeight: 700,
              fontSize: 17,
              color: 'var(--danger-text)',
            }}
          >
            {a.triggeredByName} asked for urgent help
          </div>
          <div
            style={{
              fontSize: 14,
              color: 'var(--text-secondary)',
              margin: '6px 0 14px',
            }}
          >
            Sent at{' '}
            {new Date(a.createdAt).toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit',
            })}
            {a.latitude !== null ? ' with GPS location' : ''}
          </div>
          <button
            type="button"
            onClick={() => handleAcknowledge(a.id)}
            className="btn btn-primary"
            style={{ minHeight: 48 }}
          >
            Mark as handled
          </button>
        </div>
      ))}

      <div
        style={{
          fontSize: 14,
          fontWeight: 700,
          color: 'var(--text-secondary)',
          marginBottom: 12,
        }}
      >
        Family members
      </div>

      {displayMembers.length === 0 ? (
        <div className="card" style={{ padding: 18, marginBottom: 12 }}>
          <div className="font-headline" style={{ fontWeight: 600, fontSize: 18 }}>
            {profile.displayName}
          </div>
          <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 6 }}>
            Start a trip from Home to share your live location with family.
          </div>
        </div>
      ) : (
        displayMembers.map((m) => {
          const badgeText = m.activeTrip
            ? formatTravelModeLabel(m.activeTrip.travelMode)
            : m.lastReached
            ? `At ${m.lastReached.destinationLabel}`
            : 'At home';

          const detailText = m.activeTrip
            ? `Heading to ${m.activeTrip.destinationLabel} · started ${new Date(
                m.activeTrip.startedAt
              ).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
            : m.loc
            ? `GPS updated at ${new Date(m.loc.recordedAt).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              })}`
            : 'No trip started yet';

          return (
            <div
              key={m.userId}
              className="card"
              style={{ padding: 18, marginBottom: 12 }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div
                  className="font-headline"
                  style={{ fontWeight: 600, fontSize: 18 }}
                >
                  {m.displayName}
                </div>
                <span
                  style={{
                    background: m.activeTrip
                      ? 'rgba(212, 163, 115, 0.16)'
                      : 'var(--sage-bg)',
                    color: m.activeTrip ? 'var(--primary-bright)' : 'var(--sage)',
                    fontSize: 13,
                    fontWeight: 700,
                    padding: '5px 12px',
                    borderRadius: 9999,
                  }}
                >
                  {badgeText}
                </span>
              </div>
              <div
                style={{
                  fontSize: 14,
                  color: 'var(--text-secondary)',
                  marginTop: 8,
                }}
              >
                {detailText}
              </div>
            </div>
          );
        })
      )}

      <div
        style={{
          fontSize: 14,
          fontWeight: 700,
          color: 'var(--text-secondary)',
          margin: '20px 0 12px',
        }}
      >
        Recent activity (tap to see route)
      </div>

      {checkins.length === 0 ? (
        <div
          className="card"
          style={{ color: 'var(--text-secondary)', fontSize: 15 }}
        >
          Trip starts, arrivals, and check-ins will appear here.
        </div>
      ) : (
        <div className="card" style={{ padding: '6px 18px' }}>
          {checkins.slice(0, 12).map((c, idx) => {
            const isExpanded = expandedId === c.id;
            const actionSummary =
              c.actionType === 'started'
                ? `started to ${c.note ?? 'destination'}`
                : c.actionType === 'reached'
                ? `reached ${c.note ?? 'destination'}`
                : c.actionType === 'okay'
                ? 'sent "I\'m safe"'
                : c.actionType === 'call_me'
                ? 'placed a family call'
                : 'asked for urgent help';

            const { pts, journey } = isExpanded
              ? getPointsForCheckin(c)
              : { pts: [], journey: undefined };

            return (
              <div
                key={c.id}
                style={{
                  borderBottom:
                    idx === Math.min(checkins.length, 12) - 1
                      ? 'none'
                      : '1px solid rgba(234, 230, 223, 0.08)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : c.id)}
                  style={{
                    width: '100%',
                    background: 'transparent',
                    border: 'none',
                    padding: '14px 0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div style={{ fontSize: 15, color: 'var(--text-secondary)' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {c.displayName}
                    </strong>{' '}
                    {actionSummary}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: 'var(--text-muted)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {new Date(c.createdAt).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </div>
                </button>

                {isExpanded && (
                  <div
                    style={{
                      background: 'var(--surface-mid)',
                      borderRadius: 12,
                      padding: '10px 12px',
                      marginBottom: 12,
                      fontSize: 13,
                      color: 'var(--text-secondary)',
                      lineHeight: '20px',
                    }}
                  >
                    <div>Time: {new Date(c.createdAt).toLocaleString()}</div>
                    {c.note && <div>Place: {c.note}</div>}
                    <div>
                      Route points recorded: {pts.length}
                    </div>
                    <MiniRouteMap
                      points={pts}
                      travelMode={c.travelMode ?? journey?.travelMode}
                      fallbackLat={c.latitude}
                      fallbackLon={c.longitude}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        className="btn btn-secondary"
        onClick={onSignOut}
        style={{ marginTop: 12 }}
      >
        Sign out
      </button>
    </div>
  );
}
