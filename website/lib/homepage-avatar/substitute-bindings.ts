import { createHash } from 'node:crypto';
import { approvedSources } from './approved-sources';

const SUBSTITUTE_ID_PREFIX = 'aaaaaaaa-0000-4000-8000-';
export const SUBSTITUTE_KNOWLEDGE_GROUP_ID = `${SUBSTITUTE_ID_PREFIX}000000000004`;

export function substituteDocumentId(sourceId: string) {
  const suffix = createHash('sha256').update(sourceId).digest('hex').slice(0, 12);
  return `${SUBSTITUTE_ID_PREFIX}${suffix}`;
}

export function isSubstituteId(id: string) {
  return id.toLowerCase().startsWith(SUBSTITUTE_ID_PREFIX);
}

export function substituteSourceBindings() {
  return approvedSources.map(({ id, revision }) => ({
    sourceId: id,
    documentId: substituteDocumentId(id),
    sourceRevision: revision,
  }));
}
