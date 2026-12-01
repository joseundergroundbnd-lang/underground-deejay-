import React, { useState } from 'react';
import {
  BookmarkCheck,
  Cloud,
  Crown,
  Disc3,
  Loader2,
  LogIn,
  LogOut,
  Play,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  hydrateCloudSessionToMixSession,
  type CloudSavedSession,
} from '../services/cloudSessions';
import type { MixSession } from '../types/dj';

interface SavedSessionsModalProps {
  isOpen: boolean;
  initialTab?: 'saved' | 'admin';
  activeSession: MixSession;
  onClose: () => void;
  onLoadSession: (session: MixSession) => void;
}

export const SavedSessionsModal: React.FC<SavedSessionsModalProps> = ({
  isOpen,
  initialTab = 'saved',
  activeSession,
  onClose,
  onLoadSession,
}) => {
  const {
    user,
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
  } = useAuth();

  const [tab, setTab] = useState<'saved' | 'admin'>(initialTab);
  const [isSavingCurrent, setIsSavingCurrent] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setTab(initialTab === 'admin' && isAdmin ? 'admin' : 'saved');
      setSaveBanner(null);
    }
  }, [isOpen, initialTab, isAdmin]);

  if (!isOpen) return null;

  const handleSaveCurrent = async () => {
    setSaveBanner(null);
    setIsSavingCurrent(true);
    try {
      const id = await saveSession(activeSession);
      if (id) {
        setSaveBanner('¡Sesión guardada en tu nube Underground! Ya puedes abrirla desde cualquier móvil u ordenador.');
      }
    } catch {
      setSaveBanner('No se pudo guardar en la nube. Inténtalo de nuevo en unos segundos.');
    } finally {
      setIsSavingCurrent(false);
    }
  };

  const handleDelete = async (item: CloudSavedSession) => {
    setDeletingId(item.id);
    try {
      await deleteSession(item.id);
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenSaved = (item: CloudSavedSession) => {
    const hydrated = hydrateCloudSessionToMixSession(item);
    onLoadSession(hydrated);
    onClose();
  };

  const formatDate = (ts?: { toDate?: () => Date } | null) => {
    if (!ts || typeof ts.toDate !== 'function') return 'Reciente';
    try {
      return ts.toDate().toLocaleDateString('es-ES', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return 'Reciente';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Cuenta Google y trackeos guardados"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#9D4EDD]/45 bg-[#121218] shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#1B1B24] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#CCFF00]/40 bg-[#CCFF00]/10 text-[#CCFF00]">
              {tab === 'admin' ? <Users className="h-5 w-5" /> : <Cloud className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="font-[Oswald] text-xl font-bold tracking-wide text-white">
                {tab === 'admin' ? 'COMUNIDAD UNDERGROUND' : 'MIS TRACKEOS EN LA NUBE'}
              </h2>
              <p className="text-xs text-neutral-400">
                {user
                  ? `Conectado como ${user.displayName || user.email}`
                  : 'Inicia sesión con Google para guardar tus sesiones y practicar desde cualquier dispositivo'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="cursor-pointer rounded-full border border-white/15 bg-white/5 p-2 text-neutral-300 transition-colors hover:border-[#CCFF00]/60 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Admin / Saved Tabs */}
        {user && isAdmin && (
          <div className="flex items-center gap-2 border-b border-white/10 bg-[#16161F] px-5 py-2.5">
            <button
              type="button"
              onClick={() => setTab('saved')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                tab === 'saved'
                  ? 'bg-[#CCFF00] text-[#121218]'
                  : 'bg-[#232330] text-neutral-300 hover:text-white'
              }`}
            >
              <BookmarkCheck className="h-3.5 w-3.5" />
              Mis Trackeos ({savedSessions.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('admin')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                tab === 'admin'
                  ? 'bg-[#9D4EDD] text-white shadow-[0_0_16px_rgba(157,78,221,0.45)]'
                  : 'bg-[#232330] text-neutral-300 hover:text-white'
              }`}
            >
              <Crown className="h-3.5 w-3.5 text-[#CCFF00]" />
              Panel Usuarios App ({adminStats?.totalUsers ?? '…'})
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {authError && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              <span>{authError}</span>
              <button
                type="button"
                onClick={clearAuthError}
                className="ml-3 cursor-pointer text-rose-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!user ? (
            <div className="rounded-2xl border border-[#9D4EDD]/35 bg-[#1B1B24] p-6 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-2 border-[#CCFF00] bg-[#121218] shadow-[0_0_24px_rgba(157,78,221,0.4)]">
                <img
                  src="/assets/aistudio/logounderatomico2_1b8749d2.jpeg"
                  alt="Underground DJ Community"
                  referrerPolicy="no-referrer"
                  className="h-full w-full scale-105 object-contain mix-blend-screen"
                />
              </div>
              <h3 className="mt-4 font-[Oswald] text-2xl font-bold tracking-wide text-white">
                REGÍSTRATE CON <span className="text-[#CCFF00]">GOOGLE</span> PARA GUARDAR TUS TRACKEOS
              </h3>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-neutral-300">
                Guarda cada sesión que analices (por enlace o MP3/WAV), recupera tus tracklists en el
                móvil o en el ordenador y vuelve a cargarlos en la Cabina Underground con un toque.
              </p>

              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => void signInWithGoogle()}
                className="mt-5 inline-flex cursor-pointer items-center gap-2.5 rounded-full bg-[#CCFF00] px-6 py-3 text-sm font-bold text-[#121218] shadow-[0_0_22px_rgba(204,255,0,0.32)] transition-transform hover:bg-[#DCFF4D] active:scale-[0.98] disabled:opacity-60"
              >
                {isSigningIn ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogIn className="h-4 w-4" />
                )}
                {isSigningIn ? 'Conectando con Google…' : 'Continuar con Google'}
              </button>
            </div>
          ) : tab === 'admin' && isAdmin ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#CCFF00]/40 bg-[#1B1B24] p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    Usuarios registrados en la app
                  </div>
                  <div className="mt-1 font-[Oswald] text-4xl font-bold text-[#CCFF00]">
                    {adminStats?.totalUsers ?? 0}
                  </div>
                  <div className="mt-1 text-xs text-neutral-400">
                    Cuentas Google activas en Underground DJ Community
                  </div>
                </div>
                <div className="rounded-xl border border-[#9D4EDD]/45 bg-[#1B1B24] p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    Trackeos guardados totales
                  </div>
                  <div className="mt-1 font-[Oswald] text-4xl font-bold text-[#C084FC]">
                    {adminStats?.totalSavedSessions ?? 0}
                  </div>
                  <div className="mt-1 text-xs text-neutral-400">
                    Sesiones DJ sincronizadas en la nube
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-2.5 font-[Oswald] text-sm font-bold uppercase tracking-wider text-neutral-300">
                  Miembros registrados ({adminStats?.members.length ?? 0})
                </h3>
                <div className="divide-y divide-white/10 overflow-hidden rounded-xl border border-white/10 bg-[#1B1B24]">
                  {(adminStats?.members || []).map((member) => (
                    <div
                      key={member.uid}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {member.photoURL ? (
                          <img
                            src={member.photoURL}
                            alt={member.displayName}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 shrink-0 rounded-full border border-[#9D4EDD]/50 object-cover"
                          />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#9D4EDD]/25 font-bold text-[#CCFF00]">
                            {(member.displayName || 'D').slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-white">
                            {member.displayName}
                          </div>
                          <div className="truncate text-[11px] text-neutral-400">
                            {member.email}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono font-bold text-[#CCFF00]">
                          {member.savedSessionsCount || 0} trackeos
                        </div>
                        <div className="text-[10px] text-neutral-500">
                          Alta: {formatDate(member.createdAt)}
                        </div>
                      </div>
                    </div>
                  ))}
                  {(!adminStats || adminStats.members.length === 0) && (
                    <div className="p-6 text-center text-xs text-neutral-400">
                      Aún no hay usuarios registrados aparte de ti. En cuanto alguien entre con Google,
                      aparecerá aquí en tiempo real.
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Save Current Session Banner */}
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#CCFF00]/35 bg-[#1B1B24] p-4 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#CCFF00]">
                    Sesión activa ahora
                  </div>
                  <div className="truncate text-sm font-bold text-white">
                    {activeSession.title}
                  </div>
                  <div className="text-xs text-neutral-400">
                    {activeSession.djName} · {activeSession.tracks.length} temas
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSavingCurrent}
                  onClick={() => void handleSaveCurrent()}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#CCFF00] px-4 py-2 text-xs font-bold text-[#121218] transition-colors hover:bg-[#DCFF4D] disabled:opacity-60"
                >
                  {isSavingCurrent ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BookmarkCheck className="h-3.5 w-3.5" />
                  )}
                  {isSavingCurrent ? 'Guardando…' : 'Guardar este trackeo'}
                </button>
              </div>

              {saveBanner && (
                <div className="rounded-xl border border-[#CCFF00]/40 bg-[#CCFF00]/10 px-4 py-2.5 text-xs font-medium text-[#DCFF4D]">
                  {saveBanner}
                </div>
              )}

              {/* Saved Sessions List */}
              {savedSessions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#9D4EDD]/35 bg-[#16161F] p-8 text-center">
                  <Disc3 className="mx-auto h-8 w-8 text-[#C084FC]" />
                  <p className="mt-3 text-sm font-semibold text-white">
                    Todavía no tienes trackeos guardados
                  </p>
                  <p className="mt-1 text-xs text-neutral-400">
                    Pulsa «Guardar este trackeo» arriba o analiza cualquier enlace/MP3 y guárdalo para
                    tenerlo siempre listo en tu cabina.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {savedSessions.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-[#1B1B24] p-3.5 transition-colors hover:border-[#9D4EDD]/55 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-white">{item.title}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-400">
                          <span className="font-medium text-[#C084FC]">{item.djName}</span>
                          <span>·</span>
                          <span>{item.trackCount} temas</span>
                          <span>·</span>
                          <span className="font-mono text-[#CCFF00]">{item.avgBpm} BPM</span>
                          <span>·</span>
                          <span>{item.dominantKey}</span>
                          <span>·</span>
                          <span>{formatDate(item.updatedAt || item.createdAt)}</span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenSaved(item)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#9D4EDD] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#B065F0]"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          Cargar en Cabina
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => void handleDelete(item)}
                          title="Eliminar trackeo guardado"
                          className="cursor-pointer rounded-full border border-white/10 bg-white/5 p-2 text-neutral-400 transition-colors hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50"
                        >
                          {deletingId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {user && (
          <div className="flex items-center justify-between border-t border-white/10 bg-[#16161F] px-5 py-3 text-xs text-neutral-400">
            <span className="truncate">{user.email}</span>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-xs font-semibold text-neutral-300 transition-colors hover:border-rose-500/50 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              Cerrar sesión
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
