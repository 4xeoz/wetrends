import 'server-only';

import { createHash } from 'node:crypto';
import { servicesData } from '@/lib/services-data';

const service = servicesData['web-design'];
const facts = service.description;

export const initialResource = {
  id: 'service:web-design',
  pathname: '/services/web-design/',
  facts,
  revision: createHash('sha256').update(facts).digest('hex'),
};

export function isInitialResourceQuery(query: string) {
  return /\b(web design|web development|custom websites?|e-commerce|next\.js)\b/i.test(query);
}
