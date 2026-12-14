export type MemberRole = 'parent' | 'caregiver' | 'both';
export type Language = 'en' | 'hi';
export type TravelMode = 'walk' | 'drive' | 'train' | 'bus';

export interface UserProfile {
  userId: string;
  familyId: string;
  deviceId: string;
  displayName: string;
  phone?: string;
  memberRole: MemberRole;
  sharingPaused: boolean;
  isDemo: boolean;
}

export interface FamilyContact {
  userId: string;
  displayName: string;
  phone: string;
}

export interface GpsFix {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  recordedAt: string;
}

export interface MemberLocation {
  deviceId: string;
  userId: string;
  displayName: string;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  travelMode?: TravelMode;
  recordedAt: string;
}

export interface RoutePoint {
  deviceId: string;
  userId: string;
  displayName: string;
  journeyId?: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
}

export interface Journey {
  id: string;
  userId: string;
  displayName: string;
  title: string;
  destinationLabel: string;
  travelMode?: TravelMode;
  expectedArrivalAt: string;
  status: 'active' | 'reached' | 'overdue' | 'escalated' | 'cancelled';
  startedAt: string;
  confirmedAt: string | null;
}

export interface CheckinItem {
  id: string;
  userId: string;
  journeyId?: string | null;
  displayName: string;
  actionType: 'started' | 'okay' | 'reached' | 'running_late' | 'call_me' | 'sos';
  extraMinutes: number | null;
  note?: string | null;
  travelMode?: TravelMode;
  latitude?: number | null;
  longitude?: number | null;
  createdAt: string;
}

export interface FamilyInfo {
  id: string;
  name: string;
  inviteCode: string;
}

export interface EmergencyAlert {
  id: string;
  triggeredByName: string;
  alertType: 'sos' | 'missed_checkin';
  latitude: number | null;
  longitude: number | null;
  status: 'active' | 'acknowledged' | 'resolved';
  createdAt: string;
}
