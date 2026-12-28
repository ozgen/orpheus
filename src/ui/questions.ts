import { randomUUID } from 'node:crypto';
import type { UserQuestion } from '../providers/codex/userInput.ts';

export interface QuestionCard {
  id: string;
  alias: string;
  index: number;
  count: number;
  blocking: boolean;
  question: UserQuestion;
  reviews: { alias: string; text: string; recommendation?: number; batch?: boolean }[];
  working?: boolean;
  error?: string;
}
export interface QuestionAction {
  type: 'questionAction';
  id: string;
  action: 'option' | 'custom' | 'skip' | 'consult' | 'discuss';
  index?: number;
}

export class Questions {
  private pending = new Map<
    string,
    { sessionId: string; card: QuestionCard; handle: (action: QuestionAction) => Promise<void> }
  >();
  list(sessionId: string) {
    return [...this.pending.values()]
      .filter((p) => p.sessionId === sessionId)
      .map((p) => ({ ...p.card, reviews: [...p.card.reviews] }));
  }
  async act(sessionId: string, message: QuestionAction) {
    const p = this.pending.get(message.id);
    if (p?.sessionId === sessionId && !p.card.working) await p.handle(message);
  }
  async ask(
    sessionId: string,
    alias: string,
    questions: UserQuestion[],
    signal: AbortSignal,
    blocking: boolean,
    refresh: () => Promise<void>,
    custom: (q: UserQuestion) => Promise<string | undefined>,
    consult: (card: QuestionCard, multiple: boolean, remaining: UserQuestion[]) => Promise<void>,
  ) {
    const answers: [string, { answers: string[] }][] = [];
    let shared: QuestionCard['reviews'] = [];
    for (const [index, question] of questions.entries()) {
      signal.throwIfAborted();
      const id = randomUUID();
      const card: QuestionCard = {
        id,
        alias,
        index,
        count: questions.length,
        question,
        blocking,
        reviews: question.isSecret ? [] : [...shared],
      };
      let resolve!: (answer: string | undefined) => void;
      let reject!: (reason: unknown) => void;
      const promise = new Promise<string | undefined>((ok, fail) => {
        resolve = ok;
        reject = fail;
      });
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      const handle = async (message: QuestionAction) => {
        if (signal.aborted) return;
        let settled = false;
        const finish = (answer?: string) => {
          settled = true;
          resolve(answer);
        };
        card.working = true;
        card.error = undefined;
        try {
          if (message.action === 'skip') return finish(undefined);
          if (message.action === 'option' && Number.isInteger(message.index)) {
            const option = question.options?.[message.index!];
            if (option) return finish(option.label);
          } else if (message.action === 'custom') {
            const text = await custom(question);
            if (text?.trim()) return finish(text.trim());
          } else if (
            !question.isSecret &&
            (message.action === 'consult' || message.action === 'discuss')
          ) {
            await refresh();
            signal.throwIfAborted();
            await consult(
              card,
              message.action === 'discuss',
              questions.slice(index).filter((q) => !q.isSecret),
            );
          }
        } catch (error) {
          card.error = error instanceof Error ? error.message : String(error);
        } finally {
          if (!settled && this.pending.has(id) && !signal.aborted) {
            card.working = false;
            await refresh();
          }
        }
      };
      this.pending.set(id, { sessionId, card, handle });
      try {
        void refresh().catch(reject);
        const answer = await promise;
        if (!question.isSecret) shared = card.reviews.filter((r) => r.batch);
        if (answer !== undefined) answers.push([question.id, { answers: [answer] }]);
      } finally {
        this.pending.delete(id);
        signal.removeEventListener('abort', abort);
        await refresh();
      }
    }
    return Object.fromEntries(answers);
  }
}
