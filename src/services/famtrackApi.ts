import {
  CheckinItem,
  EmergencyAlert,
  FamilyContact,
  FamilyInfo,
  GpsFix,
  Journey,
  MemberLocation,
  RoutePoint,
  TravelMode,
  UserProfile,
} from '../types';
import { getCurrentPhoneGps } from './gps';
import { showLocalNotification } from './notifications';
import { isSupabaseConfigured, supabase } from './supabase';

const DEMO_STORAGE_KEY = 'famtrack_web_demo_v2';
const PROFILE_STORAGE_KEY = 'famtrack_active_profile_v1';
const CONTACTS_STORAGE_KEY = 'famtrack_contacts_v1';

export const FAMILY_PRESETS: UserProfile[] = [
  {
    userId: 'demo-anurag',
    familyId: 'demo-family-1',
    deviceId: 'web-anurag',
    displayName: 'Anurag',
    memberRole: 'both',
    sharingPaused: false,
    isDemo: true,
  },
  {
    userId: 'demo-abhiram',
    familyId: 'demo-family-1',
    deviceId: 'web-abhiram',
    displayName: 'Abhiram',
    memberRole: 'both',
    sharingPaused: false,
    isDemo: true,
  },
  {
    userId: 'demo-gangadharan',
    familyId: 'demo-family-1',
    deviceId: 'web-gangadharan',
    displayName: 'Gangadharan',
    memberRole: 'parent',
    sharingPaused: false,
    isDemo: true,
  },
  {
    userId: 'demo-jalaja',
    familyId: 'demo-family-1',
    deviceId: 'web-jalaja',
    displayName: 'Jalaja',
    memberRole: 'parent',
    sharingPaused: false,
    isDemo: true,
  },
];

