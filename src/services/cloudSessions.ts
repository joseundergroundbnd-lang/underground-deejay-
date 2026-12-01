import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { MixSession, TrackItem } from '../types/dj';
import { buildPlatformLinks } from '../utils/djMath';

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: 'member';
  savedSessionsCount: number;
  createdAt?: Timestamp | null;
  lastLoginAt?: Timestamp | null;
}

export interface CompactCloudTrack {
  id: string;
  index: number;
  timestamp: string;
  timestampSec: number;
  artist: string;
  title: string;
  label: string;
  year: string;
  bpm: number;
  camelotKey: string;
  musicalKey: string;
  genre: string;
  energy: number;
  confidence: number;
  transitionNote: string;
}

export interface CloudSavedSession {
  id: string;
  ownerId: string;
  title: string;
  djName: string;
  venue: string;
  platform: string;
  sourceUrl: string;
  duration: string;
  avgBpm: number;
  dominantKey: string;
  trackCount: number;
  tracks: CompactCloudTrack[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AdminCommunityStats {
  totalUsers: number;
  totalSavedSessions: number;
  members: CloudUserProfile[];
}

function clampString(value: string | null | undefined, maxLen: number, fallback = ''): string {
  const cleaned = (value ?? '').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 96);
  return cleaned || `sess_${Date.now()}`;
}

export function buildCloudSessionId(uid: string, session: MixSession): string {
  const slug = sanitizeDocId(`${session.djName}_${session.title}`.toLowerCase()).slice(0, 48);
  const tail = sanitizeDocId(session.id || `${Date.now()}`).slice(0, 28);
  return sanitizeDocId(`${uid.slice(0, 12)}_${slug}_${tail}`);
}

export async function upsertUserProfile(user: User): Promise<void> {
  if (!user.uid || !user.email) return;
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = clampString(user.displayName || user.email.split('@')[0], 120, 'DJ Underground');
  const email = clampString(user.email, 200);
  const photoURL = user.photoURL ? clampString(user.photoURL, 500) : undefined;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid: user.uid,
        displayName,
        email,
        role: 'member',
        savedSessionsCount: 0,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      };
      if (photoURL) payload.photoURL = photoURL;
      await setDoc(ref, payload);
    } else {
      const patch: Record<string, unknown> = {
        displayName,
        lastLoginAt: serverTimestamp(),
      };
      if (photoURL) patch.photoURL = photoURL;
      await updateDoc(ref, patch);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function saveSessionToCloud(user: User, session: MixSession): Promise<string> {
  if (!user.uid) {
    throw new Error('Debes iniciar sesión con Google para guardar tus trackeos.');
  }

  // Ensure user profile exists before relational create (Master Gate)
  await upsertUserProfile(user);

  const sessionId = buildCloudSessionId(user.uid, session);
  const docPath = `saved_sessions/${sessionId}`;
  const ref = doc(db, 'saved_sessions', sessionId);

  const boundedTracks: CompactCloudTrack[] = (session.tracks || []).slice(0, 120).map((t, idx) => ({
    id: clampString(t.id || `track_${idx + 1}`, 80, `track_${idx + 1}`),
    index: Number.isFinite(t.position) ? t.position : idx + 1,
    timestamp: clampString(t.timestamp, 16, '00:00'),
    timestampSec: Number.isFinite(t.timestampSec) ? Math.max(0, Math.round(t.timestampSec)) : 0,
    artist: clampString(t.artist, 120, 'Unknown Artist'),
    title: clampString(t.title, 160, 'Untitled Track'),
    label: clampString(t.label, 120, 'Independent'),
    year: clampString(t.year, 16, ''),
    bpm: Number.isFinite(t.bpm) ? Math.max(0, Math.min(300, Math.round(t.bpm))) : 128,
    camelotKey: clampString(t.camelotKey, 16, '8A'),
    musicalKey: clampString(t.musicalKey || t.camelotKey, 20, 'Am'),
    genre: clampString(t.genre, 60, 'Electronic'),
    energy: Number.isFinite(t.energy) ? Math.max(1, Math.min(10, Math.round(t.energy))) : 7,
    confidence: Number.isFinite(t.confidence) ? Math.max(0, Math.min(100, Math.round(t.confidence ?? 80))) : 80,
    transitionNote: clampString(t.transitionNote, 320, ''),
  }));

  const bpms = boundedTracks.map((t) => t.bpm).filter((b) => b > 40 && b < 240);
  const avgBpm = bpms.length > 0 ? Math.round(bpms.reduce((a, b) => a + b, 0) / bpms.length) : 128;
  const dominantKey = clampString(boundedTracks[0]?.camelotKey, 20, '8A');

  const durationSec = Math.max(0, Math.round(session.durationSec || 0));
  const mins = Math.floor(durationSec / 60);
  const secs = durationSec % 60;
  const durationLabel = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title: clampString(session.title, 200, 'Sesión DJ Underground'),
        djName: clampString(session.djName, 120, 'DJ Invitado'),
        venue: clampString(session.dominantGenre || 'Underground Cabin', 120, 'Underground Cabin'),
        avgBpm,
        dominantKey,
        trackCount: boundedTracks.length,
        tracks: boundedTracks,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: sessionId,
        ownerId: user.uid,
        title: clampString(session.title, 200, 'Sesión DJ Underground'),
        djName: clampString(session.djName, 120, 'DJ Invitado'),
        venue: clampString(session.dominantGenre || 'Underground Cabin', 120, 'Underground Cabin'),
        platform: clampString(session.platform, 60, 'upload'),
        sourceUrl: clampString(session.sourceUrl || session.uploadedFileName || '', 500),
        duration: clampString(durationLabel, 32, '00:00'),
        avgBpm,
        dominantKey,
        trackCount: boundedTracks.length,
        tracks: boundedTracks,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        savedSessionsCount: increment(1),
        lastLoginAt: serverTimestamp(),
      });
    }
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCloudSession(uid: string, sessionId: string): Promise<void> {
  const docPath = `saved_sessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'saved_sessions', sessionId));
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const prev = Number(snap.data()?.savedSessionsCount || 0);
      await updateDoc(userRef, {
        savedSessionsCount: Math.max(0, prev - 1),
        lastLoginAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export function subscribeUserSessions(
  uid: string,
  onData: (sessions: CloudSavedSession[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'saved_sessions';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CloudSavedSession[] = snapshot.docs.map((d) => d.data() as CloudSavedSession);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAdminCommunityStats(
  onData: (stats: AdminCommunityStats) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let latestUsers: CloudUserProfile[] = [];
  let latestSessionsCount = 0;

  const emit = () => {
    onData({
      totalUsers: latestUsers.length,
      totalSavedSessions: latestSessionsCount,
      members: latestUsers,
    });
  };

  const unsubUsers = onSnapshot(
    collection(db, 'users'),
    (snap) => {
      latestUsers = snap.docs
        .map((d) => d.data() as CloudUserProfile)
        .sort((a, b) => {
          const at = a.lastLoginAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0;
          const bt = b.lastLoginAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0;
          return bt - at;
        });
      emit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'users');
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubSessions = onSnapshot(
    collection(db, 'saved_sessions'),
    (snap) => {
      latestSessionsCount = snap.size;
      emit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'saved_sessions');
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubUsers();
    unsubSessions();
  };
}

export function hydrateCloudSessionToMixSession(saved: CloudSavedSession): MixSession {
  const parts = (saved.duration || '00:00').split(':').map((n) => parseInt(n, 10) || 0);
  const durationSec = parts.length === 2 ? parts[0] * 60 + parts[1] : 3600;
  const tracks: TrackItem[] = (saved.tracks || []).map((t, idx) => ({
    id: t.id || `cloud_track_${idx + 1}`,
    position: t.index || idx + 1,
    timestamp: t.timestamp || '00:00',
    timestampSec: t.timestampSec || 0,
    artist: t.artist || 'Unknown Artist',
    title: t.title || 'Untitled Track',
    label: t.label || 'Independent',
    year: t.year || '',
    bpm: t.bpm || 128,
    camelotKey: t.camelotKey || '8A',
    musicalKey: t.musicalKey || undefined,
    genre: t.genre || saved.venue || 'Electronic',
    energy: t.energy || 7,
    confidence: t.confidence || 85,
    transitionNote: t.transitionNote || 'Ajusta el BPM con SYNC y suelta el tema en el marcador SOLTAR.',
    links: buildPlatformLinks(t.artist, t.title),
  }));

  const normalizedPlatform = (
    ['youtube', 'soundcloud', 'mixcloud', 'instagram', 'tiktok', 'boilerroom', 'tracklists', 'upload'].includes(
      saved.platform
    )
      ? saved.platform
      : 'upload'
  ) as MixSession['platform'];

  return {
    id: saved.id,
    title: saved.title,
    djName: saved.djName,
    platform: normalizedPlatform,
    sourceUrl: saved.sourceUrl?.startsWith('http') ? saved.sourceUrl : undefined,
    uploadedFileName: saved.sourceUrl && !saved.sourceUrl.startsWith('http') ? saved.sourceUrl : undefined,
    durationSec,
    durationLabel: saved.duration || '00:00',
    avgBpm: saved.avgBpm || 128,
    dominantGenre: saved.venue || 'Underground Electronic',
    analyzedAt: saved.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
    summary: `Sesión recuperada de tu nube Underground DJ Community (${tracks.length} temas).`,
    tracks,
  };
}
