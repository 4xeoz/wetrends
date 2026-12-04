import 'server-only';

import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { approvedSources } from './approved-sources';
import { EVENT_ID_PATTERN, UUID_PATTERN } from './contract';
import type { PublicSource } from './source-projection';

const sourceBinding = z.object({
  sourceId: z.string().regex(EVENT_ID_PATTERN),
  documentId: z.string().regex(UUID_PATTERN),
  sourceRevision: z.string().regex(/^[a-f0-9]{64}$/),
  expiresAt: z.string().datetime({ offset: true }).optional(),
}).strict();

const manifest = z.object({
  revision: z.string().uuid(),
  verifiedKnowledgeGroupId: z.string().nullable(),
  bindings: z.unknown(),
}).strict();
const MAX_MANIFEST_BYTES = 16_384;

export type ActiveCorpus = {
  revision: string;
  sourcesByDocument: ReadonlyMap<string, PublicSource>;
};

export function resolveActiveCorpus(
  knowledgeGroupId: string,
  bindings: unknown,
  { snapshotRevision, allowExpiredSubset = false }: { snapshotRevision?: string; allowExpiredSubset?: boolean } = {},
): ActiveCorpus | null {
  const parsed = z.array(sourceBinding).min(1).max(approvedSources.length).safeParse(bindings);
  if (!parsed.success) return null;

  const sourcesByDocument = new Map<string, PublicSource>();
  const sourceIds = new Set<string>();
  const documentIds = new Set<string>();
  const approved = new Map(approvedSources.map((source) => [source.id, source]));
  const sorted = parsed.data.sort((left, right) => left.sourceId.localeCompare(right.sourceId));
  const now = Date.now();
  const activeBindings = [];
  for (const { sourceId, documentId, sourceRevision, expiresAt } of sorted) {
    const source = approved.get(sourceId);
    const normalizedDocumentId = documentId.toLowerCase();
    if (!source || source.revision !== sourceRevision || sourceIds.has(sourceId) ||
      documentIds.has(normalizedDocumentId)) return null;
    sourceIds.add(sourceId);
    documentIds.add(normalizedDocumentId);
    if (expiresAt !== undefined && !(Date.parse(expiresAt) > now)) {
      if (!allowExpiredSubset) return null;
      continue;
    }
    sourcesByDocument.set(normalizedDocumentId, source);
    activeBindings.push([sourceId, normalizedDocumentId, sourceRevision, expiresAt]);
  }
  if (sourcesByDocument.size === 0) return null;

  const revision = createHash('sha256')
    .update(JSON.stringify([knowledgeGroupId, snapshotRevision, activeBindings]))
    .digest('hex');
  return { revision, sourcesByDocument };
}

export function readActiveCorpus(path: string, knowledgeGroupId: string, allowExpiredSubset: boolean): ActiveCorpus | null {
  if (!isAbsolute(path)) return null;
  let file: number | undefined;
  try {
    file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const stat = fstatSync(file);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_MANIFEST_BYTES) return null;
    const snapshot = manifest.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    if (!snapshot.success || snapshot.data.verifiedKnowledgeGroupId !== knowledgeGroupId) return null;
    return resolveActiveCorpus(knowledgeGroupId, snapshot.data.bindings, {
      snapshotRevision: snapshot.data.revision,
      allowExpiredSubset,
    });
  } catch {
    return null;
  } finally {
    if (file !== undefined) closeSync(file);
  }
}
