import { useState } from 'react';
import {
  Check,
  GripVertical,
  Pencil,
  Pin,
  Plus,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { MemoCardColor, ProjectMemoCard } from '../types/para';

interface ProjectMemoCardsProps {
  memos: ProjectMemoCard[];
  onChangeMemos: (next: ProjectMemoCard[]) => void;
  readOnlyPinnedOnly?: boolean;
}

const MEMO_COLORS: {
  key: MemoCardColor;
  label: string;
  cardClass: string;
  dotClass: string;
}[] = [
  {
    key: 'amber',
    label: '暖黃',
    cardClass: 'bg-amber-50 border-amber-200 text-amber-950',
    dotClass: 'bg-amber-400',
  },
  {
    key: 'sky',
    label: '天藍',
    cardClass: 'bg-sky-50 border-sky-200 text-sky-950',
    dotClass: 'bg-sky-400',
  },
  {
    key: 'emerald',
    label: '薄荷',
    cardClass: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    dotClass: 'bg-emerald-400',
  },
  {
    key: 'rose',
    label: '玫瑰',
    cardClass: 'bg-rose-50 border-rose-200 text-rose-950',
    dotClass: 'bg-rose-400',
  },
  {
    key: 'stone',
    label: '石板',
    cardClass: 'bg-stone-100 border-stone-300 text-stone-800',
    dotClass: 'bg-stone-400',
  },
];

function getColorStyle(color: MemoCardColor) {
  return MEMO_COLORS.find((c) => c.key === color) ?? MEMO_COLORS[0];
}

export function ProjectMemoCards({
  memos,
  onChangeMemos,
  readOnlyPinnedOnly = false,
}: ProjectMemoCardsProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [newText, setNewText] = useState('');
  const [newColor, setNewColor] = useState<MemoCardColor>('amber');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editColor, setEditColor] = useState<MemoCardColor>('amber');

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  // 釘選的小卡排最前面
  const sortedMemos = [...memos].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
  );

  const visibleMemos = readOnlyPinnedOnly
    ? sortedMemos.filter((m) => m.pinned)
    : sortedMemos;

  if (readOnlyPinnedOnly && visibleMemos.length === 0) {
    return null;
  }

  const handleAdd = () => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    const item: ProjectMemoCard = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: trimmed,
      color: newColor,
      pinned: false,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    onChangeMemos([item, ...memos]);
    setNewText('');
    setNewColor('amber');
    setIsAdding(false);
  };

  const handleTogglePin = (id: string) => {
    onChangeMemos(
      memos.map((m) => (m.id === id ? { ...m, pinned: !m.pinned } : m))
    );
  };

  const handleDelete = (id: string) => {
    onChangeMemos(memos.filter((m) => m.id !== id));
  };

  const handleStartEdit = (memo: ProjectMemoCard) => {
    setEditingId(memo.id);
    setEditText(memo.text);
    setEditColor(memo.color);
  };

  const handleSaveEdit = (id: string) => {
    const trimmed = editText.trim();
    if (!trimmed) return;
    onChangeMemos(
      memos.map((m) =>
        m.id === id
          ? {
              ...m,
              text: trimmed,
              color: editColor,
              updatedAt: new Date().toISOString().slice(0, 10),
            }
          : m
      )
    );
    setEditingId(null);
  };

  const handleDropReorder = (targetId: string) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const list = [...sortedMemos];
    const fromIdx = list.findIndex((m) => m.id === draggedId);
    const toIdx = list.findIndex((m) => m.id === targetId);
    if (fromIdx === -1 || toIdx === -1) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const targetPinned = Boolean(list[toIdx].pinned);
    const [moved] = list.splice(fromIdx, 1);
    const updatedMoved: ProjectMemoCard = {
      ...moved,
      pinned: targetPinned,
    };
    list.splice(toIdx, 0, updatedMoved);
    onChangeMemos(list);
    setDraggedId(null);
    setDragOverId(null);
  };

  return (
    <div className="space-y-2">
      {!readOnlyPinnedOnly && (
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-stone-700">
            <StickyNote className="w-3.5 h-3.5 text-amber-700" />
            備忘小卡片（{memos.length}）
          </span>
          {!isAdding && (
            <button
              type="button"
              onClick={() => setIsAdding(true)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 hover:underline cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              新增備忘小卡
            </button>
          )}
        </div>
      )}

      {!readOnlyPinnedOnly && isAdding && (
        <div className="p-2.5 rounded-xl bg-white border border-amber-300 shadow-2xs space-y-2 text-xs">
          <textarea
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            placeholder="寫下臨時備忘、靈感提醒、聯絡窗口或關鍵資訊..."
            rows={2}
            autoFocus
            className="w-full px-2.5 py-1.5 text-xs border border-stone-200 rounded-lg focus:outline-none focus:border-amber-600 resize-none"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {MEMO_COLORS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setNewColor(c.key)}
                  className={`w-4 h-4 rounded-full ${c.dotClass} cursor-pointer ${
                    newColor === c.key ? 'ring-2 ring-offset-1 ring-stone-800' : ''
                  }`}
                  title={c.label}
                />
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsAdding(false);
                  setNewText('');
                }}
                className="px-2 py-1 text-stone-500 hover:text-stone-800 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!newText.trim()}
                onClick={handleAdd}
                className="px-2.5 py-1 bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white rounded-md font-medium cursor-pointer"
              >
                貼上小卡
              </button>
            </div>
          </div>
        </div>
      )}

      {visibleMemos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {visibleMemos.map((memo) => {
            const style = getColorStyle(memo.color);
            const isEditing = !readOnlyPinnedOnly && editingId === memo.id;

            if (isEditing) {
              return (
                <div
                  key={memo.id}
                  className={`p-2.5 rounded-xl border space-y-2 text-xs ${getColorStyle(editColor).cardClass}`}
                >
                  <textarea
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    rows={2}
                    autoFocus
                    className="w-full px-2 py-1 text-xs bg-white/90 border border-stone-300 rounded-md focus:outline-none resize-none"
                  />
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      {MEMO_COLORS.map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => setEditColor(c.key)}
                          className={`w-3.5 h-3.5 rounded-full ${c.dotClass} cursor-pointer ${
                            editColor === c.key
                              ? 'ring-2 ring-offset-1 ring-stone-800'
                              : ''
                          }`}
                          title={c.label}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(memo.id)}
                        className="p-1 bg-stone-900 text-white rounded cursor-pointer"
                        title="儲存"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1 text-stone-500 hover:text-stone-800 rounded cursor-pointer"
                        title="取消"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={memo.id}
                draggable={!readOnlyPinnedOnly}
                onDragStart={(e) => {
                  if (readOnlyPinnedOnly) return;
                  setDraggedId(memo.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', memo.id);
                }}
                onDragOver={(e) => {
                  if (readOnlyPinnedOnly || !draggedId || draggedId === memo.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverId !== memo.id) {
                    setDragOverId(memo.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverId === memo.id) {
                    setDragOverId(null);
                  }
                }}
                onDrop={(e) => {
                  if (readOnlyPinnedOnly) return;
                  e.preventDefault();
                  handleDropReorder(memo.id);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                className={`group p-2.5 rounded-xl border shadow-2xs flex flex-col justify-between gap-1.5 text-xs transition-all ${style.cardClass} ${
                  !readOnlyPinnedOnly ? 'cursor-grab active:cursor-grabbing' : ''
                } ${draggedId === memo.id ? 'opacity-45 scale-[0.98]' : ''} ${
                  dragOverId === memo.id
                    ? 'ring-2 ring-amber-500 ring-offset-1'
                    : ''
                }`}
              >
                <div className="whitespace-pre-wrap break-words leading-relaxed">
                  {memo.pinned && (
                    <Pin className="w-3 h-3 inline-block mr-1 text-amber-700 fill-amber-600" />
                  )}
                  {memo.text}
                </div>

                {!readOnlyPinnedOnly && (
                  <div className="flex items-center justify-between pt-1 border-t border-black/5 text-[10px] opacity-80">
                    <span className="inline-flex items-center gap-1">
                      <GripVertical className="w-3 h-3 opacity-40 group-hover:opacity-90" />
                      {memo.updatedAt}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleTogglePin(memo.id)}
                        className={`p-0.5 rounded hover:bg-black/5 cursor-pointer ${
                          memo.pinned ? 'text-amber-800' : 'text-stone-500'
                        }`}
                        title={memo.pinned ? '取消釘選' : '釘選置頂（閱讀模式亦可見）'}
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartEdit(memo)}
                        className="p-0.5 rounded hover:bg-black/5 text-stone-600 cursor-pointer"
                        title="編輯小卡"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(memo.id)}
                        className="p-0.5 rounded hover:bg-red-100 text-stone-500 hover:text-red-700 cursor-pointer"
                        title="刪除小卡"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
