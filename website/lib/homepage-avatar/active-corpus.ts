import 'server-only';

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { approvedSources } from './approved-sources';
import { EVENT_ID_PATTERN, UUID_PATTERN } from './contract';
import type { PublicSource } from './source-projection';

const sourceBinding = z.object({
  sourceId: z.string().regex(EVENT_ID_PATTERN),
  documentId: z.string().regex(UUID_PATTERN),
  sourceRevision: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export type ActiveSourceBinding = z.infer<typeof sourceBinding>;

export type ActiveCorpus = {
  revision: string;
  sourcesByDocument: ReadonlyMap<string, PublicSource>;
};

export function resolveActiveCorpus(knowledgeGroupId: string, bindings: unknown): ActiveCorpus | null {
  const parsed = z.array(sourceBinding).min(1).max(approvedSources.length).safeParse(bindings);
  if (!parsed.success) return null;

  const sourcesByDocument = new Map<string, PublicSource>();
  const sourceIds = new Set<string>();
  const approved = new Map(approvedSources.map((source) => [source.id, source]));
  const sorted = parsed.data.sort((left, right) => left.sourceId.localeCompare(right.sourceId));
  for (const { sourceId, documentId, sourceRevision } of sorted) {
    const source = approved.get(sourceId);
    if (!source || source.revision !== sourceRevision || sourceIds.has(sourceId) ||
      sourcesByDocument.has(documentId.toLowerCase())) return null;
    sourceIds.add(sourceId);
    sourcesByDocument.set(documentId.toLowerCase(), source);
  }

  const revision = createHash('sha256')
    .update(JSON.stringify([knowledgeGroupId, sorted.map(({ sourceId, documentId, sourceRevision }) =>
      [sourceId, documentId.toLowerCase(), sourceRevision])]))
    .digest('hex');
  return { revision, sourcesByDocument };
}
