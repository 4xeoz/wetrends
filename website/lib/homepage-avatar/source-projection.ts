import { createHash } from 'node:crypto';
import type { ResourceCard } from './contract';

type PublicSourceFields = {
  id: string;
  heading: string;
  facts: string | readonly string[];
  card?: Omit<ResourceCard, 'sourceId'>;
  matchesQuery: (query: string, retrievedFacts: string) => boolean;
};

export function projectPublicSource(fields: PublicSourceFields) {
  const { id, heading, facts, card, matchesQuery } = fields;
  const factPassages = typeof facts === 'string' ? [facts] : facts;
  const documentText = `# ${heading}\n\n${factPassages.join('\n\n')}\n`;
  const revision = createHash('sha256')
    .update(JSON.stringify([id, documentText, card?.title, card?.summary, card?.pathname, card?.image]))
    .digest('hex');
  const resourceCard = card && {
    sourceId: id,
    title: card.title,
    summary: card.summary,
    pathname: card.pathname,
    image: card.image,
  };
  return { id, documentText, revision, factPassages, card: resourceCard, matchesQuery };
}

export type PublicSource = ReturnType<typeof projectPublicSource>;
