import type { NoteAttachmentItem } from '../types/para';

export interface EmbeddedDriveAttachment {
  id: string;
  kind: 'image' | 'video' | 'file';
  label: string;
}

export function extractDriveAttachmentsFromHtml(
  html: string
): EmbeddedDriveAttachment[] {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const seen = new Set<string>();
  const results: EmbeddedDriveAttachment[] = [];

  doc.querySelectorAll<HTMLElement>('[data-drive-file-id]').forEach((el) => {
    const id = el.getAttribute('data-drive-file-id');
    if (!id || seen.has(id)) return;
    seen.add(id);
    const img = el.tagName === 'IMG' ? (el as HTMLImageElement) : el.querySelector('img');
    const alt = img?.getAttribute('alt')?.trim();
    const caption = el.querySelector('figcaption')?.textContent?.trim();
    results.push({
      id,
      kind: 'image',
      label: alt || caption || `圖片 (${id.slice(0, 6)})`,
    });
  });

  doc.querySelectorAll<HTMLElement>('[data-drive-video-id]').forEach((el) => {
    const id = el.getAttribute('data-drive-video-id');
    if (!id || seen.has(id)) return;
    seen.add(id);
    const metaText = el
      .querySelector('.drive-video-meta span')
      ?.textContent?.replace(/^🎬\s*/, '')
      .trim();
    results.push({
      id,
      kind: 'video',
      label: metaText || `影片 (${id.slice(0, 6)})`,
    });
  });

  doc
    .querySelectorAll<HTMLElement>('[data-drive-attachment-id]')
    .forEach((el) => {
      const id = el.getAttribute('data-drive-attachment-id');
      if (!id || seen.has(id)) return;
      seen.add(id);
      const nameText = el
        .querySelector('span')
        ?.textContent?.trim();
      results.push({
        id,
        kind: 'file',
        label: nameText || el.textContent?.replace(/^📎\s*/, '').trim() || `附件 (${id.slice(0, 6)})`,
      });
    });

  return results;
}

export interface NoteAssetsSummary {
  images: { id?: string; label: string; url: string }[];
  videos: { id?: string; label: string; url: string }[];
  files: { id?: string; label: string; url: string }[];
  links: { label: string; url: string; noteId?: string }[];
}

