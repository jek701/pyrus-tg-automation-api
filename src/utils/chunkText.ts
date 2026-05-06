const DEFAULT_TELEGRAM_LIMIT = 3900;

export function chunkText(text: string, maxLength = DEFAULT_TELEGRAM_LIMIT): string[] {
  if (text.length <= maxLength) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > maxLength) {
    const splitAt = findSplitIndex(remaining, maxLength);
    chunks.push(remaining.slice(0, splitAt).trimEnd());
    remaining = remaining.slice(splitAt).trimStart();
  }

  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

function findSplitIndex(text: string, maxLength: number): number {
  const candidate = text.slice(0, maxLength);
  const lastNewline = candidate.lastIndexOf('\n');
  if (lastNewline > maxLength * 0.6) return lastNewline;

  const lastSpace = candidate.lastIndexOf(' ');
  if (lastSpace > maxLength * 0.6) return lastSpace;

  return maxLength;
}
