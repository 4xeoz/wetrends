import { getCaseStudyBySlug, type CaseStudy } from '../case-studies-data';
import { projectPublicSource } from './source-projection';

export function projectCaseSource(study: CaseStudy, matchesQuery: (query: string, retrievedFacts: string) => boolean) {
  return projectPublicSource({
    id: `case:${study.slug}`,
    heading: `${study.client} case study`,
    facts: [
      `${study.client} is a published WeTrends case study in ${study.industry}. The service was ${study.service}.\n${study.description}`,
      `Published deliverables: ${study.deliverables.join(', ')}.`,
    ],
    card: {
      title: study.client,
      summary: study.description,
      pathname: `/case-studies/${study.slug}/`,
      image: study.image,
    },
    matchesQuery,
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

const nopeca = getCaseStudyBySlug('nopeca');
export const nopecaSource = nopeca && projectCaseSource(nopeca,
  (query, retrievedFacts) => isNopecaQuery(query) && retrievedFacts.includes(nopeca.description));
