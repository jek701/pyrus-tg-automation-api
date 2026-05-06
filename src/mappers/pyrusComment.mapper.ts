import { PyrusComment } from '../types/pyrus.types.js';

export function isTextComment(comment: PyrusComment): boolean {
  return Boolean(comment.text ?? comment.body ?? comment.formatted_text);
}

export function commentCreatedAt(comment: PyrusComment): string | null {
  return comment.created_at ?? comment.create_date ?? null;
}