export function saveSavedProfile(profile: UserProfile | null): void {
  try {
    if (!profile) {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
    } else {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // ignore
  }
}

export function loadFamilyContacts(): FamilyContact[] {
  try {
    const raw = localStorage.getItem(CONTACTS_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as FamilyContact[];
  } catch {
    // ignore
  }
  return FAMILY_PRESETS.map((p) => ({
    userId: p.userId,
    displayName: p.displayName,
    phone: '',
  }));
}

export function saveFamilyContactPhone(
  userId: string,
  displayName: string,
  phone: string
): FamilyContact[] {
  const current = loadFamilyContacts();
  const idx = current.findIndex((c) => c.userId === userId);
  const cleaned = phone.trim();
  if (idx >= 0) {
    current[idx] = { ...current[idx], displayName, phone: cleaned };
  } else {
    current.push({ userId, displayName, phone: cleaned });
  }
  try {
    localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
  return [...current];
}

export function loadSavedProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    // Clear stale offline demo sessions once Supabase is live
    if (parsed.isDemo && isSupabaseConfigured) {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface DemoState {
  locations: MemberLocation[];
  routePoints: RoutePoint[];
  journeys: Journey[];
  checkins: CheckinItem[];
  alerts: EmergencyAlert[];
}

function readDemoState(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoState>;
      return {
        locations: parsed.locations ?? [],
        routePoints: parsed.routePoints ?? [],
        journeys: parsed.journeys ?? [],
        checkins: parsed.checkins ?? [],
        alerts: parsed.alerts ?? [],
      };
    }
  } catch {
    // ignore
  }
  return {
    locations: [],
    routePoints: [],
    journeys: [],
    checkins: [],
    alerts: [],
  };
}

function writeDemoState(state: DemoState): void {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export async function persistGpsFix(
  profile: UserProfile,
  fix: GpsFix,
  travelMode?: TravelMode,
  journeyId?: string
): Promise<void> {
  if (profile.sharingPaused) return;

  if (profile.isDemo || !isSupabaseConfigured) {
    const state = readDemoState();
    const updated: MemberLocation = {
      deviceId: profile.deviceId,
      userId: profile.userId,
      displayName: profile.displayName,
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracyM: fix.accuracyM,
      travelMode,
      recordedAt: fix.recordedAt,
    };
    state.locations = [
      updated,
      ...state.locations.filter((l) => l.deviceId !== profile.deviceId),
    ];
    state.routePoints = [
      ...state.routePoints,
      {
        deviceId: profile.deviceId,
        userId: profile.userId,
        displayName: profile.displayName,
        journeyId,
        latitude: fix.latitude,
        longitude: fix.longitude,
        recordedAt: fix.recordedAt,
      },
    ].slice(-1000);
    writeDemoState(state);
    return;
  }

  const { error: latestErr } = await supabase
    .from('device_latest_locations')
    .upsert(
      {
        device_id: profile.deviceId,
        family_id: profile.familyId,
        user_id: profile.userId,
        display_name: profile.displayName,
        latitude: fix.latitude,
        longitude: fix.longitude,
        accuracy_m: fix.accuracyM,
        tracking_mode: 'live_safety',
        recorded_at: fix.recordedAt,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'device_id' }
    );

  if (latestErr) {
    throw new Error(`Location save failed: ${latestErr.message}`);
  }

  const { error: histErr } = await supabase.from('location_history').upsert(
    {
      device_id: profile.deviceId,
      family_id: profile.familyId,
      user_id: profile.userId,
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracy_m: fix.accuracyM,
      tracking_mode: 'live_safety',
      recorded_at: fix.recordedAt,
    },
    { onConflict: 'device_id,recorded_at', ignoreDuplicates: true }
  );

  if (histErr) {
    throw new Error(`History save failed: ${histErr.message}`);
  }
}

export async function clearDemoHistory(): Promise<void> {
  writeDemoState({
    locations: [],
    routePoints: [],
    journeys: [],
    checkins: [],
    alerts: [],
  });
}

export async function recordGpsCheckin(
  profile: UserProfile,
  travelMode?: TravelMode,
  journeyId?: string
): Promise<{ fix: GpsFix | null; error: string | null }> {
  if (profile.sharingPaused) {
    return { fix: null, error: 'Location sharing is paused.' };
  }
  const res = await getCurrentPhoneGps();
  if (!res.fix) return res;
  try {
    await persistGpsFix(profile, res.fix, travelMode, journeyId);
    return res;
  } catch (err) {
    return {
      fix: null,
      error: err instanceof Error ? err.message : 'Unable to save GPS.',
    };
  }
}

export async function startTrip(
  profile: UserProfile,
  destinationLabel: string,
  travelMode: TravelMode,
  durationMinutes = 60,
  onGpsDone?: (error: string | null) => void
): Promise<{ journey: Journey }> {
  const now = new Date();
  const expected = new Date(now.getTime() + durationMinutes * 60 * 1000);
  const title = formatTravelModeLabel(travelMode);
  const demoJourneyId = `demo-j-${Date.now()}`;

  // Capture GPS asynchronously so the button responds instantaneously
  void recordGpsCheckin(profile, travelMode, demoJourneyId).then((res) => {
    if (!res.fix) {
      onGpsDone?.(res.error);
      return;
    }
    if (profile.isDemo || !isSupabaseConfigured) {
      const s = readDemoState();
      const idx = s.checkins.findIndex(
        (c) => c.userId === profile.userId && c.actionType === 'started'
      );
      if (idx >= 0 && s.checkins[idx].latitude == null) {
        s.checkins[idx] = {
          ...s.checkins[idx],
          latitude: res.fix.latitude,
          longitude: res.fix.longitude,
        };
        writeDemoState(s);
      }
    }
    onGpsDone?.(null);
  });

  if (profile.isDemo || !isSupabaseConfigured) {
    const state = readDemoState();
    const journey: Journey = {
      id: demoJourneyId,
      userId: profile.userId,
      displayName: profile.displayName,
      title,
      destinationLabel,
      travelMode,
      expectedArrivalAt: expected.toISOString(),
      status: 'active',
      startedAt: now.toISOString(),
      confirmedAt: null,
    };
    state.journeys = [journey, ...state.journeys];
    state.checkins = [
      {
        id: `demo-c-${Date.now()}`,
        userId: profile.userId,
        displayName: profile.displayName,
        actionType: 'started',
        extraMinutes: null,
        note: destinationLabel,
        travelMode,
        latitude: null,
        longitude: null,
        createdAt: now.toISOString(),
      },
      ...state.checkins,
    ];
    writeDemoState(state);
    showLocalNotification(
      'FamTrack',
      `${profile.displayName} started (${title}) to ${destinationLabel}`
    );
    return { journey };
  }

  const { data, error } = await supabase
    .from('journeys')
    .insert({
      family_id: profile.familyId,
      user_id: profile.userId,
      device_id: profile.deviceId,
      display_name: profile.displayName,
      title,
      start_label: 'Current location',
      destination_label: destinationLabel,
      expected_arrival_at: expected.toISOString(),
      grace_period_minutes: 15,
      status: 'active',
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Could not start trip');
  }

  await supabase.from('journey_checkins').insert({
    family_id: profile.familyId,
    journey_id: data.id,
    user_id: profile.userId,
    display_name: profile.displayName,
    action_type: 'started',
    note: destinationLabel,
  });

  return { journey: mapJourney(data, travelMode) };
}

export async function confirmArrival(
  profile: UserProfile,
  journey: Journey,
  onGpsDone?: () => void
): Promise<void> {
  const nowIso = new Date().toISOString();

  // Capture final GPS point in background for instant UI response
  void recordGpsCheckin(profile, journey.travelMode, journey.id).then((res) => {
    if (res.fix && (profile.isDemo || !isSupabaseConfigured)) {
      const s = readDemoState();
      const idx = s.checkins.findIndex(
        (c) => c.userId === profile.userId && c.actionType === 'reached'
      );
      if (idx >= 0 && s.checkins[idx].latitude == null) {
        s.checkins[idx] = {
          ...s.checkins[idx],
          latitude: res.fix.latitude,
          longitude: res.fix.longitude,
        };
        writeDemoState(s);
      }
    }
    onGpsDone?.();
  });

  if (profile.isDemo || !isSupabaseConfigured) {
    const state = readDemoState();
    state.journeys = state.journeys.map((j) =>
      j.id === journey.id ? { ...j, status: 'reached', confirmedAt: nowIso } : j
    );
    state.checkins = [
      {
        id: `demo-c-${Date.now()}`,
        userId: profile.userId,
        displayName: profile.displayName,
        actionType: 'reached',
        extraMinutes: null,
        note: journey.destinationLabel,
        travelMode: journey.travelMode,
        latitude: null,
        longitude: null,
        createdAt: nowIso,
      },
      ...state.checkins,
    ];
    writeDemoState(state);
    showLocalNotification(
      'FamTrack Arrival',
      `${profile.displayName} reached ${journey.destinationLabel}`
    );
    return;
  }

  await supabase
    .from('journeys')
    .update({ status: 'reached', confirmed_at: nowIso, updated_at: nowIso })
    .eq('id', journey.id);

  await supabase.from('journey_checkins').insert({
    family_id: profile.familyId,
    journey_id: journey.id,
    user_id: profile.userId,
    display_name: profile.displayName,
    action_type: 'reached',
    note: journey.destinationLabel,
  });
}

export async function sendCheckin(
  profile: UserProfile,
  actionType: 'okay' | 'call_me'
): Promise<{ fix: GpsFix | null; error: string | null }> {
  const res = await recordGpsCheckin(profile);
  const nowIso = new Date().toISOString();

  if (profile.isDemo || !isSupabaseConfigured) {
    const state = readDemoState();
    state.checkins = [
      {
        id: `demo-c-${Date.now()}`,
        userId: profile.userId,
        displayName: profile.displayName,
        actionType,
        extraMinutes: null,
        createdAt: nowIso,
      },
      ...state.checkins,
    ];
    writeDemoState(state);
    return res;
  }

  await supabase.from('journey_checkins').insert({
    family_id: profile.familyId,
    user_id: profile.userId,
    display_name: profile.displayName,
    action_type: actionType,
  });

  return res;
}

export async function sendSosAlert(
  profile: UserProfile
): Promise<GpsFix | null> {
  const { fix: gps } = await getCurrentPhoneGps();
  const nowIso = new Date().toISOString();

  if (profile.isDemo || !isSupabaseConfigured) {
    const state = readDemoState();
    state.alerts = [
      {
        id: `demo-a-${Date.now()}`,
        triggeredByName: profile.displayName,
        alertType: 'sos',
        latitude: gps?.latitude ?? null,
        longitude: gps?.longitude ?? null,
        status: 'active',
        createdAt: nowIso,
      },
      ...state.alerts,
    ];
    writeDemoState(state);
    return gps;
  }

  await supabase.from('emergency_alerts').insert({
    family_id: profile.familyId,
    triggered_by: profile.userId,
    triggered_by_name: profile.displayName,
    alert_type: 'sos',
    latitude: gps?.latitude ?? null,
    longitude: gps?.longitude ?? null,
    status: 'active',
  });

  return gps;
}

export async function acknowledgeAlert(
  profile: UserProfile,
  alertId: string
): Promise<void> {
  if (profile.isDemo || !isSupabaseConfigured) {
    const state = readDemoState();
    state.alerts = state.alerts.map((a) =>
      a.id === alertId ? { ...a, status: 'acknowledged' } : a
    );
    writeDemoState(state);
    return;
  }

  await supabase
    .from('emergency_alerts')
    .update({
      status: 'acknowledged',
      acknowledged_by: profile.userId,
      acknowledged_by_name: profile.displayName,
      acknowledged_at: new Date().toISOString(),
    })
    .eq('id', alertId);
}

export async function fetchDashboardData(profile: UserProfile): Promise<{
  familyInfo: FamilyInfo | null;
  locations: MemberLocation[];
  routePoints: RoutePoint[];
  journeys: Journey[];
  checkins: CheckinItem[];
  alerts: EmergencyAlert[];
}> {
  if (profile.isDemo || !isSupabaseConfigured) {
    const state = readDemoState();
    return {
      familyInfo: {
        id: profile.familyId,
        name: 'Demo Family',
        inviteCode: 'DEMO01',
      },
      locations: state.locations,
      routePoints: state.routePoints,
      journeys: state.journeys,
      checkins: state.checkins,
      alerts: state.alerts.filter((a) => a.status === 'active'),
    };
  }

  const sinceIso = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();

  const [familyRes, membersRes, locsRes, historyRes, journeysRes, checkinsRes, alertsRes] =
    await Promise.all([
      supabase
        .from('families')
        .select('id, name, invite_code')
        .eq('id', profile.familyId)
        .maybeSingle(),
      supabase
        .from('family_members')
        .select('user_id, display_name, phone')
        .eq('family_id', profile.familyId),
      supabase
        .from('device_latest_locations')
        .select(
          'device_id, user_id, display_name, latitude, longitude, accuracy_m, recorded_at'
        )
        .eq('family_id', profile.familyId),
      supabase
        .from('location_history')
        .select('device_id, user_id, latitude, longitude, recorded_at')
        .eq('family_id', profile.familyId)
        .gte('recorded_at', sinceIso)
        .order('recorded_at', { ascending: true }),
      supabase
        .from('journeys')
        .select('*')
        .eq('family_id', profile.familyId)
        .order('started_at', { ascending: false })
        .limit(20),
      supabase
        .from('journey_checkins')
        .select('*')
        .eq('family_id', profile.familyId)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('emergency_alerts')
        .select('*')
        .eq('family_id', profile.familyId)
        .eq('status', 'active')
        .order('created_at', { ascending: false }),
    ]);

  // Sync registered family phone numbers into local contacts for Call family
  (membersRes.data ?? []).forEach((m) => {
    if (m.phone) {
      saveFamilyContactPhone(
        String(m.user_id),
        String(m.display_name),
        String(m.phone)
      );
    }
  });

  const nameByDevice = new Map<string, string>();
  const locations: MemberLocation[] = (locsRes.data ?? []).map((r) => {
    const dev = String(r.device_id);
    const name = String(r.display_name);
    nameByDevice.set(dev, name);
    return {
      deviceId: dev,
      userId: String(r.user_id),
      displayName: name,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      accuracyM: r.accuracy_m !== null ? Number(r.accuracy_m) : null,
      recordedAt: String(r.recorded_at),
    };
  });

  const routePoints: RoutePoint[] = (historyRes.data ?? []).map((r) => ({
    deviceId: String(r.device_id),
    userId: String(r.user_id),
    displayName: nameByDevice.get(String(r.device_id)) ?? 'Member',
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    recordedAt: String(r.recorded_at),
  }));

  const familyInfo: FamilyInfo | null = familyRes.data
    ? {
        id: String(familyRes.data.id),
        name: String(familyRes.data.name),
        inviteCode: String(familyRes.data.invite_code),
      }
    : null;

  return {
    familyInfo,
    locations,
    routePoints,
    journeys: (journeysRes.data ?? []).map((r) => mapJourney(r)),
    checkins: (checkinsRes.data ?? []).map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      journeyId: r.journey_id ? String(r.journey_id) : null,
      displayName: String(r.display_name),
      actionType: r.action_type as CheckinItem['actionType'],
      extraMinutes: r.extra_minutes !== null ? Number(r.extra_minutes) : null,
      note: r.note ? String(r.note) : null,
      createdAt: String(r.created_at),
    })),
    alerts: (alertsRes.data ?? []).map((r) => ({
      id: String(r.id),
      triggeredByName: String(r.triggered_by_name),
      alertType: r.alert_type === 'missed_checkin' ? 'missed_checkin' : 'sos',
      latitude: r.latitude !== null ? Number(r.latitude) : null,
      longitude: r.longitude !== null ? Number(r.longitude) : null,
      status: r.status as EmergencyAlert['status'],
      createdAt: String(r.created_at),
    })),
  };
}

export function formatTravelModeLabel(mode?: TravelMode): string {
  switch (mode) {
    case 'train':
      return 'In train';
    case 'drive':
      return 'Driving';
    case 'bus':
      return 'In bus';
    default:
      return 'Walking';
  }
}

function mapJourney(
  r: Record<string, unknown>,
  travelMode?: TravelMode
): Journey {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    displayName: String(r.display_name),
    title: String(r.title),
    destinationLabel: String(r.destination_label),
    travelMode,
    expectedArrivalAt: String(r.expected_arrival_at),
    status: r.status as Journey['status'],
    startedAt: String(r.started_at),
    confirmedAt: r.confirmed_at ? String(r.confirmed_at) : null,
  };
}
