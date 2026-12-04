import { caseStudies, type CaseStudy } from '../case-studies-data';
import { asksOnlyForUnpublishedCommitment, mentionsTopic } from './question-scope';
import { projectPublicSource } from './source-projection';

const industryAliases: Readonly<Record<string, readonly string[]>> = {
  Hospitality: ['restaurant', 'dining', 'food and drink'],
  'Language School': ['language education', 'language learning', 'language teaching'],
  Healthcare: ['health care', 'medical clinic', 'health clinic'],
  'Healthcare AI': ['medical ai', 'clinical ai'],
};

const portfolioRequest = /\b(?:examples?|case stud(?:y|ies)|portfolio|past work|projects?|clients?|built|created|designed|done|made)\b/i;

function projectCaseSource(study: CaseStudy) {
  return projectPublicSource({
    id: `case:${study.slug}`,
    heading: `${study.client} case study`,
    facts: [
      `${study.client} is a published WeTrends case study in ${study.industry}. The service was ${study.service}.\n${study.description}`,
      `Published deliverables: ${study.deliverables.join(', ')}.`,
      `${study.client} project challenge: ${study.challenge}`,
      ...study.approach.map(({ title, description }) => `${study.client} approach, ${title}: ${description}`),
    ],
    card: {
      title: study.client,
      summary: study.description,
      pathname: `/case-studies/${study.slug}/`,
      image: study.image,
    },
    matchesQuery: (query) => {
      if (asksOnlyForUnpublishedCommitment(query) || /\buniversit(?:y|ies)\b/i.test(query)) return false;
      if (study.slug === 'nopeca') return isNopecaQuery(query);
      const industryTopics = [study.industry, ...(industryAliases[study.industry] ?? [])];
      return mentionsTopic(query, [study.client]) ||
        portfolioRequest.test(query) && mentionsTopic(query, [...industryTopics, study.service]);
    },
  });
}

function isNopecaQuery(query: string) {
  // Education websites and reported enquiry design are the evidence scope for this case.
  if (/\b(admissions?|universit(?:y|ies)|enrol(?:l)?ment|applications?|conversion rates?|metrics?)\b/i.test(query)) return false;
  if (/\bnopeca\b/i.test(query)) return true;
  return /\b(education|educational|schools?|learning providers?)\b/i.test(query) &&
    /\b(websites?|web design|web development|sites?)\b/i.test(query) &&
    portfolioRequest.test(query);
}

export const caseSources = caseStudies.map(projectCaseSource);
