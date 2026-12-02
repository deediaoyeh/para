import type { GoogleCalendarEvent } from '../types/para';
import { googleFetch } from './googleAuth';

const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

function addOneDay(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00`);
  date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
}

export async function upsertDeadlineEvent(
  token: string,
  summary: string,
  dateStr: string,
  existingEventId?: string
): Promise<GoogleCalendarEvent> {
  const payload = {
    summary: `[PARA 死線] ${summary}`,
    start: { date: dateStr },
    end: { date: addOneDay(dateStr) },
  };

  if (existingEventId) {
    const patchRes = await googleFetch(
      `${CALENDAR_API}/calendars/primary/events/${encodeURIComponent(existingEventId)}`,
      token,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    if (patchRes.ok) {
      return (await patchRes.json()) as GoogleCalendarEvent;
    }
  }

  const createRes = await googleFetch(
    `${CALENDAR_API}/calendars/primary/events`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!createRes.ok) {
    throw new Error(`寫入行事曆死線失敗 (${createRes.status})`);
  }
  return (await createRes.json()) as GoogleCalendarEvent;
}

export async function createTimeBlockEvent(
  token: string,
  summary: string,
  startIso: string,
  durationMinutes = 60
): Promise<GoogleCalendarEvent> {
  const start = new Date(startIso);
  const end = new Date(start.getTime() + durationMinutes * 60_000);

  const res = await googleFetch(
    `${CALENDAR_API}/calendars/primary/events`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        summary,
        start: { dateTime: start.toISOString() },
        end: { dateTime: end.toISOString() },
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`建立時間塊失敗 (${res.status})`);
  }
  return (await res.json()) as GoogleCalendarEvent;
}

export async function listUpcomingEvents(
  token: string,
  maxResults = 8
): Promise<GoogleCalendarEvent[]> {
  const now = encodeURIComponent(new Date().toISOString());
  const res = await googleFetch(
    `${CALENDAR_API}/calendars/primary/events?timeMin=${now}&singleEvents=true&orderBy=startTime&maxResults=${maxResults}`,
    token
  );
  if (!res.ok) {
    throw new Error(`讀取近期行程失敗 (${res.status})`);
  }
  const data = (await res.json()) as { items?: GoogleCalendarEvent[] };
  return data.items ?? [];
}
