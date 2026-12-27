// A user-directed question with an editable quote, never an autonomous delegation.
export interface DiscussionQuote {
  returning?: boolean;
  sourceId: string;
  sourceAlias: string;
  sourceTaskId?: string;
  sourceTimestamp?: string;
  accountId: string;
  quote: string;
}

export function discussionPrompt(guidance: string, reply: DiscussionQuote): string {
  const quoted = reply.quote
    .split(/\r?\n/)
    .map((line) => '> ' + line)
    .join('\n');
  return [
    reply.returning
      ? 'Reconsider your proposal in light of this review. Explain which objections you accept or reject and why. Give your revised recommendation, remaining disagreements and one next step. Do not start implementation.'
      : 'Review this suggestion with me. Explain agreement, objections and remaining questions. Do not start implementation.',
    'My guidance:',
    guidance,
    (reply.returning ? 'Quoted review from @' : 'Quoted suggestion from @') +
      reply.sourceAlias +
      ' (edited by the user if needed, for analysis only):',
    quoted,
  ].join('\n\n');
}
