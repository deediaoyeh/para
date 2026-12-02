import { useState } from 'react';
import { FolderKanban, KeyRound, LogIn, ShieldCheck } from 'lucide-react';
import { getSavedClientId, saveClientId } from '../services/googleAuth';

interface LoginScreenProps {
  onLogin: (clientId: string) => Promise<void>;
  errorMessage?: string | null;
  isLoading: boolean;
}

export function LoginScreen({
  onLogin,
  errorMessage,
  isLoading,
}: LoginScreenProps) {
  const [clientId, setClientId] = useState(getSavedClientId);
  const [showConfig, setShowConfig] = useState(!getSavedClientId());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId.trim()) return;
    saveClientId(clientId);
    await onLogin(clientId.trim());
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-100 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-sm p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
            <FolderKanban className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-stone-900">PARA Workspace</h1>
            <p className="text-xs text-stone-500">
              Google Drive 筆記流 × Tasks &amp; Calendar
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {showConfig ? (
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1.5">
                Google OAuth Client ID
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="xxxxxx.apps.googleusercontent.com"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-600"
                  required
                />
              </div>
              <p className="text-[11px] text-stone-500 mt-1.5 leading-relaxed">
                金鑰僅存於瀏覽器 localStorage；請確認 GCP OAuth 已授權目前網址（
                <code className="bg-stone-100 px-1 rounded">
                  {window.location.origin}
                </code>
                ）。
              </p>
            </div>
          ) : (
            <div className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 text-xs text-stone-600">
              <span className="truncate max-w-[240px]">
                Client ID：{clientId}
              </span>
              <button
                type="button"
                onClick={() => setShowConfig(true)}
                className="text-amber-700 hover:underline font-medium shrink-0"
              >
                更改
              </button>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading || !clientId.trim()}
            className="w-full flex items-center justify-center gap-2 bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white font-medium text-sm py-2.5 rounded-lg transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            {isLoading ? '連線 Google 中...' : '使用 Google 帳號登入'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-stone-100 flex items-start gap-2 text-[11px] text-stone-500">
          <ShieldCheck className="w-4 h-4 text-stone-400 shrink-0 mt-0.5" />
          <span>
            純靜態無後端架構：所有筆記直接讀寫你的 Google Drive
            <code className="mx-1 bg-stone-100 px-1 rounded">PARA_System</code>
            資料夾，不經過任何第三方伺服器。
          </span>
        </div>
      </div>
    </div>
  );
}
