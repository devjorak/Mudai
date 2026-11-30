import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  State
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): State {
    return {hasError: true, message: error.message || 'An unexpected error occurred.'};
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-black text-[#F5F7FA] flex items-center justify-center p-6">
          <div className="liquid-glass-modal max-w-md w-full rounded-3xl p-6">
            <h1 className="text-lg font-semibold">Something went wrong</h1>
            <p className="mt-2 text-sm text-[#A1A1AA] leading-relaxed">
              The reader encountered a recoverable state error. Your local library and offline downloads remain intact.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({hasError: false, message: ''});
                window.location.reload();
              }}
              className="liquid-glass-accent mt-5 min-h-[44px] w-full rounded-xl px-4 py-2.5 text-sm font-medium text-white transition-all"
            >
              Reload Reader
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
