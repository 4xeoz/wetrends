export function asksOnlyForUnpublishedCommitment(query: string) {
  const asksForTerms = /^(?:how much\b|what(?:'s| is) (?:the |your |a )?(?:price|pricing|cost|rate|quote|turnaround)\b|(?:can|will|do) you guarantee\b)/i;
  const alsoAsksAnotherQuestion = /\b(?:and (?:do|can|will|what|how|which|whether|are|is)|also)\b/i;
  return asksForTerms.test(query) && !alsoAsksAnotherQuestion.test(query);
}

// Topic labels only establish scope. Search and the exact approved passage establish facts.
function normalizeTopic(text: string) {
  return text.toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const servicesOverviewQuestions = [
  /^(?:what|which) (?:kinds? of |types? of )?services? (?:(?:do you|can you|does wetrends|can wetrends|you|wetrends) (?:offer|provide|have)|(?:are|is) available)(?: here)?$/,
  /^(?:what|which) (?:are|is) (?:your |wetrends |the )services?(?: available| offered| (?:that )?(?:you|wetrends) (?:offer|provide|have))?$/,
  /^(?:what do you do|what does wetrends do|what can you help (?:me|us) with|what do you (?:offer|provide))$/,
  /^(?:(?:list|show me|tell me about|give me an overview of) )?(?:all |the )?(?:wetrends |your )?services?(?: overview| offerings)?$/,
];

export function asksForServicesOverview(query: string) {
  const normalized = normalizeTopic(query.replace(/\bwhat['’]s\b/gi, 'what is'))
    .replace(/^please /, '')
    .replace(/^(?:can|could|would) you /, '')
    .replace(/^tell me (?=(?:what|which) )/, '')
    .replace(/ please$/, '');
  return servicesOverviewQuestions.some((question) => question.test(normalized));
}

export function mentionsTopic(text: string, labels: readonly string[]) {
  const normalizedText = ` ${normalizeTopic(text)} `;
  return labels.some((label) => {
    const topic = normalizeTopic(label);
    return topic !== '' && (normalizedText.includes(` ${topic} `) || normalizedText.includes(` ${topic}s `));
  });
}

export const portfolioRequest = /\b(?:examples?|case stud(?:y|ies)|portfolio|past work|projects?|clients?|built|created|designed|done|made)\b/i;

export function isNopecaQuery(query: string) {
  // Education websites and reported enquiry design are the evidence scope for this case.
  if (asksOnlyForUnpublishedCommitment(query) ||
    /\b(admissions?|universit(?:y|ies)|enrol(?:l)?ment|applications?|conversion rates?|metrics?)\b/i.test(query)) return false;
  if (/\bnopeca\b/i.test(query)) return true;
  return /\b(education|educational|schools?|learning providers?)\b/i.test(query) &&
    /\b(websites?|web design|web development|sites?)\b/i.test(query) &&
    portfolioRequest.test(query);
}

export function asksForPortfolioEvidence(query: string) {
  return /\b(?:examples?|case stud(?:y|ies)|portfolio|past work|have you (?:built|created|designed|done|made))\b/i.test(query);
}

export function isUniversityAdmissionsQuery(query: string) {
  return /\buniversit(?:y|ies)\b/i.test(query) && /\b(?:admissions?|applications?|enrol(?:l)?ment)\b/i.test(query);
}
