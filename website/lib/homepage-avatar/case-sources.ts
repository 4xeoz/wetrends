import { caseStudies, type CaseStudy } from '../case-studies-data';
import { asksOnlyForUnpublishedCommitment, isNopecaQuery, mentionsTopic, portfolioRequest } from './question-scope';
import { projectPublicSource } from './source-projection';

const industryAliases: Readonly<Record<string, readonly string[]>> = {
  Hospitality: ['restaurant', 'dining', 'food and drink'],
  'Language School': ['language education', 'language learning', 'language teaching'],
  Healthcare: ['health care', 'medical clinic', 'health clinic'],
  'Healthcare AI': ['medical ai', 'clinical ai'],
};

function projectCaseSource(study: CaseStudy) {
  return projectPublicSource({
    id: `case:${study.slug}`,
    heading: `${study.client} case study`,
    facts: [
      `${study.client} is a published WeTrends case study in ${study.industry}. The service was ${study.service}.\n${study.description}`,
      `Published deliverables: ${study.deliverables.join(', ')}.`,
      `${study.client} project details: ${study.location}, ${study.year}.`,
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
      if (study.slug === 'nopeca') return isNopecaQuery(query);
      if (asksOnlyForUnpublishedCommitment(query) || /\buniversit(?:y|ies)\b/i.test(query)) return false;
      const industryTopics = [study.industry, ...(industryAliases[study.industry] ?? [])];
      return mentionsTopic(query, [study.client]) ||
        portfolioRequest.test(query) && mentionsTopic(query, [...industryTopics, study.service]);
    },
  });
}

export const caseSources = caseStudies.map(projectCaseSource);
