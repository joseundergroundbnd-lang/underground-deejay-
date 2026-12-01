import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { ADMIN_EMAIL, auth, googleProvider } from '../firebase';
import {
  deleteCloudSession,
  saveSessionToCloud,
  subscribeAdminCommunityStats,
  subscribeUserSessions,
  upsertUserProfile,
  type AdminCommunityStats,
  type CloudSavedSession,
} from '../services/cloudSessions';
import type { MixSession } from '../types/dj';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isSigningIn: boolean;
  isAdmin: boolean;
  authError: string | null;
  savedSessions: CloudSavedSession[];
  adminStats: AdminCommunityStats | null;
  signInWithGoogle: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
  saveSession: (session: MixSession) => Promise<string | null>;
  deleteSession: (sessionId: string) => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savedSessions, setSavedSessions] = useState<CloudSavedSession[]>([]);
  const [adminStats, setAdminStats] = useState<AdminCommunityStats | null>(null);

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await upsertUserProfile(nextUser);
        } catch (err) {
          console.error('Error syncing user profile:', err);
        }
      } else {
        setSavedSessions([]);
        setAdminStats(null);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;

    const unsubSessions = subscribeUserSessions(
      user.uid,
      (sessions) => setSavedSessions(sessions),
      (err) => {
        console.error('Error loading saved sessions:', err);
      }
    );

    let unsubAdmin: (() => void) | null = null;
    if (isAdmin) {
      unsubAdmin = subscribeAdminCommunityStats(
        (stats) => setAdminStats(stats),
        (err) => {
          console.error('Error loading admin community stats:', err);
        }
      );
    }

    return () => {
      unsubSessions();
      unsubAdmin?.();
    };
  }, [authReady, user, isAdmin]);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        await upsertUserProfile(result.user);
      }
      return result.user;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        setAuthError('Inicio de sesión cancelado. Pulsa de nuevo para entrar con Google.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError('Tu navegador bloqueó la ventana de Google. Permite ventanas emergentes e inténtalo de nuevo.');
      } else {
        setAuthError('No se pudo iniciar sesión con Google. Comprueba tu conexión e inténtalo de nuevo.');
      }
      return null;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const saveSession = useCallback(
    async (session: MixSession): Promise<string | null> => {
      let current = auth.currentUser;
      if (!current) {
        current = await signInWithGoogle();
      }
      if (!current) return null;
      return saveSessionToCloud(current, session);
    },
    [signInWithGoogle]
  );

  const deleteSession = useCallback(async (sessionId: string) => {
    const current = auth.currentUser;
    if (!current) return;
    await deleteCloudSession(current.uid, sessionId);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isSigningIn,
        isAdmin,
        authError,
        savedSessions,
        adminStats,
        signInWithGoogle,
        signOutUser,
        saveSession,
        deleteSession,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider');
  }
  return ctx;
}
