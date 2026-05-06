import { escapeHtml } from '../utils/escapeHtml.js';

export function bold(value: string): string {
  return `<b>${escapeHtml(value)}</b>`;
}

export function link(label: string, url: string): string {
  return `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
}

export function line(label: string, value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  return `${escapeHtml(label)} ${escapeHtml(String(value))}`;
}
