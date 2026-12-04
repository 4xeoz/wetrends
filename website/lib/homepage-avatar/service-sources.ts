import { serviceDetails } from '../service-details-data';
import { servicesData, serviceSlugs } from '../services-data';
import { asksOnlyForUnpublishedCommitment } from './question-scope';
import { projectPublicSource } from './source-projection';

export const serviceSources = serviceSlugs.map((slug) => {
  const service = serviceDetails[slug];
  const metadata = servicesData[slug];

  return projectPublicSource({
    id: `service:${slug}`,
    heading: metadata.title,
    facts: [
      metadata.description,
      `${service.headline}\n${service.description}`,
      `${service.title} capabilities: ${service.features.join(', ')}.`,
      ...service.process.map(({ title, description }) => `${service.title} process, ${title}: ${description}`),
    ],
    card: {
      title: service.title,
      summary: service.description,
      pathname: `/services/${slug}/`,
    },
    // Search provides semantic matching. A general service description cannot
    // evidence a portfolio match, quote, or guarantee.
    matchesQuery: (query) => !asksOnlyForUnpublishedCommitment(query) &&
      !/\b(?:show|see|have|find|looking for|what about)\b[^?.]*\b(?:case stud(?:y|ies)|examples?|portfolio)\b/i.test(query),
  });
});
