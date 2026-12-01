import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Ha ocurrido un error inesperado en la aplicación.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Underground DJ Community ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#121218] p-6 text-white">
          <div className="w-full max-w-md rounded-2xl border border-[#9D4EDD]/40 bg-[#1B1B24] p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#9D4EDD]/20 text-[#CCFF00]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-[Oswald] text-2xl font-bold tracking-wide text-white">
              ALGO FALLÓ EN CABINA
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-neutral-300">
              Se ha detenido la vista para proteger tus datos. Pulsa recargar para volver a entrar en
              Underground DJ Community.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#CCFF00] px-5 py-2.5 text-xs font-bold text-[#121218] transition-colors hover:bg-[#DCFF4D]"
            >
              <RotateCcw className="h-4 w-4" />
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
