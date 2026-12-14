import { useCallback, useEffect, useState } from 'react';
import { AuthView } from './components/AuthView';
import { FamilyView } from './components/FamilyView';
import { HomeView } from './components/HomeView';
import { MapView } from './components/MapView';
import {
  fetchDashboardData,
  loadSavedProfile,
  persistGpsFix,
  saveSavedProfile,
} from './services/famtrackApi';
import { startLiveGpsWatch } from './services/gps';
import { showLocalNotification } from './services/notifications';
import { isSupabaseConfigured, supabase } from './services/supabase';
import {
  CheckinItem,
  EmergencyAlert,
  FamilyInfo,
  Journey,
  MemberLocation,
  RoutePoint,
  UserProfile,
} from './types';

type Tab = 'home' | 'family' | 'map';
const TAB_STORAGE_KEY = 'famtrack_active_tab_v1';

function loadSavedTab(): Tab {
  try {
    const raw = localStorage.getItem(TAB_STORAGE_KEY);
    if (raw === 'home' || raw === 'family' || raw === 'map') return raw;
  } catch {
    // ignore
  }
  return 'home';
}

export function App() {
  const [profile, setProfile] = useState<UserProfile | null>(() => loadSavedProfile());
  const [tab, setTab] = useState<Tab>(() => loadSavedTab());
  const [familyInfo, setFamilyInfo] = useState<FamilyInfo | null>(null);
  const [locations, setLocations] = useState<MemberLocation[]>([]);
  const [routePoints, setRoutePoints] = useState<RoutePoint[]>([]);
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [checkins, setCheckins] = useState<CheckinItem[]>([]);
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const handleSetProfile = useCallback((next: UserProfile | null) => {
    saveSavedProfile(next);
    setProfile(next);
  }, []);

  const handleSetTab = useCallback((next: Tab) => {
    try {
      localStorage.setItem(TAB_STORAGE_KEY, next);
    } catch {
      // ignore
    }
    setTab(next);
  }, []);

  const refreshData = useCallback(async () => {
    if (!profile) return;
    try {
      const data = await fetchDashboardData(profile);
      setFamilyInfo(data.familyInfo);
      setLocations(data.locations);
      setRoutePoints(data.routePoints);
      setJourneys(data.journeys);
      setCheckins(data.checkins);
      setAlerts(data.alerts);
    } catch {
      // Keep last known UI state on transient network error
    }
  }, [profile]);

  useEffect(() => {
    if (!profile || profile.isDemo || !isSupabaseConfigured) return;

    void supabase.auth.getSession().then(({ data }) => {
      if (!data.session) {
        handleSetProfile(null);
      }
    });
  }, [profile, handleSetProfile]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  // Live Realtime sync across family phones when Supabase is configured
  useEffect(() => {
    if (!profile || profile.isDemo || !isSupabaseConfigured) return;

    const channel = supabase
      .channel(`famtrack-web:${profile.familyId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'device_latest_locations',
          filter: `family_id=eq.${profile.familyId}`,
        },
        () => void refreshData()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'journeys',
          filter: `family_id=eq.${profile.familyId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (row && String(row.user_id) !== profile.userId) {
            const name = String(row.display_name ?? 'Family member');
            const dest = String(row.destination_label ?? '');
            if (row.status === 'active') {
              showLocalNotification('FamTrack', `${name} started heading to ${dest}`);
            } else if (row.status === 'reached') {
              showLocalNotification('FamTrack Arrival', `${name} reached ${dest}`);
            }
          }
          void refreshData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'emergency_alerts',
          filter: `family_id=eq.${profile.familyId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (row && String(row.triggered_by) !== profile.userId) {
            showLocalNotification(
              'FamTrack Urgent Help',
              `${String(row.triggered_by_name ?? 'Family member')} asked for urgent help`
            );
          }
          void refreshData();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [profile, refreshData]);

  const activeJourney =
    profile &&
    (journeys.find(
      (j) =>
        j.userId === profile.userId &&
        (j.status === 'active' || j.status === 'overdue' || j.status === 'escalated')
    ) ??
      null);

  // Live path tracking while a trip is active
  useEffect(() => {
    if (!profile || !activeJourney || profile.sharingPaused) return;

    setGpsError(null);
    const stopWatch = startLiveGpsWatch(
      (fix) => {
        setGpsError(null);
        void persistGpsFix(
          profile,
          fix,
          activeJourney.travelMode,
          activeJourney.id
        ).then(() => refreshData());
      },
      (msg) => setGpsError(msg)
    );

    return () => {
      stopWatch();
    };
  }, [profile, activeJourney, refreshData]);

  const myGpsPointCount = profile
    ? routePoints.filter((p) => p.deviceId === profile.deviceId).length
    : 0;

  if (!profile) {
    return (
      <div className="app-shell">
        <AuthView onAuthenticated={handleSetProfile} />
      </div>
    );
  }

  return (
    <div className="app-shell">
      {tab === 'home' && (
        <HomeView
          profile={profile}
          activeJourney={activeJourney}
          gpsPointCount={myGpsPointCount}
          gpsError={gpsError}
          onProfileChange={handleSetProfile}
          onRefresh={refreshData}
        />
      )}
      {tab === 'family' && (
        <FamilyView
          profile={profile}
          familyInfo={familyInfo}
          locations={locations}
          routePoints={routePoints}
          journeys={journeys}
          checkins={checkins}
          alerts={alerts}
          onRefresh={refreshData}
          onSwitchDemoMember={handleSetProfile}
          onSignOut={() => {
            if (isSupabaseConfigured && !profile.isDemo) {
              void supabase.auth.signOut();
            }
            handleSetProfile(null);
          }}
        />
      )}
      {tab === 'map' && (
        <MapView
          profile={profile}
          locations={locations}
          routePoints={routePoints}
          journeys={journeys}
          onRefresh={refreshData}
        />
      )}

      <nav className="tab-bar" aria-label="Primary navigation">
        {(
          [
            { key: 'home', label: 'Home', icon: 'home' },
            { key: 'family', label: 'Family', icon: 'group' },
            { key: 'map', label: 'Map', icon: 'map' },
          ] as const
        ).map((item) => {
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={`tab-item ${isActive ? 'active' : ''}`}
              onClick={() => handleSetTab(item.key)}
            >
              <span
                className={`material-symbols-outlined ${isActive ? 'icon-filled' : ''}`}
                style={{ fontSize: 22 }}
              >
                {item.icon}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;
