import { useMemo, useState } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import {
  ArrowDownUp,
  Calendar,
  Check,
  CheckSquare,
  Download,
  Filter,
  Kanban,
  Plus,
  Search,
  Table2,
  Trash2,
} from 'lucide-react';
import type {
  NotionColumnType,
  NotionTableColumn,
  NotionTableData,
  NotionTableRow,
} from '../types/para';
import {
  createBlankNotionTable,
  decodeNotionTablePayload,
  encodeNotionTablePayload,
} from '../utils/notionTablePresets';

const STATUS_CYCLE = ['未開始', '準備中', 'DONE'] as const;

function getStatusBadgeClass(val: string): string {
  const upper = val.trim().toUpperCase();
  if (upper === 'DONE' || upper === '已完成') {
    return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  }
  if (upper === '準備中' || upper === '進行中') {
    return 'bg-amber-100 text-amber-900 border-amber-200';
  }
  return 'bg-stone-100 text-stone-600 border-stone-200';
}

interface NotionDataTableCardProps {
  data: NotionTableData;
  onChange?: (next: NotionTableData) => void;
  onDeleteBlock?: () => void;
  readOnly?: boolean;
}

export function NotionDataTableCard({
  data,
  onChange,
  onDeleteBlock,
  readOnly = false,
}: NotionDataTableCardProps) {
  const [viewMode, setViewMode] = useState<'table' | 'board' | 'schedule'>('table');
  const [sortDir, setSortDir] = useState<'asc' | 'desc' | 'none'>('asc');
  const [doneFilter, setDoneFilter] = useState<'all' | 'undone' | 'done'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddingCol, setIsAddingCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState<NotionColumnType>('text');

  const dateCol = useMemo(
    () => data.columns.find((c) => c.type === 'date'),
    [data.columns]
  );
  const checkCol = useMemo(
    () => data.columns.find((c) => c.type === 'checkbox'),
    [data.columns]
  );
  const statusCol = useMemo(
    () => data.columns.find((c) => c.type === 'status'),
    [data.columns]
  );
  const titleCol = data.columns[0];

  const emitChange = (next: NotionTableData) => {
    if (readOnly || !onChange) return;
    onChange({
      ...next,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
  };

  const filteredRows = useMemo(() => {
    let list = [...data.rows];
    if (checkCol && doneFilter !== 'all') {
      list = list.filter((r) => {
        const checked = Boolean(r.cells[checkCol.id]);
        return doneFilter === 'done' ? checked : !checked;
      });
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((r) =>
        Object.values(r.cells).some((v) =>
          String(v ?? '')
            .toLowerCase()
            .includes(q)
        )
      );
    }
    if (dateCol && sortDir !== 'none') {
      list.sort((a, b) => {
        const da = String(a.cells[dateCol.id] || '9999-12-31');
        const db = String(b.cells[dateCol.id] || '9999-12-31');
        return sortDir === 'asc' ? da.localeCompare(db) : db.localeCompare(da);
      });
    }
    return list;
  }, [data.rows, checkCol, doneFilter, searchQuery, dateCol, sortDir]);

  const handleUpdateCell = (
    rowId: string,
    colId: string,
    value: string | number | boolean
  ) => {
    emitChange({
      ...data,
      rows: data.rows.map((r) =>
        r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r
      ),
    });
  };

  const handleAddRow = () => {
    const emptyCells: Record<string, string | number | boolean> = {};
    for (const c of data.columns) {
      emptyCells[c.id] =
        c.type === 'checkbox'
          ? false
          : c.type === 'status'
          ? '未開始'
          : c.type === 'date'
          ? new Date().toISOString().slice(0, 10)
          : '';
    }
    if (titleCol) emptyCells[titleCol.id] = '新項目';
    const newRow: NotionTableRow = {
      id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      cells: emptyCells,
    };
    emitChange({ ...data, rows: [...data.rows, newRow] });
  };

  const handleDeleteRow = (rowId: string) => {
    emitChange({
      ...data,
      rows: data.rows.filter((r) => r.id !== rowId),
    });
  };

  const handleAddColumn = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newColName.trim();
    if (!trimmed) return;
    const newCol: NotionTableColumn = {
      id: `col_${Date.now()}`,
      name: trimmed,
      type: newColType,
    };
    emitChange({
      ...data,
      columns: [...data.columns, newCol],
    });
    setNewColName('');
    setNewColType('text');
    setIsAddingCol(false);
  };

  const handleExportCsv = () => {
    const header = data.columns
      .map((c) => `"${c.name.replace(/"/g, '""')}"`)
      .join(',');
    const lines = filteredRows.map((r) =>
      data.columns
        .map((c) => {
          const val = r.cells[c.id];
          const str =
            c.type === 'checkbox' ? (val ? '已完成' : '未完成') : String(val ?? '');
          return `"${str.replace(/"/g, '""')}"`;
        })
        .join(',')
    );
    const bom = '\uFEFF';
    const blob = new Blob([bom + [header, ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.title.replace(/[\\/:*?"<>|]/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      contentEditable={false}
      className="my-4 rounded-2xl border border-[#E6E2DA] bg-white shadow-2xs overflow-hidden select-none text-stone-800"
    >
      {/* Header */}
      <div className="px-4 py-3 bg-[#FAF9F6] border-b border-[#E6E2DA] space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            {readOnly ? (
              <h3 className="text-sm font-bold text-stone-900">{data.title}</h3>
            ) : (
              <input
                type="text"
                value={data.title}
                onChange={(e) => emitChange({ ...data, title: e.target.value })}
                className="w-full text-sm font-bold text-stone-900 bg-transparent border-b border-transparent focus:border-stone-400 focus:outline-none"
              />
            )}
            {readOnly ? (
              data.description && (
                <p className="text-xs text-stone-500">{data.description}</p>
              )
            ) : (
              <input
                type="text"
                value={data.description || ''}
                onChange={(e) =>
                  emitChange({ ...data, description: e.target.value })
                }
                placeholder="新增資料表說明或備註規則..."
                className="w-full text-xs text-stone-500 bg-transparent border-b border-transparent focus:border-stone-300 focus:outline-none"
              />
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-stone-200 bg-white hover:bg-stone-50 text-[11px] text-stone-600 cursor-pointer"
              title="匯出 CSV"
            >
              <Download className="w-3 h-3" />
              CSV
            </button>
            {!readOnly && onDeleteBlock && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`確定移除資料表「${data.title}」嗎？`)) {
                    onDeleteBlock();
                  }
                }}
                className="p-1 rounded-md text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                title="移除資料表"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* View Tabs & Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1 bg-[#EFECE6] p-0.5 rounded-lg text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                viewMode === 'table'
                  ? 'bg-white text-stone-900 shadow-2xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Table2 className="w-3 h-3" />
              表格
            </button>
            {statusCol && (
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  viewMode === 'board'
                    ? 'bg-white text-stone-900 shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Kanban className="w-3 h-3" />
                看板
              </button>
            )}
            {dateCol && (
              <button
                type="button"
                onClick={() => setViewMode('schedule')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  viewMode === 'schedule'
                    ? 'bg-white text-stone-900 shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Calendar className="w-3 h-3" />
                時程
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {dateCol && (
              <button
                type="button"
                onClick={() =>
                  setSortDir((prev) =>
                    prev === 'asc' ? 'desc' : prev === 'desc' ? 'none' : 'asc'
                  )
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer ${
                  sortDir !== 'none'
                    ? 'bg-[#EFECE6] border-stone-300 text-stone-800 font-medium'
                    : 'bg-white border-stone-200 text-stone-600'
                }`}
              >
                <ArrowDownUp className="w-3 h-3" />
                {dateCol.name}
                {sortDir === 'asc' ? ' ↑' : sortDir === 'desc' ? ' ↓' : ''}
              </button>
            )}

            {checkCol && (
              <button
                type="button"
                onClick={() =>
                  setDoneFilter((prev) =>
                    prev === 'all' ? 'undone' : prev === 'undone' ? 'done' : 'all'
                  )
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer ${
                  doneFilter !== 'all'
                    ? 'bg-[#EFECE6] border-stone-300 text-stone-800 font-medium'
                    : 'bg-white border-stone-200 text-stone-600'
                }`}
              >
                <Filter className="w-3 h-3" />
                {doneFilter === 'all'
                  ? '檢核：全部'
                  : doneFilter === 'undone'
                  ? '檢核：未勾選'
                  : '檢核：已完成'}
              </button>
            )}

            <div className="relative">
              <Search className="w-3 h-3 text-stone-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="篩選..."
                className="pl-6 pr-2 py-1 w-24 sm:w-32 bg-white border border-stone-200 rounded-md text-[11px] focus:outline-none focus:border-stone-400"
              />
            </div>

            {!readOnly && (
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-stone-800 hover:bg-stone-700 text-white font-medium cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                新建
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      {viewMode === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#FAF9F6] border-b border-[#E6E2DA] text-stone-500">
                {data.columns.map((col) => (
                  <th
                    key={col.id}
                    className="px-3 py-2 text-left font-medium whitespace-nowrap border-r border-stone-100 last:border-r-0"
                  >
                    {col.name}
                  </th>
                ))}
                {!readOnly && (
                  <th className="px-2 py-2 w-14 text-center font-medium">
                    <button
                      type="button"
                      onClick={() => setIsAddingCol((p) => !p)}
                      className="p-0.5 rounded hover:bg-stone-200 text-stone-500 cursor-pointer"
                      title="新增欄位"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={data.columns.length + (readOnly ? 0 : 1)}
                    className="px-4 py-6 text-center text-stone-400"
                  >
                    無符合條件的資料列
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#FAF9F6]/70 group">
                    {data.columns.map((col) => {
                      const val = row.cells[col.id];
                      return (
                        <td
                          key={col.id}
                          className="px-3 py-2 border-r border-stone-100 last:border-r-0 align-middle"
                        >
                          {col.type === 'checkbox' ? (
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() =>
                                handleUpdateCell(row.id, col.id, !Boolean(val))
                              }
                              className={`inline-flex items-center justify-center w-4 h-4 rounded border transition-colors ${
                                Boolean(val)
                                  ? 'bg-stone-800 border-stone-800 text-white'
                                  : 'bg-white border-stone-300'
                              } ${readOnly ? '' : 'cursor-pointer'}`}
                            >
                              {Boolean(val) ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <CheckSquare className="w-3 h-3 opacity-0" />
                              )}
                            </button>
                          ) : col.type === 'status' ? (
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => {
                                const curr = String(val || '未開始');
                                const idx = STATUS_CYCLE.indexOf(
                                  curr as (typeof STATUS_CYCLE)[number]
                                );
                                const next =
                                  STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
                                handleUpdateCell(row.id, col.id, next);
                              }}
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${getStatusBadgeClass(
                                String(val || '未開始')
                              )} ${readOnly ? '' : 'cursor-pointer hover:opacity-80'}`}
                            >
                              {String(val || '未開始')}
                            </button>
                          ) : col.type === 'date' ? (
                            readOnly ? (
                              <span className="whitespace-nowrap text-stone-700">
                                {String(val || '')}
                              </span>
                            ) : (
                              <input
                                type="date"
                                value={String(val || '')}
                                onChange={(e) =>
                                  handleUpdateCell(row.id, col.id, e.target.value)
                                }
                                className="bg-transparent text-xs text-stone-700 focus:outline-none focus:bg-stone-50 rounded px-1"
                              />
                            )
                          ) : col.type === 'number' ? (
                            readOnly ? (
                              <span className="font-mono text-stone-700">
                                {val === '' || val === undefined ? '' : String(val)}
                              </span>
                            ) : (
                              <input
                                type="number"
                                value={val === '' || val === undefined ? '' : String(val)}
                                onChange={(e) =>
                                  handleUpdateCell(
                                    row.id,
                                    col.id,
                                    e.target.value === '' ? '' : Number(e.target.value)
                                  )
                                }
                                className="w-16 bg-transparent font-mono text-xs text-stone-800 focus:outline-none focus:bg-stone-50 rounded px-1"
                              />
                            )
                          ) : readOnly ? (
                            <span className="text-stone-800">
                              {String(val ?? '')}
                            </span>
                          ) : (
                            <input
                              type="text"
                              value={String(val ?? '')}
                              onChange={(e) =>
                                handleUpdateCell(row.id, col.id, e.target.value)
                              }
                              className="w-full min-w-[110px] bg-transparent text-xs text-stone-800 focus:outline-none focus:bg-stone-50 rounded px-1"
                            />
                          )}
                        </td>
                      );
                    })}
                    {!readOnly && (
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row.id)}
                          className="p-1 text-stone-300 hover:text-red-600 opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity"
                          title="刪除此列"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
            {/* 數字欄位加總列 */}
            {data.columns.some((c) => c.type === 'number') && (
              <tfoot>
                <tr className="bg-[#FAF9F6] border-t border-[#E6E2DA] text-[11px] text-stone-500">
                  {data.columns.map((col, idx) => {
                    if (col.type !== 'number') {
                      return (
                        <td key={col.id} className="px-3 py-1.5">
                          {idx === 0 ? `共 ${filteredRows.length} 筆` : ''}
                        </td>
                      );
                    }
                    const sum = filteredRows.reduce((acc, r) => {
                      const n = Number(r.cells[col.id]);
                      return Number.isFinite(n) ? acc + n : acc;
                    }, 0);
                    return (
                      <td
                        key={col.id}
                        className="px-3 py-1.5 font-mono font-semibold text-stone-700"
                      >
                        加總 {sum}
                      </td>
                    );
                  })}
                  {!readOnly && <td />}
                </tr>
              </tfoot>
            )}
          </table>

          {!readOnly && isAddingCol && (
            <form
              onSubmit={handleAddColumn}
              className="px-3 py-2 bg-[#FAF9F6] border-t border-[#E6E2DA] flex flex-wrap items-center gap-2 text-xs"
            >
              <input
                type="text"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="新欄位名稱..."
                autoFocus
                className="px-2 py-1 bg-white border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-400"
              />
              <select
                value={newColType}
                onChange={(e) => setNewColType(e.target.value as NotionColumnType)}
                className="px-2 py-1 bg-white border border-stone-200 rounded text-xs"
              >
                <option value="text">文字</option>
                <option value="date">日期</option>
                <option value="checkbox">核取方塊</option>
                <option value="number">數字</option>
                <option value="status">狀態標籤</option>
              </select>
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-stone-800 text-white font-medium cursor-pointer"
              >
                新增欄位
              </button>
              <button
                type="button"
                onClick={() => setIsAddingCol(false)}
                className="px-2 py-1 text-stone-500 hover:text-stone-800 cursor-pointer"
              >
                取消
              </button>
            </form>
          )}
        </div>
      )}

      {viewMode === 'board' && statusCol && (
        <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#FAF9F6]/60">
          {STATUS_CYCLE.map((status) => {
            const colRows = filteredRows.filter(
              (r) => String(r.cells[statusCol.id] || '未開始') === status
            );
            return (
              <div
                key={status}
                className="rounded-xl border border-[#E6E2DA] bg-white p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${getStatusBadgeClass(
                      status
                    )}`}
                  >
                    {status}
                  </span>
                  <span className="text-[11px] text-stone-400">
                    {colRows.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {colRows.map((row) => (
                    <div
                      key={row.id}
                      className="p-2 rounded-lg border border-stone-200/80 bg-[#FAF9F6] text-xs space-y-1"
                    >
                      <div className="font-medium text-stone-800">
                        {titleCol ? String(row.cells[titleCol.id] || '') : ''}
                      </div>
                      {dateCol && row.cells[dateCol.id] && (
                        <div className="text-[11px] text-stone-500">
                          {String(row.cells[dateCol.id])}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'schedule' && dateCol && (
        <div className="p-4 divide-y divide-stone-100">
          {filteredRows.map((row) => (
            <div
              key={row.id}
              className="py-2 flex items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#EFECE6] text-stone-700 shrink-0">
                  {String(row.cells[dateCol.id] || '未排期')}
                </span>
                <span className="font-medium text-stone-800 truncate">
                  {titleCol ? String(row.cells[titleCol.id] || '') : ''}
                </span>
              </div>
              {statusCol && (
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-medium shrink-0 ${getStatusBadgeClass(
                    String(row.cells[statusCol.id] || '未開始')
                  )}`}
                >
                  {String(row.cells[statusCol.id] || '未開始')}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** TipTap NodeView 包裝層 */
export function NotionDataTableNodeView({
  node,
  updateAttributes,
  deleteNode,
  editor,
}: NodeViewProps) {
  const payloadStr = (node.attrs.payload as string) || '';
  const data = useMemo(
    () => decodeNotionTablePayload(payloadStr) ?? createBlankNotionTable(),
    [payloadStr]
  );
  const readOnly = !editor.isEditable;

  return (
    <NodeViewWrapper>
      <NotionDataTableCard
        data={data}
        readOnly={readOnly}
        onChange={(next) => {
          updateAttributes({
            tableId: next.id,
            payload: encodeNotionTablePayload(next),
          });
        }}
        onDeleteBlock={deleteNode}
      />
    </NodeViewWrapper>
  );
}
