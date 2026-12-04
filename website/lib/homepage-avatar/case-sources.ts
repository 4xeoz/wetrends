import { caseStudies, type CaseStudy } from '../case-studies-data';
import { asksOnlyForUnpublishedCommitment } from './question-scope';
import { projectPublicSource } from './source-projection';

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
      return study.slug !== 'nopeca' || isNopecaQuery(query);
    },
  });
}

function isNopecaQuery(query: string) {
  // Education websites and reported enquiry design are the evidence scope for this case.
  if (/\b(admissions?|universit(?:y|ies)|enrol(?:l)?ment|applications?|conversion rates?|metrics?)\b/i.test(query)) return false;
  if (/\bnopeca\b/i.test(query)) return true;
  return /\b(education|educational|schools?|learning providers?)\b/i.test(query) &&
    /\b(websites?|web design|web development|sites?)\b/i.test(query) &&
    /\b(examples?|case stud(?:y|ies)|portfolio|projects?|clients?|built|created|designed|done|made)\b/i.test(query);
}

export const caseSources = caseStudies.map(projectCaseSource);