export function extractAllNoteAssets(
  content: string,
  isHtml: boolean,
  sourceUrl?: string,
  metaAttachments: NoteAttachmentItem[] = []
): NoteAssetsSummary {
  const summary: NoteAssetsSummary = {
    images: [],
    videos: [],
    files: [],
    links: [],
  };
  const seenUrls = new Set<string>();
  const seenDriveIds = new Set<string>();

  // 優先納入 meta.attachments（乾淨儲存於屬性中，不干擾筆記正文）
  for (const att of metaAttachments) {
    if (!att.id || seenDriveIds.has(att.id)) continue;
    seenDriveIds.add(att.id);
    const url =
      att.webViewLink || `https://drive.google.com/file/d/${att.id}/view`;
    if (att.kind === 'image') {
      summary.images.push({ id: att.id, label: att.name, url });
    } else if (att.kind === 'video') {
      summary.videos.push({ id: att.id, label: att.name, url });
    } else {
      summary.files.push({ id: att.id, label: att.name, url });
    }
  }

  if (sourceUrl?.trim()) {
    const clean = sourceUrl.trim();
    seenUrls.add(clean);
    summary.links.push({ label: '來源網址', url: clean });
  }

  if (!content) return summary;

  if (isHtml) {
    const doc = new DOMParser().parseFromString(content, 'text/html');

    // 圖片
    doc.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
      const id =
        img.getAttribute('data-drive-file-id') ||
        img.closest('figure')?.getAttribute('data-drive-file-id') ||
        undefined;
      const url = id
        ? `https://drive.google.com/file/d/${id}/view`
        : img.getAttribute('src') || '';
      if (!url) return;
      if (id && seenDriveIds.has(id)) return;
      if (id) seenDriveIds.add(id);
      const label =
        img.getAttribute('alt')?.trim() ||
        img.closest('figure')?.querySelector('figcaption')?.textContent?.trim() ||
        (id ? `雲端圖片 (${id.slice(0, 6)})` : '嵌入圖片');
      summary.images.push({ id, label, url });
    });

    // 影片
    doc.querySelectorAll<HTMLElement>('[data-drive-video-id]').forEach((el) => {
      const id = el.getAttribute('data-drive-video-id') || undefined;
      if (!id || seenDriveIds.has(id)) return;
      seenDriveIds.add(id);
      const label =
        el
          .querySelector('.drive-video-meta span')
          ?.textContent?.replace(/^🎬\s*/, '')
          .trim() || `雲端影片 (${id.slice(0, 6)})`;
      summary.videos.push({
        id,
        label,
        url: `https://drive.google.com/file/d/${id}/view`,
      });
    });

    // 附加檔案
    doc
      .querySelectorAll<HTMLElement>('[data-drive-attachment-id]')
      .forEach((el) => {
        const id = el.getAttribute('data-drive-attachment-id') || undefined;
        if (!id || seenDriveIds.has(id)) return;
        seenDriveIds.add(id);
        const label =
          el.querySelector('span')?.textContent?.trim() ||
          el.textContent?.replace(/^📎\s*/, '').trim() ||
          `雲端檔案 (${id.slice(0, 6)})`;
        const url =
          el.getAttribute('href') ||
          `https://drive.google.com/file/d/${id}/view`;
        summary.files.push({ id, label, url });
      });

    // YouTube 嵌入影片
    doc.querySelectorAll<HTMLElement>('[data-youtube-video]').forEach((el) => {
      const videoId = el.getAttribute('data-youtube-video')?.trim();
      if (!videoId) return;
      const url = `https://www.youtube.com/watch?v=${videoId}`;
      if (seenUrls.has(url)) return;
      seenUrls.add(url);
      summary.links.push({
        label: `▶ YouTube 影片 (${videoId})`,
        url,
      });
    });

    // 連結與站內引用資源
    doc.querySelectorAll<HTMLAnchorElement>('a').forEach((a) => {
      if (a.hasAttribute('data-drive-attachment-id')) return;
      if (a.closest('figcaption') || a.closest('.drive-video-meta')) return;
      const noteId = a.getAttribute('data-para-note-id') || undefined;
      const href = a.getAttribute('href')?.trim() || '';
      if (!href && !noteId) return;
      const key = noteId ? `note:${noteId}` : href;
      if (seenUrls.has(key)) return;
      seenUrls.add(key);
      const label =
        a.textContent?.trim() || (noteId ? '引用資源筆記' : href);
      summary.links.push({ label, url: href, noteId });
    });

    return summary;
  }

  // Markdown 筆記解析圖片與連結
  const mdImageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
  let imgMatch: RegExpExecArray | null;
  while ((imgMatch = mdImageRegex.exec(content)) !== null) {
    const url = imgMatch[2].trim();
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      summary.images.push({
        label: imgMatch[1].trim() || '圖片',
        url,
      });
    }
  }

  const mdLinkRegex = /(?<!!)\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = mdLinkRegex.exec(content)) !== null) {
    const url = linkMatch[2].trim();
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      summary.links.push({
        label: linkMatch[1].trim() || url,
        url,
      });
    }
  }

  return summary;
}

export function removeDriveAttachmentFromHtml(
  html: string,
  fileId: string
): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const escapedId = CSS.escape(fileId);

  // 移除圖片 figure 或獨立 img
  doc
    .querySelectorAll(`figure[data-drive-file-id="${escapedId}"]`)
    .forEach((el) => el.remove());
  doc
    .querySelectorAll(`img[data-drive-file-id="${escapedId}"]`)
    .forEach((img) => {
      const parentFigure = img.closest('figure');
      if (parentFigure) {
        parentFigure.remove();
      } else {
        img.remove();
      }
    });

  // 移除影片卡片
  doc
    .querySelectorAll(`[data-drive-video-id="${escapedId}"]`)
    .forEach((el) => el.remove());

  // 移除附件卡片（包含包覆它的單獨 <p> 或容器）
  doc
    .querySelectorAll(`[data-drive-attachment-id="${escapedId}"]`)
    .forEach((el) => {
      const wrapper = el.closest('.drive-attachment-row') ?? el.closest('p');
      if (wrapper && wrapper.textContent?.trim() === el.textContent?.trim()) {
        wrapper.remove();
      } else if (el.closest('.drive-attachment-row')) {
        el.closest('.drive-attachment-row')?.remove();
      } else {
        el.remove();
      }
    });

  return doc.body.innerHTML;
}
