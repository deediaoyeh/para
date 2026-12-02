import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CalendarCheck,
  CheckCircle2,
  Compass,
  FolderKanban,
  Inbox,
  RefreshCw,
} from 'lucide-react';
import type { ParaDriveFile, ParaNoteMeta } from '../types/para';
import { getDeadlineCountdown, stripFileExtension } from '../utils/paraHelpers';

interface ReviewViewProps {
  files: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  isLoadingMeta: boolean;
  onRefreshMeta: () => Promise<void>;
  onOpenFile: (file: ParaDriveFile) => void;
  onGoToInbox: () => void;
  onArchiveProject: (file: ParaDriveFile) => Promise<void>;
  onMarkAreaReviewed: (file: ParaDriveFile) => Promise<void>;
}

export function ReviewView({
  files,
  metaMap,
  isLoadingMeta,
  onRefreshMeta,
  onOpenFile,
  onGoToInbox,
  onArchiveProject,
  onMarkAreaReviewed,
}: ReviewViewProps) {
  const [tab, setTab] = useState<'weekly' | 'monthly'>('weekly');

  const inboxFiles = files.filter((f) => f.bucket === 'inbox');
  const projectFiles = files.filter((f) => f.bucket === 'projects');
  const areaFiles = files.filter((f) => f.bucket === 'areas');

  const staleThresholdMs = 14 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();

  const urgentProjects = projectFiles.filter((f) => {
    const countdown = getDeadlineCountdown(metaMap[f.id]?.deadline);
    return countdown && (countdown.tone === 'overdue' || countdown.tone === 'soon');
  });

  const staleProjects = projectFiles.filter((f) => {
    if (!f.modifiedTime) return false;
    return nowMs - new Date(f.modifiedTime).getTime() > staleThresholdMs;
  });

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-stone-50/50 overflow-y-auto">
      <div className="px-6 py-5 bg-white border-b border-stone-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
            🔄 PARA 覆盤機制
          </span>
          <h1 className="text-lg font-bold text-stone-900 mt-1.5">
            {tab === 'weekly' ? '每週覆盤（Weekly Review）' : '每月領域檢視（Monthly Review）'}
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            {tab === 'weekly'
              ? '清空收集箱、檢視專案死線與停滯項目，維持系統高行動力。'
              : '定期檢視長期責任領域（Areas），確認生活與工作標準是否維持並衍生新專案。'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex border border-stone-200 rounded-lg overflow-hidden bg-stone-50">
            <button
              type="button"
              onClick={() => setTab('weekly')}
              className={`px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                tab === 'weekly'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-100'
              }`}
            >
              週檢視
            </button>
            <button
              type="button"
              onClick={() => setTab('monthly')}
              className={`px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                tab === 'monthly'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-100'
              }`}
            >
              月檢視
            </button>
          </div>

          <button
            type="button"
            onClick={() => void onRefreshMeta()}
            disabled={isLoadingMeta}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-white border border-stone-200 hover:border-amber-500 text-stone-700 rounded-lg disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMeta ? 'animate-spin' : ''}`} />
            {isLoadingMeta ? '掃描中...' : '重新掃描屬性'}
          </button>
        </div>
      </div>

      <div className="p-6 max-w-4xl w-full mx-auto space-y-6">
        {tab === 'weekly' ? (
          <>
            {/* Step 1: Inbox Zero Check */}
            <section className="bg-white border border-stone-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                      inboxFiles.length === 0
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {inboxFiles.length === 0 ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <Inbox className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-stone-900">
                      步驟 1：清空收集箱（Inbox Zero）
                    </h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {inboxFiles.length === 0
                        ? '太棒了！收集箱已完全清空，所有資訊皆已完成分流。'
                        : `目前尚有 ${inboxFiles.length} 筆項目等待依「行動性」分流至專案、領域或資源。`}
                    </p>
                  </div>
                </div>
                {inboxFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={onGoToInbox}
                    className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium rounded-lg cursor-pointer shrink-0"
                  >
                    前往分流 ({inboxFiles.length})
                  </button>
                )}
              </div>
            </section>

            {/* Step 2: Urgent / Overdue Projects */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                <h2 className="text-sm font-bold text-stone-900">
                  步驟 2：7 天內到期與逾期專案（{urgentProjects.length}）
                </h2>
              </div>

              {urgentProjects.length === 0 ? (
                <p className="text-xs text-stone-400 py-2">
                  目前沒有即將到期或逾期的專案。
                </p>
              ) : (
                <div className="divide-y divide-stone-100 border border-stone-200 rounded-lg">
                  {urgentProjects.map((file) => {
                    const meta = metaMap[file.id] ?? {};
                    const countdown = getDeadlineCountdown(meta.deadline);
                    return (
                      <div
                        key={file.id}
                        className="p-3 flex items-center justify-between gap-3 hover:bg-stone-50"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenFile(file)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-stone-900 truncate">
                            {stripFileExtension(file.name)}
                          </div>
                          <div className="text-[11px] text-stone-500 mt-0.5 flex flex-wrap gap-2">
                            {meta.deliverable && (
                              <span>交付：{meta.deliverable}</span>
                            )}
                            {meta.area && <span>領域：{meta.area}</span>}
                          </div>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          {countdown && (
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                                countdown.tone === 'overdue'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {countdown.label}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void onArchiveProject(file)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border border-stone-200 hover:bg-stone-100 text-stone-700 rounded-md cursor-pointer"
                            title="專案已結案，移至封存區"
                          >
                            <Archive className="w-3 h-3" />
                            結案封存
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Step 3: Stale Projects (>14 days untouched) */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-stone-600" />
                <h2 className="text-sm font-bold text-stone-900">
                  步驟 3：超過 14 天未更新專案（{staleProjects.length}）
                </h2>
              </div>
              {staleProjects.length === 0 ? (
                <p className="text-xs text-stone-400 py-2">
                  所有進行中專案近期皆有推進。
                </p>
              ) : (
                <div className="divide-y divide-stone-100 border border-stone-200 rounded-lg">
                  {staleProjects.map((file) => (
                    <div
                      key={file.id}
                      className="p-3 flex items-center justify-between gap-3 hover:bg-stone-50"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenFile(file)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="text-xs font-semibold text-stone-900 truncate">
                          {stripFileExtension(file.name)}
                        </div>
                        <div className="text-[11px] text-stone-400 mt-0.5">
                          最後更新：
                          {file.modifiedTime
                            ? new Date(file.modifiedTime).toLocaleDateString('zh-TW')
                            : '未知'}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onArchiveProject(file)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border border-stone-200 hover:bg-stone-100 text-stone-700 rounded-md cursor-pointer shrink-0"
                      >
                        <Archive className="w-3 h-3" />
                        移至封存
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : (
          /* Monthly Review: Areas */
          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-amber-700" />
              <h2 className="text-sm font-bold text-stone-900">
                長期責任領域檢視（共 {areaFiles.length} 個領域）
              </h2>
            </div>

            {areaFiles.length === 0 ? (
              <p className="text-xs text-stone-400 py-4 text-center">
                尚無任何領域筆記，可先於左側「2. 領域」建立長期關注範疇（如：健康、財務、職涯）。
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {areaFiles.map((areaFile) => {
                  const areaTitle = stripFileExtension(areaFile.name);
                  const meta = metaMap[areaFile.id] ?? {};
                  const linkedProjects = projectFiles.filter(
                    (p) => metaMap[p.id]?.area === areaTitle
                  );
                  const reviewedToday = meta.lastReviewedAt === todayStr;

                  return (
                    <div
                      key={areaFile.id}
                      className="border border-stone-200 rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-stone-300"
                    >
                      <div>
                        <button
                          type="button"
                          onClick={() => onOpenFile(areaFile)}
                          className="text-sm font-bold text-stone-900 hover:text-amber-700 text-left cursor-pointer"
                        >
                          {areaTitle}
                        </button>
                        <div className="text-[11px] text-stone-500 mt-1 space-y-0.5">
                          <div>關聯進行中專案：{linkedProjects.length} 個</div>
                          <div>
                            上次覆盤日期：{meta.lastReviewedAt || '尚未紀錄'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                        <button
                          type="button"
                          onClick={() => onOpenFile(areaFile)}
                          className="text-xs text-stone-600 hover:underline cursor-pointer"
                        >
                          開啟領域筆記
                        </button>
                        <button
                          type="button"
                          disabled={reviewedToday}
                          onClick={() => void onMarkAreaReviewed(areaFile)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                            reviewedToday
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-stone-900 hover:bg-stone-800 text-white'
                          }`}
                        >
                          <CalendarCheck className="w-3.5 h-3.5" />
                          {reviewedToday ? '今日已覆盤' : '標記已覆盤'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
