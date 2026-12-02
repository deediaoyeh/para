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
