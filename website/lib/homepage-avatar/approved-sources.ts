import { nopecaSource } from './case-sources';
import { eventAndPhotoshootSources } from './event-and-photoshoot-sources';
import { initialResource } from './initial-resource';
import type { PublicSource } from './source-projection';

export const approvedSources: readonly PublicSource[] = [
  initialResource,
  ...(nopecaSource ? [nopecaSource] : []),
  ...eventAndPhotoshootSources,
];
