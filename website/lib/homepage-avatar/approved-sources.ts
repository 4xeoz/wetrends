import { caseSources } from './case-sources';
import { eventAndPhotoshootSources } from './event-and-photoshoot-sources';
import { serviceSources } from './service-sources';
import type { PublicSource } from './source-projection';

export const approvedSources: readonly PublicSource[] = [
  ...serviceSources,
  ...caseSources,
  ...eventAndPhotoshootSources,
];
