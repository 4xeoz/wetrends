import { serviceDetails } from '../service-details-data';
import { servicesData, serviceSlugs, type ServiceSlug } from '../services-data';
import { asksOnlyForUnpublishedCommitment, mentionsTopic } from './question-scope';
import { projectPublicSource } from './source-projection';

const serviceTopicAliases: Record<ServiceSlug, readonly string[]> = {
  'video-production': ['brand film', 'corporate video', 'filming', 'film crew', 'drone', 'documentary'],
  'brand-identity': ['branding', 'rebrand', 'rebranding', 'logo', 'visual identity', 'packaging'],
  'web-design': ['website', 'web development', 'build a site', 'my site', 'new site', 'our site', 'the site',
    'cms', 'content management', 'next.js', 'e-commerce', 'online store'],
  'social-media': ['social strategy', 'paid social', 'community management', 'social media management'],
  animation: ['motion design', 'motion graphics', 'explainer', 'animated video', 'lottie'],
  'content-strategy': ['seo', 'search engine optimization', 'search engine optimisation', 'editorial', 'copywriting'],
};

// Shared words and generic deliverables do not identify a service on their own.
const genericFeatures = new Set(['Development', 'Performance', 'Analytics', 'Reporting', 'Case Studies', 'Video Content']);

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
    matchesQuery: (query, facts) => !asksOnlyForUnpublishedCommitment(query) &&
      !/\b(?:show|see|have|find|looking for|what about)\b[^?.]*\b(?:case stud(?:y|ies)|examples?|portfolio)\b/i.test(query) &&
      (mentionsTopic(query, [service.title, ...serviceTopicAliases[slug]]) ||
        service.features.some((feature) => !genericFeatures.has(feature) &&
          mentionsTopic(query, [feature]) && mentionsTopic(facts, [feature]))),
  });
});
