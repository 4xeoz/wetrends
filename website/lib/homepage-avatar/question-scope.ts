export function asksOnlyForUnpublishedCommitment(query: string) {
  const asksForTerms = /^(?:how much\b|what(?:'s| is) (?:the |your |a )?(?:price|pricing|cost|rate|quote|turnaround)\b|(?:can|will|do) you guarantee\b)/i;
  const alsoAsksAnotherQuestion = /\b(?:and (?:do|can|will|what|how|which|whether|are|is)|also)\b/i;
  return asksForTerms.test(query) && !alsoAsksAnotherQuestion.test(query);
}
