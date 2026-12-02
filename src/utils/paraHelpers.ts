import type { ProjectPriority, ProjectStatus } from '../types/para';

export const PROJECT_STATUS_OPTIONS: {
  value: ProjectStatus;
  label: string;
  badgeClass: string;
}[] = [
  { value: 'planning', label: '規劃中', badgeClass: 'bg-sky-100 text-sky-800' },
  { value: 'active', label: '進行中', badgeClass: 'bg-emerald-100 text-emerald-800' },
  { value: 'blocked', label: '受阻卡關', badgeClass: 'bg-red-100 text-red-700' },
  { value: 'on_hold', label: '暫緩', badgeClass: 'bg-stone-200 text-stone-700' },
  { value: 'done', label: '已完成', badgeClass: 'bg-amber-100 text-amber-800' },
];

export const PROJECT_PRIORITY_OPTIONS: {
  value: ProjectPriority;
  label: string;
  badgeClass: string;
}[] = [
  { value: 'high', label: '高 (P0)', badgeClass: 'bg-red-100 text-red-700' },
  { value: 'medium', label: '中 (P1)', badgeClass: 'bg-amber-100 text-amber-800' },
  { value: 'low', label: '低 (P2)', badgeClass: 'bg-stone-100 text-stone-600' },
];

export function buildStandardProjectTemplateHtml(title: string): string {
  return (
    `<h1>${title}</h1>` +
    `<h2>🎯 專案目標與背景</h2><p>說明為什麼要做這個專案、想解決什麼問題。</p>` +
    `<h2>📦 具體交付成果</h2><ul><li>完成項目 1</li><li>完成項目 2</li></ul>` +
    `<h2>⚠️ 風險評估與可能阻礙</h2><p>記錄潛在卡關點與應對策略。</p>` +
    `<h2>📝 執行紀錄與復盤</h2><p><br></p>`
  );
}

export function getDeadlineCountdown(deadline?: string): {
  label: string;
  tone: 'neutral' | 'soon' | 'overdue';
} | null {
  if (!deadline) return null;
  const target = new Date(`${deadline}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays < 0) {
    return { label: `已逾期 ${Math.abs(diffDays)} 天`, tone: 'overdue' };
  }
  if (diffDays === 0) {
    return { label: '今天到期', tone: 'soon' };
  }
  if (diffDays <= 7) {
    return { label: `剩 ${diffDays} 天`, tone: 'soon' };
  }
  return { label: `剩 ${diffDays} 天`, tone: 'neutral' };
}

export function stripFileExtension(name: string): string {
  return name.replace(/\.(md|html?)$/i, '');
}

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  0: SpeechRecognitionAlternative;
  isFinal: boolean;
}

interface SpeechRecognitionEvent {
  results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}
