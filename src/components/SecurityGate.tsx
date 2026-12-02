import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  MAX_AUTH_FAILURES,
  buildTotpOtpAuthUri,
  createSecurityConfig,
  generateRecoveryCodes,
  generateTotpBase32Secret,
  grantSecuritySession,
  readLockoutState,
  recordAuthFailure,
  resetAuthFailures,
  verifySecurityCredentials,
  verifyTotpCode,
  type ParaSecurityConfig,
} from '../services/security';

interface SecurityGateProps {
  mode: 'setup' | 'unlock';
  config: ParaSecurityConfig | null;
  onSaveConfig: (nextConfig: ParaSecurityConfig) => Promise<void>;
  onUnlocked: () => void;
  onLogout: () => void;
  onCancelSetup?: () => void;
}

export function SecurityGate({
  mode,
  config,
  onSaveConfig,
  onUnlocked,
  onLogout,
  onCancelSetup,
}: SecurityGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [secondFactor, setSecondFactor] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Setup state
  const [totpSecret] = useState(() => generateTotpBase32Secret());
  const [recoveryCodes] = useState(() => generateRecoveryCodes(6));
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Lockout countdown state
  const [lockoutRemainingSec, setLockoutRemainingSec] = useState<number>(() => {
    const st = readLockoutState();
    return st.lockedUntil > Date.now()
      ? Math.ceil((st.lockedUntil - Date.now()) / 1000)
      : 0;
  });

  useEffect(() => {
    if (mode !== 'setup') return;
    const uri = buildTotpOtpAuthUri(totpSecret);
    QRCode.toDataURL(uri, { width: 200, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [mode, totpSecret]);

  useEffect(() => {
    if (lockoutRemainingSec <= 0) return;
    const id = window.setInterval(() => {
      const st = readLockoutState();
      const rem =
        st.lockedUntil > Date.now()
          ? Math.ceil((st.lockedUntil - Date.now()) / 1000)
          : 0;
      setLockoutRemainingSec(rem);
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockoutRemainingSec]);

  const handleCopyRecovery = async () => {
    await navigator.clipboard.writeText(recoveryCodes.join('\n'));
    setCopiedRecovery(true);
    setTimeout(() => setCopiedRecovery(false), 2000);
  };

  const handleCopySecret = async () => {
    await navigator.clipboard.writeText(totpSecret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (password.length < 8) {
      setErrorMsg('主管理密碼至少需 8 個字元');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('兩次輸入的主管理密碼不一致');
      return;
    }

    setIsBusy(true);
    try {
      const validTotp = await verifyTotpCode(totpSecret, secondFactor);
      if (!validTotp) {
        setErrorMsg('6 位數驗證碼不正確，請確認手機已掃描上方 QR Code 並輸入最新動態碼');
        return;
      }

      const nextConfig = await createSecurityConfig(
        password,
        totpSecret,
        recoveryCodes
      );
      await onSaveConfig(nextConfig);
      resetAuthFailures();
      grantSecuritySession();
      onUnlocked();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '儲存安全設定失敗');
    } finally {
      setIsBusy(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setErrorMsg(null);

    const lockState = readLockoutState();
    if (lockState.lockedUntil > Date.now()) {
      setLockoutRemainingSec(
        Math.ceil((lockState.lockedUntil - Date.now()) / 1000)
      );
      return;
    }

    setIsBusy(true);
    try {
      const result = await verifySecurityCredentials(
        config,
        password,
        secondFactor
      );
      if (!result.ok) {
        const nextLock = recordAuthFailure();
        if (nextLock.lockedUntil > Date.now()) {
          setLockoutRemainingSec(
            Math.ceil((nextLock.lockedUntil - Date.now()) / 1000)
          );
          setErrorMsg('連續驗證失敗 5 次，已安全鎖定 15 分鐘');
        } else {
          const left = MAX_AUTH_FAILURES - nextLock.failures;
          setErrorMsg(`${result.error}（剩餘 ${left} 次嘗試機會）`);
        }
        return;
      }

      if (result.updatedConfig) {
        await onSaveConfig(result.updatedConfig);
      }

      resetAuthFailures();
      grantSecuritySession();
      onUnlocked();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '驗證過程發生錯誤');
    } finally {
      setIsBusy(false);
    }
  };

  if (mode === 'setup') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-100 p-4">
        <div className="w-full max-w-xl bg-white rounded-2xl border border-stone-200 shadow-sm p-7 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold tracking-wider text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                <ShieldCheck className="w-3.5 h-3.5" />
                安全鎖初始化設定
              </span>
              <h1 className="text-xl font-bold text-stone-900 mt-2">
                啟用雙重驗證保護（2FA）
              </h1>
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                採用 <strong>PBKDF2-SHA256 六十萬次雜湊 ＋ RFC 6238 手機 6 位數動態驗證碼</strong>。
                設定檔加密存放於你的 Google 雲端硬碟，本機與線上版共用同一組安全鎖。
              </p>
            </div>
            {onCancelSetup && (
              <button
                type="button"
                onClick={onCancelSetup}
                className="text-xs text-stone-500 hover:text-stone-800 cursor-pointer shrink-0"
              >
                取消返回
              </button>
            )}
          </div>

          <form onSubmit={handleSetupSubmit} className="space-y-4">
            {/* Step 1: Master Password */}
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                <KeyRound className="w-4 h-4 text-amber-700" />
                步驟 1：設定主管理密碼（至少 8 個字元）
              </div>
              <div className="flex gap-2">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="輸入主管理密碼..."
                  required
                  minLength={8}
                  className="flex-1 px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:border-amber-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs bg-white border border-stone-300 hover:bg-stone-100 text-stone-700 rounded-lg cursor-pointer shrink-0"
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      隱藏密碼
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      顯示密碼
                    </>
                  )}
                </button>
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次輸入主管理密碼確認..."
                required
                minLength={8}
                className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:border-amber-600"
              />
            </div>

            {/* Step 2: QR Code + Recovery Codes */}
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                <Smartphone className="w-4 h-4 text-amber-700" />
                步驟 2：使用手機 Authenticator App 掃描綁定
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-4">
                <div className="bg-white p-2.5 rounded-xl border border-stone-200 shrink-0">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="2FA 綁定 QR Code"
                      className="w-36 h-36"
                    />
                  ) : (
                    <div className="w-36 h-36 flex items-center justify-center text-xs text-stone-400">
                      產生 QR Code 中...
                    </div>
                  )}
                </div>

                <div className="flex-1 space-y-2.5 text-xs w-full">
                  <div>
                    <div className="text-stone-500 mb-1">
                      或手動輸入設定金鑰（Base32）：
                    </div>
                    <div className="flex items-center gap-1.5">
                      <code className="flex-1 px-2 py-1 bg-white border border-stone-200 rounded font-mono text-[11px] break-all">
                        {totpSecret}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopySecret()}
                        className="p-1.5 bg-white border border-stone-200 rounded hover:bg-stone-100 cursor-pointer"
                        title="複製金鑰"
                      >
                        {copiedSecret ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-stone-600" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-stone-600 font-medium">
                        單次緊急恢復碼（請複製妥善保存）：
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyRecovery()}
                        className="inline-flex items-center gap-1 text-amber-700 hover:underline font-medium cursor-pointer"
                      >
                        {copiedRecovery ? '已複製！' : '一鍵複製全部'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 bg-white border border-stone-200 rounded-lg p-2 font-mono text-[11px] text-stone-700">
                      {recoveryCodes.map((code) => (
                        <span key={code}>{code}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Step 3: Verify TOTP */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-stone-800">
                步驟 3：輸入手機顯示的 6 位數動態驗證碼完成綁定
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={secondFactor}
                onChange={(e) => setSecondFactor(e.target.value)}
                placeholder="輸入 6 位數驗證碼（例如 123456）"
                required
                className="w-full px-3 py-2 text-sm tracking-widest font-mono border border-stone-300 rounded-lg focus:outline-none focus:border-amber-600"
              />
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-800 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                切換 Google 帳號
              </button>

              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-stone-900 hover:bg-stone-800 disabled:bg-stone-400 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                {isBusy ? '加密運算並寫入雲端中...' : '完成設定並解鎖工作空間'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Unlock Gate Mode
  const isLockedOut = lockoutRemainingSec > 0;
  const lockMinutes = Math.floor(lockoutRemainingSec / 60);
  const lockSeconds = lockoutRemainingSec % 60;

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-100 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-sm p-8">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full">
          <Lock className="w-3.5 h-3.5" />
          雲端安全驗證閘門
        </span>

        <h1 className="text-xl font-bold text-stone-900 mt-3">
          PARA 個人工作空間
        </h1>

        <p className="text-xs text-stone-500 mt-2 leading-relaxed">
          登入受 <strong>PBKDF2-SHA256 六十萬次雜湊 ＋ RFC 6238 TOTP 六位數動態驗證碼</strong> 嚴謹保護。
          連續失敗 5 次鎖定 15 分鐘，單次憑證 2 小時自動失效。
        </p>

        {isLockedOut && (
          <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              連續嘗試失敗過多，安全閘門已鎖定。請於{' '}
              <strong>
                {lockMinutes} 分 {String(lockSeconds).padStart(2, '0')} 秒
              </strong>{' '}
              後再試。
            </span>
          </div>
        )}

        <form onSubmit={handleUnlockSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1.5">
              第一因素：主管理密碼
            </label>
            <div className="flex gap-2">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLockedOut || isBusy}
                placeholder="輸入主管理密碼..."
                required
                autoFocus
                className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 disabled:bg-stone-100"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs bg-stone-50 border border-stone-300 hover:bg-stone-100 text-stone-700 rounded-lg cursor-pointer shrink-0"
              >
                {showPassword ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    隱藏密碼
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    顯示密碼
                  </>
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1.5">
              第二因素：6 位數動態驗證碼（或單次緊急恢復碼）
            </label>
            <input
              type="text"
              value={secondFactor}
              onChange={(e) => setSecondFactor(e.target.value)}
              disabled={isLockedOut || isBusy}
              placeholder="6 位數驗證碼 或 XXXX-XXXX-XXXX"
              required
              className="w-full px-3 py-2 text-sm font-mono tracking-wider border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 disabled:bg-stone-100"
            />
          </div>

          {errorMsg && !isLockedOut && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={isLockedOut || isBusy}
            className="w-full flex items-center justify-center gap-2 bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white font-medium text-sm py-2.5 rounded-lg transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            {isBusy ? '安全驗證中（60 萬次雜湊運算）...' : '驗證身分並解鎖工作空間'}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 hover:text-stone-800 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            登出 Google 帳號
          </button>
          <span className="text-[11px] text-stone-400">
            本機與雲端共用同一安全鎖
          </span>
        </div>
      </div>
    </div>
  );
}
