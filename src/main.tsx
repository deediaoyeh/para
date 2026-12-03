import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('PARA Workspace Error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-stone-100 p-4">
          <div className="max-w-md w-full bg-white border border-red-200 rounded-2xl p-6 space-y-4 shadow-sm">
            <h1 className="text-base font-bold text-red-700">
              系統發生未預期的顯示錯誤
            </h1>
            <p className="text-xs text-stone-600 bg-stone-50 p-3 rounded-lg font-mono break-all">
              {this.state.error.message}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 py-2 bg-stone-900 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                重新整理頁面
              </button>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.clear();
                  window.location.reload();
                }}
                className="flex-1 py-2 border border-stone-300 text-stone-700 text-xs font-medium rounded-lg cursor-pointer"
              >
                重設登入狀態並重整
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
