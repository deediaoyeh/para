import { useState } from 'react';
import { ArrowLeft, KeyRound, Lock } from 'lucide-react';
import { verifyItemLockPassword } from '../services/security';

interface ItemLockScreenProps {
  title: string;
  bucketLabel: string;
  passwordHash: string;
  passwordSalt: string;
  onUnlocked: () => void;
  onBackMobile?: () => void;
}

export function ItemLockScreen({
  title,
  bucketLabel,
  passwordHash,
  passwordSalt,
  onUnlocked,
  onBackMobile,
}: ItemLockScreenProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || isVerifying) return;
    setError('');
    setIsVerifying(true);
    try {
      const ok = await verifyItemLockPassword(
        password,
        passwordHash,
        passwordSalt
      );
      if (ok) {
        setPassword('');
        onUnlocked();
      } else {
        setError('密碼錯誤，請重新輸入');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-stone-50 h-full">
      {onBackMobile && (
        <div className="lg:hidden px-4 py-2.5 bg-white border-b border-stone-200 flex items-center gap-2">
          <button
            type="button"
            onClick={onBackMobile}
            className="inline-flex items-center gap-1 text-xs text-stone-600 hover:text-stone-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            返回清單
          </button>
        </div>
      )}

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white border border-stone-200 rounded-2xl shadow-sm p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-amber-700">
                {bucketLabel} · 密碼保護中
              </div>
              <h2 className="text-sm font-bold text-stone-900 truncate">
                {title}
              </h2>
            </div>
          </div>

          <p className="text-xs text-stone-500 leading-relaxed">
            此項目已設定進入密碼保護，請輸入密碼以檢視筆記、備忘小卡、附件與待辦任務。
          </p>

          <form onSubmit={handleSubmit} className="space-y-2.5">
            <div className="relative">
              <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="輸入項目進入密碼..."
                autoFocus
                className="w-full pl-9 pr-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:border-amber-600"
              />
            </div>

            {error && (
              <p className="text-[11px] text-red-600 font-medium">{error}</p>
            )}

            <button
              type="submit"
              disabled={!password || isVerifying}
              className="w-full py-2 rounded-lg bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white text-xs font-medium cursor-pointer"
            >
              {isVerifying ? '驗證中...' : '解鎖並開啟'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
