import type { ParaNoteMeta } from '../types/para';

const HTML_META_REGEX = /^<!--\s*PARA_META\s+([\s\S]*?)\s*-->\r?\n?([\s\S]*)$/;

export function parseHtmlWithMeta(raw: string): {
  meta: ParaNoteMeta;
  html: string;
} {
  const match = raw.match(HTML_META_REGEX);
  if (!match) {
    return { meta: {}, html: raw };
  }
  try {
    const parsed = JSON.parse(match[1]);
    const meta =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as ParaNoteMeta)
        : {};
    return { meta, html: match[2] ?? '' };
  } catch {
    return { meta: {}, html: raw };
  }
}

export function serializeHtmlWithMeta(
  meta: ParaNoteMeta,
  html: string
): string {
  const cleanedMeta: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value !== undefined && value !== null && value !== '') {
      cleanedMeta[key] = value;
    }
  }

  if (Object.keys(cleanedMeta).length === 0) {
    return html;
  }

  return `<!-- PARA_META ${JSON.stringify(cleanedMeta)} -->\n${html}`;
}
