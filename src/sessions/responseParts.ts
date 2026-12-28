import type { ResponsePart, StreamEvent } from '../providers/provider.contract.ts';

export function applyResponseEvent(parts: ResponsePart[], event: StreamEvent): ResponsePart[] {
  const next = [...parts];
  if (event.type === 'delta' || event.type === 'message') {
    const id = event.itemId ?? 'assistant-message';
    const index = next.findIndex((part) => part.type === 'text' && part.id === id);
    const prior = index < 0 ? undefined : next[index];
    const text =
      event.type === 'message'
        ? event.text
        : (prior?.type === 'text' ? prior.text : '') + event.text;
    const part: ResponsePart = {
      type: 'text',
      id,
      text,
      ...(event.type === 'message' && event.finalAnswer ? { finalAnswer: true } : {}),
    };
    if (index < 0) next.push(part);
    else next[index] = part;
  } else if (event.type === 'activity') {
    const index = next.findIndex(
      (part) => part.type === 'activity' && part.id === event.activity.id,
    );
    if (index < 0) next.push(event.activity);
    else next[index] = { ...next[index], ...event.activity };
  } else if (event.type === 'activityOutput') {
    const index = next.findIndex((part) => part.type === 'activity' && part.id === event.itemId);
    const prior = next[index];
    if (prior?.type === 'activity')
      next[index] = { ...prior, output: (prior.output ?? '') + event.text };
  }
  return next;
}

export function responseText(parts: ResponsePart[]): string {
  return parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n\n');
}
