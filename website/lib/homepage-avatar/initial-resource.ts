import { servicesData } from '../services-data';
import { projectPublicSource } from './source-projection';

const service = servicesData['web-design'];

export const initialResource = projectPublicSource({
  id: 'service:web-design',
  heading: service.title,
  facts: service.description,
  matchesQuery: (query) => !/\b(admissions?|case stud(?:y|ies)|examples?|portfolio)\b/i.test(query) &&
    /\b(web design|web development|custom websites?|e-commerce|next\.js)\b/i.test(query),
});
