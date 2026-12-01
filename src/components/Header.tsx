import React from 'react';
import {
  Cloud,
  Crown,
  FileText,
  LogIn,
  Maximize2,
  PlayCircle,
  Upload,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';

interface HeaderProps {
  activeSection: string;
  crateCount: number;
  onNavigate: (sectionId: string) => void;
  onOpenUpload: () => void;
  onOpenHorizontalBooth: () => void;
  onOpenTutorialModal: () => void;
  onOpenAccountModal: (tab?: 'saved' | 'admin') => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  crateCount,
  onNavigate,
  onOpenUpload,
  onOpenHorizontalBooth,
  onOpenTutorialModal,
  onOpenAccountModal,
}) => {
  const { user, isAdmin, savedSessions, adminStats } = useAuth();

  const navLinks = [
    { id: 'analizador', label: 'Analizador' },
    { id: 'cabina', label: 'Cabina DJ' },
    { id: 'tracklist', label: 'Tracklist' },
    { id: 'crate', label: crateCount > 0 ? `Mi Crate (${crateCount})` : 'Mi Crate' },
  ];

  return (
    <header
      className="sticky top-0 z-40 w-full max-w-full overflow-x-clip border-b border-[#9D4EDD]/25 bg-[#121218]/95 backdrop-blur-md"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      {/* Main Header Row */}
      <div className="mx-auto flex w-full max-w-[1440px] items-center justify-between gap-2 px-3 py-2 sm:px-6 md:gap-4 lg:px-8">
        {/* Zone 1: Prominent Neon Underground Emblem + Underground DJ Community Brand */}
        <a
          href="#analizador"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('analizador');
          }}
          className="group flex min-w-0 shrink items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#CCFF00] sm:gap-2.5"
        >
          <span className="neon-underground-ring flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#CCFF00] bg-[#14121E] transition-transform duration-200 group-hover:scale-105 sm:h-10 sm:w-10">
            <img
              src="/assets/aistudio/logounderatomico2_1b8749d2.jpeg"
              alt="Logo Underground DJ Community"
              referrerPolicy="no-referrer"
              className="neon-underground-svg h-full w-full scale-105 rounded-full object-contain mix-blend-screen"
            />
          </span>
          <span className="flex min-w-0 flex-col leading-none">
            <span className="truncate font-[Oswald] text-sm font-bold tracking-wide text-white sm:text-xl">
              UNDERGROUND <span className="text-[#CCFF00]">DJ</span>{' '}
              <span className="hidden text-[#C084FC] sm:inline">COMMUNITY</span>
            </span>
            <span className="hidden text-[10px] font-medium tracking-wider text-neutral-400 sm:block">
              Comunidad DJ · Tus primeros pasos en cabina
            </span>
          </span>
        </a>

        {/* Zone 2: Clean single-line navigation links (desktop) */}
        <nav
          aria-label="Navegación principal"
          className="hidden items-center gap-5 text-sm font-medium text-neutral-400 xl:flex"
        >
          {navLinks.map((link) => {
            const isActive = activeSection === link.id;
            return (
              <a
                key={link.id}
                href={`#${link.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(link.id);
                }}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors duration-150 ${
                  isActive
                    ? 'border-[#CCFF00] text-white'
                    : 'border-transparent hover:border-[#9D4EDD]/70 hover:text-white'
                }`}
              >
                {link.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Primary Actions (compact on mobile, full strip on md+) */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Desktop/Tablet Video & PDF buttons (shown in Row 2 on small mobile so Row 1 never overflows) */}
          <button
            type="button"
            data-testid="header-video-tutorial-btn"
            onClick={onOpenTutorialModal}
            title="Ver vídeo tutorial con voz de locutor"
            className="hidden shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#CCFF00]/45 bg-[#1B1B24] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:border-[#CCFF00] hover:bg-[#CCFF00]/15 md:inline-flex"
          >
            <PlayCircle className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
            <span>Vídeo Tutorial</span>
          </button>

          <a
            href="/downloads/underground-dj-guia.pdf"
            download="Underground-DJ-Guia-Oficial.pdf"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="header-pdf-guide-btn"
            title="Descargar guía explicativa en PDF"
            className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#9D4EDD]/45 bg-[#1B1B24] px-2.5 py-1.5 text-xs font-semibold text-neutral-100 transition-colors hover:border-[#C084FC] hover:bg-[#9D4EDD]/20 hover:text-white md:inline-flex"
          >
            <FileText className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
            <span className="hidden lg:inline">Guía PDF</span>
            <span className="lg:hidden">PDF</span>
          </a>

          {isAdmin && (
            <button
              type="button"
              data-testid="header-admin-users-btn"
              onClick={() => onOpenAccountModal('admin')}
              title="Ver cuántos usuarios registrados tienen la app"
              className="hidden shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#CCFF00]/70 bg-[#241738] px-2.5 py-1.5 text-xs font-bold text-[#CCFF00] transition-colors hover:bg-[#9D4EDD]/35 md:inline-flex"
            >
              <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{adminStats?.totalUsers ?? 1} DJs</span>
            </button>
          )}

          <button
            type="button"
            data-testid="header-google-account-btn"
            onClick={() => onOpenAccountModal('saved')}
            title={
              user
                ? 'Ver mis trackeos guardados en la nube'
                : 'Inicia sesión con Google para guardar tus trackeos'
            }
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              user
                ? 'border-[#9D4EDD]/60 bg-[#232330] text-white hover:border-[#CCFF00]'
                : 'border-white/20 bg-[#1B1B24] text-neutral-100 hover:border-[#CCFF00] hover:text-[#CCFF00]'
            }`}
          >
            {user ? (
              <>
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'DJ'}
                    referrerPolicy="no-referrer"
                    className="h-4 w-4 rounded-full object-cover"
                  />
                ) : (
                  <Cloud className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  Trackeos ({savedSessions.length})
                </span>
                <span className="sm:hidden">{savedSessions.length}</span>
              </>
            ) : (
              <>
                <LogIn className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
                <span className="hidden sm:inline">Entrar Google</span>
                <span className="sm:hidden">Google</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="header-horizontal-booth-btn"
            onClick={onOpenHorizontalBooth}
            title="Abrir cabina DJ en pantalla completa horizontal"
            className="hidden shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#9D4EDD]/45 bg-[#1B1B24] px-2.5 py-1.5 text-xs font-semibold text-neutral-100 transition-colors hover:border-[#C084FC] hover:bg-[#9D4EDD]/20 hover:text-white md:inline-flex"
          >
            <Maximize2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
            <span className="hidden 2xl:inline">Horizontal</span>
          </button>

          <div className="hidden md:block">
            <PWAInstallButton />
          </div>

          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-[#CCFF00] px-2.5 py-1.5 text-xs font-bold text-[#121218] shadow-[0_0_16px_rgba(204,255,0,0.28)] transition-transform duration-150 hover:bg-[#DCFF4D] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#CCFF00] sm:px-3"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">Subir sesión</span>
            <span className="md:hidden">Subir</span>
          </button>
        </div>
      </div>

      {/* Mobile Row 2: Scrollable quick-access strip strictly contained within 100% screen width */}
      <div className="no-scrollbar flex w-full items-center gap-1.5 overflow-x-auto border-t border-white/5 px-3 py-1.5 md:hidden">
        <button
          type="button"
          onClick={onOpenTutorialModal}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#CCFF00]/45 bg-[#1B1B24] px-2.5 py-1 text-[11px] font-semibold text-white"
        >
          <PlayCircle className="h-3 w-3 text-[#CCFF00]" aria-hidden="true" />
          <span>Vídeo</span>
        </button>

        <a
          href="/downloads/underground-dj-guia.pdf"
          download="Underground-DJ-Guia-Oficial.pdf"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#9D4EDD]/45 bg-[#1B1B24] px-2.5 py-1 text-[11px] font-semibold text-neutral-100"
        >
          <FileText className="h-3 w-3 text-[#C084FC]" aria-hidden="true" />
          <span>Guía PDF</span>
        </a>

        {isAdmin && (
          <button
            type="button"
            onClick={() => onOpenAccountModal('admin')}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#CCFF00]/70 bg-[#241738] px-2.5 py-1 text-[11px] font-bold text-[#CCFF00]"
          >
            <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{adminStats?.totalUsers ?? 1} DJs</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenHorizontalBooth}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#9D4EDD]/45 bg-[#1B1B24] px-2.5 py-1 text-[11px] font-semibold text-neutral-100"
        >
          <Maximize2 className="h-3 w-3 text-[#C084FC]" aria-hidden="true" />
          <span>Horizontal</span>
        </button>

        <PWAInstallButton />

        {navLinks.map((link) => {
          const isActive = activeSection === link.id;
          return (
            <button
              key={link.id}
              type="button"
              onClick={() => onNavigate(link.id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                isActive
                  ? 'bg-[#9D4EDD]/30 text-[#CCFF00] border border-[#CCFF00]/45'
                  : 'border border-white/10 bg-[#1B1B24] text-neutral-300'
              }`}
            >
              {link.label}
            </button>
          );
        })}
      </div>
    </header>
  );
};
