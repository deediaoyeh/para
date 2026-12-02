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
