import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  variant?: 'app' | 'panel';
  label?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Error boundary that isolates render errors without clearing user data.
 * Use variant="app" at the root and variant="panel" around heavy/isolated views.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Terjadi kesalahan tampilan yang tidak terduga.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary]', this.props.label || this.props.variant || 'app', error, info);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isApp = (this.props.variant || 'app') === 'app';
    const title = isApp
      ? 'Terjadi kendala saat menampilkan aplikasi'
      : `Panel ${this.props.label || 'ini'} mengalami kendala`;

    return (
      <div
        role="alert"
        className={
          isApp
            ? 'min-h-screen w-full flex items-center justify-center bg-[#111214] text-zinc-100 p-6'
            : 'w-full rounded-xl border border-[#343840] bg-[#17191C] text-zinc-100 p-5 my-2'
        }
      >
        <div className={isApp ? 'max-w-md w-full rounded-2xl border border-[#343840] bg-[#17191C] p-6 space-y-4' : 'space-y-3'}>
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-[#2A1D1B] text-[#F87171] shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="text-base font-semibold text-zinc-100">{title}</h2>
              <p className="text-sm text-zinc-400">
                Data belajar lokal kamu tetap aman dan tidak dihapus. Kamu bisa mencoba memuat ulang bagian ini.
              </p>
              {this.state.errorMessage && (
                <p className="text-xs text-zinc-500 font-mono break-words pt-1">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#E8A838] hover:bg-[#f0b449] text-[#111214] text-sm font-medium transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              {isApp ? 'Coba Muat Ulang' : 'Muat Ulang Panel'}
            </button>
            {isApp && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center px-3.5 py-2 rounded-lg border border-[#343840] hover:bg-[#22252A] text-zinc-200 text-sm transition-colors cursor-pointer"
              >
                Refresh Halaman
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
