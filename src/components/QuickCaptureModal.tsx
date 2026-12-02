import { useEffect, useRef, useState } from 'react';
import { FilePlus, Mic, MicOff, Search, X } from 'lucide-react';
import { PARA_BUCKETS, type ParaDriveFile } from '../types/para';
import { getSpeechRecognitionCtor } from '../utils/paraHelpers';

interface QuickCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  files: ParaDriveFile[];
  onSelectFile: (file: ParaDriveFile) => void;
  onQuickCreateInbox: (title: string) => Promise<void>;
}

export function QuickCaptureModal({
  isOpen,
  onClose,
  files,
  onSelectFile,
  onQuickCreateInbox,
}: QuickCaptureModalProps) {
  const [query, setQuery] = useState('');
  const [includeArchives, setIncludeArchives] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const hasSpeechSupport = Boolean(getSpeechRecognitionCtor());

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
    }
  }, [isOpen]);

  const toggleVoiceCapture = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = 'zh-TW';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let transcript = '';
      for (let i = 0; i < e.results.length; i++) {
        transcript += e.results[i][0].transcript;
      }
      setQuery(transcript);
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);

    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  if (!isOpen) return null;

  const trimmed = query.trim();
  const filtered = files
    .filter((f) => (includeArchives ? true : f.bucket !== 'archives'))
    .filter((f) =>
      trimmed ? f.name.toLowerCase().includes(trimmed.toLowerCase()) : true
    )
    .slice(0, 10);

  const handleCreate = async () => {
    if (!trimmed || isCreating) return;
    setIsCreating(true);
    try {
      await onQuickCreateInbox(trimmed);
      onClose();
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-[1px] flex items-start justify-center pt-[15vh] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-xl border border-stone-200 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-stone-200">
          <Search className="w-4 h-4 text-stone-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && trimmed && filtered.length === 0) {
                void handleCreate();
              }
            }}
            placeholder="搜尋筆記標題，或輸入/語音速記快速存入收集箱..."
            className="w-full text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none"
          />
          {hasSpeechSupport && (
            <button
              type="button"
              onClick={toggleVoiceCapture}
              className={`p-1.5 rounded-lg cursor-pointer shrink-0 ${
                isListening
                  ? 'bg-red-100 text-red-600 animate-pulse'
                  : 'text-stone-400 hover:text-amber-700 hover:bg-stone-100'
              }`}
              title={isListening ? '停止語音速記' : '語音速記（繁體中文）'}
            >
              {isListening ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
          )}
          <button
            onClick={onClose}
            className="text-stone-400 hover:text-stone-600 p-1 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {trimmed && (
          <button
            onClick={() => void handleCreate()}
            disabled={isCreating}
            className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-sm bg-amber-50/70 hover:bg-amber-100/70 text-amber-900 border-b border-amber-200/60 transition-colors cursor-pointer"
          >
            <FilePlus className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              {isCreating ? '建立中...' : `快速存入收集箱：「${trimmed}」`}
            </span>
          </button>
        )}

        <div className="max-h-72 overflow-y-auto divide-y divide-stone-100">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-stone-400">
              找不到符合的筆記{trimmed ? '，按 Enter 可直接建立至收集箱' : ''}
            </div>
          ) : (
            filtered.map((file) => {
              const bucketLabel =
                PARA_BUCKETS.find((b) => b.key === file.bucket)?.label ??
                file.bucket;
              return (
                <button
                  key={file.id}
                  onClick={() => {
                    onSelectFile(file);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-stone-50 transition-colors cursor-pointer"
                >
                  <span className="text-sm text-stone-800 truncate pr-3">
                    {file.name.replace(/\.(md|html?)$/i, '')}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 shrink-0">
                    {bucketLabel}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 bg-stone-50 border-t border-stone-200 text-[11px] text-stone-500">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeArchives}
              onChange={(e) => setIncludeArchives(e.target.checked)}
              className="rounded border-stone-300"
            />
            包含封存區
          </label>
          <span>按 Esc 關閉</span>
        </div>
      </div>
    </div>
  );
}
