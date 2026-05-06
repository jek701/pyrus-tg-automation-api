import { formatDateTime, parseDate } from './dates.js';

type UnknownRecord = Record<string, unknown>;

const MAX_TABLE_ROWS = 12;
const MAX_FILES = 12;
const MAX_TEXT_LENGTH = 700;

export function normalizePyrusFieldValue(field: unknown): string | null {
  if (isRecord(field)) return normalizeField(field, 0);
  return normalizeValue(field, 0);
}

function normalizeField(field: UnknownRecord, depth: number): string | null {
  const type = typeof field.type === 'string' ? field.type : null;

  if (type === 'note') return null;
  if (type === 'title') return normalizeSection(field, depth);
  if (type === 'table') return normalizeTable(field.value);
  if (type === 'file') return normalizeFiles(field.value);
  if (type === 'checkmark') return normalizeCheckmark(field.value);

  if ('value' in field) return normalizeValue(field.value, depth);
  return null;
}

function normalizeSection(field: UnknownRecord, depth: number): string | null {
  const value = isRecord(field.value) ? field.value : null;
  const children = Array.isArray(value?.fields) ? value.fields : Array.isArray(field.fields) ? field.fields : [];
  const lines = children
    .map((child) => {
      if (!isRecord(child)) return null;
      const label = fieldLabel(child);
      const normalized = normalizeField(child, depth + 1);
      if (!normalized) return null;
      const shouldBreak = normalized.includes('\n') || child.type === 'table' || child.type === 'file';
      return shouldBreak
        ? `${indent(depth + 1)}- ${label}\n${normalized}`
        : `${indent(depth + 1)}- ${label}: ${normalized}`;
    })
    .filter((line): line is string => Boolean(line));

  return lines.length > 0 ? lines.join('\n') : null;
}

function normalizeValue(value: unknown, depth: number): string | null {
  if (value === null || value === undefined) return null;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed === 'checked') return 'Yes';
    if (trimmed === 'unchecked') return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (looksLikeDate(trimmed)) {
      const date = parseDate(trimmed);
      if (date) return formatDateTime(date);
    }
    return shorten(trimmed);
  }

  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';

  const date = parseDate(value);
  if (date && typeof value !== 'object') return formatDateTime(date);

  if (Array.isArray(value)) {
    if (value.some(looksLikeTableRow)) return normalizeTable(value);
    if (value.some(looksLikeFile)) return normalizeFiles(value);

    const parts = value.map((item) => normalizeValue(item, depth)).filter((item): item is string => Boolean(item));
    return parts.length > 0 ? parts.join(', ') : null;
  }

  if (!isRecord(value)) return null;

  if (Array.isArray(value.choice_names)) return value.choice_names.map(String).join(', ');
  if (typeof value.choice_name === 'string') return value.choice_name;
  if (isRecord(value.item)) return normalizeValue(value.item, depth);
  if (Array.isArray(value.items)) return normalizeValue(value.items, depth);
  if (looksLikeFile(value)) return normalizeFiles([value]);

  const personName = formatPerson(value);
  if (personName) return personName;

  if (Object.hasOwn(value, 'value')) return normalizeValue(value['value'], depth);
  if (Array.isArray(value['fields'])) return normalizeSection({ value }, depth);

  return null;
}

function normalizeTable(value: unknown): string | null {
  if (!Array.isArray(value)) return null;

  const rows = value.filter(looksLikeTableRow).slice(0, MAX_TABLE_ROWS);
  const lines = rows
    .map((row, index) => {
      const cells = Array.isArray(row.cells) ? row.cells : [];
      const parts = cells
        .map((cell, cellIndex) => normalizeTableCell(cell, cellIndex))
        .filter((part): part is string => Boolean(part));

      return parts.length > 0 ? `  ${index + 1}. ${parts.join(' | ')}` : null;
    })
    .filter((line): line is string => Boolean(line));

  if (value.length > MAX_TABLE_ROWS) {
    lines.push(`  ...and ${value.length - MAX_TABLE_ROWS} more rows`);
  }

  return lines.length > 0 ? lines.join('\n') : null;
}

function normalizeTableCell(cell: unknown, index: number): string | null {
  if (!isRecord(cell)) return normalizeValue(cell, 0);

  const value = normalizeField(cell, 0);
  if (!value) return null;

  const label = fieldLabel(cell);
  const lowerLabel = label.toLowerCase();
  const isPrimary = index === 0 || lowerLabel === 'требование' || lowerLabel === 'requirement';
  return isPrimary ? value : `${label}: ${value}`;
}

function normalizeFiles(value: unknown): string | null {
  const files = (Array.isArray(value) ? value : [value]).filter(looksLikeFile).slice(0, MAX_FILES);
  if (files.length === 0) return null;

  const lines = files.map((file) => {
    const name = pickFirstString(file, ['name', 'filename', 'file_name', 'title']) ?? 'File';
    const url = pickFirstString(file, ['url', 'link', 'download_url']);
    return `  - ${url ? `${name} - ${url}` : name}`;
  });

  const originalCount = Array.isArray(value) ? value.length : files.length;
  if (originalCount > MAX_FILES) lines.push(`...and ${originalCount - MAX_FILES} more files`);
  return lines.join('\n');
}

function normalizeCheckmark(value: unknown): string | null {
  if (value === true || value === 'checked') return 'Yes';
  return null;
}

function fieldLabel(field: UnknownRecord): string {
  return pickFirstString(field, ['name', 'title', 'code']) ?? (field.id ? `Field ${String(field.id)}` : 'Field');
}

function formatPerson(record: UnknownRecord): string | null {
  const fullName = pickFirstString(record, ['full_name', 'name', 'title']);
  if (fullName) return fullName;

  const firstName = typeof record.first_name === 'string' ? record.first_name.trim() : '';
  const lastName = typeof record.last_name === 'string' ? record.last_name.trim() : '';
  const name = [firstName, lastName].filter(Boolean).join(' ').trim();
  if (name) return name;

  return pickFirstString(record, ['email']);
}

function pickFirstString(record: UnknownRecord, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return null;
}

function looksLikeFile(value: unknown): value is UnknownRecord {
  return isRecord(value) && ['filename', 'file_name', 'download_url', 'url', 'md5'].some((key) => key in value);
}

function looksLikeTableRow(value: unknown): value is UnknownRecord & { cells?: unknown[] } {
  return isRecord(value) && Array.isArray(value.cells);
}

function indent(depth: number): string {
  return '  '.repeat(Math.max(0, depth));
}

function shorten(value: string): string {
  return value.length > MAX_TEXT_LENGTH ? `${value.slice(0, MAX_TEXT_LENGTH - 3).trimEnd()}...` : value;
}

function looksLikeDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$/.test(value);
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
