import type { NotionTableData } from '../types/para';

/** 仿照 Notion「研習時程安排」範例資料表 */
export function createWorkshopScheduleExampleTable(): NotionTableData {
  const id = `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    title: '🧨 研習時程安排（範例資料表）',
    description:
      '除了之前答應過的 雄女、岡山、鳳商 不再多加，或最多一個月一次，其他時間用來爬郊山，希望一週 2 次。',
    updatedAt: new Date().toISOString().slice(0, 10),
    columns: [
      { id: 'col_name', name: '研習名稱', type: 'text' },
      { id: 'col_date', name: '研習時間', type: 'date' },
      { id: 'col_done', name: '完成檢核', type: 'checkbox' },
      { id: 'col_hours', name: '時數', type: 'number' },
      { id: 'col_note', name: '備註', type: 'text' },
      { id: 'col_ready', name: '準備度', type: 'status' },
    ],
    rows: [
      {
        id: 'row_1',
        cells: {
          col_name: '台東高中諮詢會議',
          col_date: '2026-12-14',
          col_done: false,
          col_hours: 2,
          col_note: '',
          col_ready: '準備中',
        },
      },
      {
        id: 'row_2',
        cells: {
          col_name: '老師的身心安頓之道－財富管理密碼',
          col_date: '2026-12-22',
          col_done: false,
          col_hours: 2,
          col_note: '',
          col_ready: 'DONE',
        },
      },
      {
        id: 'row_3',
        cells: {
          col_name: '小港高中自主學習',
          col_date: '2026-12-30',
          col_done: false,
          col_hours: 2,
          col_note: '12:00-14:00',
          col_ready: '準備中',
        },
      },
      {
        id: 'row_4',
        cells: {
          col_name: '自主學習工作坊-3',
          col_date: '2027-01-13',
          col_done: false,
          col_hours: 2,
          col_note: '',
          col_ready: '未開始',
        },
      },
      {
        id: 'row_5',
        cells: {
          col_name: '楠梓高中自主學習解題',
          col_date: '2027-01-19',
          col_done: false,
          col_hours: 3,
          col_note: '',
          col_ready: '未開始',
        },
      },
      {
        id: 'row_6',
        cells: {
          col_name: '樹人醫校',
          col_date: '2027-01-20',
          col_done: false,
          col_hours: '',
          col_note: '',
          col_ready: '未開始',
        },
      },
      {
        id: 'row_7',
        cells: {
          col_name: '文興高中評審',
          col_date: '2027-01-21',
          col_done: false,
          col_hours: 6,
          col_note: '',
          col_ready: '未開始',
        },
      },
      {
        id: 'row_8',
        cells: {
          col_name: '自主學習工作坊-4',
          col_date: '2027-02-24',
          col_done: false,
          col_hours: 2,
          col_note: '',
          col_ready: '未開始',
        },
      },
    ],
  };
}

/** 建立空白標準資料表 */
export function createBlankNotionTable(title = '未命名資料表'): NotionTableData {
  const id = `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    title,
    description: '',
    updatedAt: new Date().toISOString().slice(0, 10),
    columns: [
      { id: 'col_name', name: '項目名稱', type: 'text' },
      { id: 'col_date', name: '日期', type: 'date' },
      { id: 'col_done', name: '完成檢核', type: 'checkbox' },
      { id: 'col_num', name: '數值', type: 'number' },
      { id: 'col_status', name: '狀態', type: 'status' },
      { id: 'col_note', name: '備註', type: 'text' },
    ],
    rows: [
      {
        id: `row_${Date.now()}_1`,
        cells: {
          col_name: '範例項目 1',
          col_date: new Date().toISOString().slice(0, 10),
          col_done: false,
          col_num: 1,
          col_status: '未開始',
          col_note: '',
        },
      },
    ],
  };
}

export function encodeNotionTablePayload(data: NotionTableData): string {
  const json = JSON.stringify(data);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeNotionTablePayload(raw: string): NotionTableData | null {
  if (!raw) return null;
  try {
    const binary = atob(raw);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as NotionTableData;
    if (!parsed || !Array.isArray(parsed.columns) || !Array.isArray(parsed.rows)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
