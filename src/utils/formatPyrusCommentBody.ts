import { escapeHtml } from './escapeHtml.js';

export function formatPyrusCommentBody(rawBody: string): string {
  const readable = decodeHtmlEntities(
    rawBody
      .replace(/<span\b[^>]*data-type=["']user-mention["'][^>]*>(.*?)<\/span>/gis, (_match, name: string) => {
        const cleanName = stripHtml(String(name)).trim();
        return cleanName ? `@${cleanName}` : '@mentioned user';
      })
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p\s*>/gi, '\n')
      .replace(/<\/div\s*>/gi, '\n')
      .replace(/<\/li\s*>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '• ')
  );

  return escapeHtml(stripHtml(readable))
    .replace(/^\?{2,}\s*/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, '');
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const parsed = Number(code);
      return Number.isInteger(parsed) ? String.fromCodePoint(parsed) : '';
    });
}
