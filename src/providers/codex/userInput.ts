export interface UserQuestion {
  id: string;
  header: string;
  question: string;
  isSecret: boolean;
  options: { label: string; description: string }[] | null;
}

export type AnswerQuestions = (
  questions: UserQuestion[],
  signal: AbortSignal,
  blocking: boolean,
) => Promise<Record<string, { answers: string[] }>>;

// Reject malformed or ambiguous batches before exposing any of their text.
export function validQuestions(value: unknown): value is UserQuestion[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (q) =>
        q &&
        typeof q.id === 'string' &&
        q.id &&
        typeof q.header === 'string' &&
        typeof q.question === 'string' &&
        q.question &&
        typeof q.isSecret === 'boolean' &&
        (q.options === null ||
          (Array.isArray(q.options) &&
            q.options.every(
              (o: { label: unknown; description: unknown }) =>
                o && typeof o.label === 'string' && o.label && typeof o.description === 'string',
            ))),
    ) &&
    new Set(value.map((q) => q.id)).size === value.length
  );
}
