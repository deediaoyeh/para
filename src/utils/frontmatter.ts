import yaml from 'js-yaml';
import type { ParaNoteMeta } from '../types/para';

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

export function parseMarkdownWithFrontmatter(raw: string): {
  meta: ParaNoteMeta;
  body: string;
} {
  const match = raw.match(FRONTMATTER_REGEX);
  if (!match) {
    return { meta: {}, body: raw };
  }

  try {
    const parsed = yaml.load(match[1]);
    const meta =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as ParaNoteMeta)
        : {};
    return { meta, body: match[2] ?? '' };
  } catch {
    return { meta: {}, body: raw };
  }
}

export function serializeMarkdownWithFrontmatter(
  meta: ParaNoteMeta,
  body: string
): string {
  const cleanedMeta: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value !== undefined && value !== null && value !== '') {
      cleanedMeta[key] = value;
    }
  }

  if (Object.keys(cleanedMeta).length === 0) {
    return body;
  }

  const yamlText = yaml.dump(cleanedMeta, { lineWidth: -1 }).trim();
  return `---\n${yamlText}\n---\n\n${body.replace(/^\r?\n+/, '')}`;
}
