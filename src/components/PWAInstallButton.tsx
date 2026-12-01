import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-button"
        onClick={() => void handleClick()}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#CCFF00]/55 bg-[#CCFF00]/12 px-3 py-1.5 text-xs font-semibold text-[#CCFF00] transition-colors hover:bg-[#CCFF00]/22"
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Instalar App</span>
        <span className="sm:hidden">App</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#9D4EDD]/45 bg-[#1B1B24] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Icono Underground en pantalla de inicio"
                  className="h-14 w-14 rounded-2xl border-2 border-[#CCFF00]/75 shadow-[0_0_20px_rgba(157,78,221,0.5)]"
                />
                <div>
                  <h3 id="pwa-install-title" className="font-[Oswald] text-lg font-bold text-white">
                    UNDERGROUND DJ COMMUNITY
                  </h3>
                  <p className="text-xs text-[#C084FC]">
                    Icono Underground + Cabina Horizontal
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cerrar guía de instalación"
                onClick={() => setShowGuide(false)}
                className="cursor-pointer rounded-lg p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs text-neutral-300">
              {isIOS ? (
                <div className="rounded-xl border border-white/10 bg-[#121218] p-3.5 space-y-2">
                  <p className="flex items-center gap-1.5 font-semibold text-[#CCFF00]">
                    <Share className="h-3.5 w-3.5" aria-hidden="true" />
                    En iPhone / iPad (Safari):
                  </p>
                  <ol className="list-decimal space-y-1.5 pl-4 text-neutral-300">
                    <li>
                      Pulsa el botón <strong>Compartir</strong> en la barra inferior de Safari.
                    </li>
                    <li>
                      Baja y pulsa <strong>Añadir a pantalla de inicio</strong> (aparecerá con el logo de Underground).
                    </li>
                    <li>
                      Abre la app desde tu inicio y gira el móvil en horizontal o pulsa <strong>Cabina Horizontal</strong>.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-xl border border-white/10 bg-[#121218] p-3.5 space-y-2">
                  <p className="flex items-center gap-1.5 font-semibold text-[#CCFF00]">
                    <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                    En Android (Chrome) o iPhone (Safari):
                  </p>
                  <ul className="list-disc space-y-1.5 pl-4 text-neutral-300">
                    <li>
                      <strong>Android:</strong> abre el menú <strong>⋮</strong> de Chrome y pulsa <strong>Instalar aplicación / Añadir a pantalla de inicio</strong>.
                    </li>
                    <li>
                      <strong>iPhone:</strong> pulsa <strong>Compartir</strong> en Safari y elige <strong>Añadir a pantalla de inicio</strong>.
                    </li>
                    <li>
                      Al abrirla podrás usar la cabina en <strong>modo horizontal a pantalla completa</strong>.
                    </li>
                  </ul>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full cursor-pointer rounded-xl bg-[#CCFF00] py-2 text-xs font-bold text-[#121218] hover:bg-[#DCFF4D]"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-3 left-3 z-50 flex items-center gap-2 rounded-lg border border-amber-400/50 bg-[#1B1B24]/95 px-3 py-1.5 text-xs font-medium text-amber-300 shadow-lg"
    >
      <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
      Sin conexión · Cabina DJ disponible en modo local
    </div>
  );
};
