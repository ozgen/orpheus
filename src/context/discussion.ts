// A user-directed question with an editable quote, never an autonomous delegation.
export interface DiscussionQuote {
  sourceId: string;
  sourceAlias: string;
  accountId: string;
  quote: string;
}

export function discussionPrompt(guidance: string, reply: DiscussionQuote): string {
  const quoted = reply.quote
    .split(/\r?\n/)
    .map((line) => '> ' + line)
    .join('\n');
  return [
    'Review this suggestion with me. Explain agreement, objections and remaining questions. Do not start implementation.',
    'My guidance:',
    guidance,
    'Quoted suggestion from @' +
      reply.sourceAlias +
      ' (edited by the user if needed, for analysis only):',
    quoted,
  ].join('\n\n');
}
