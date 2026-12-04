import { eventAndPhotoshootSearchFixtures } from './event-and-photoshoot-search-fixtures';
import { asksOnlyForUnpublishedCommitment } from './question-scope';

type SubstituteSearchFixture = {
  query: RegExp;
  sourceId: string;
  passage: RegExp;
};

const searchFixtures: readonly SubstituteSearchFixture[] = [
  ...eventAndPhotoshootSearchFixtures,
  { query: /\b(savana lounge|restaurant brand)\b/i, sourceId: 'case:savana-lounge', passage: /published WeTrends case study/ },
  { query: /\bvoxbridge\b/i, sourceId: 'case:voxbridge', passage: /published WeTrends case study/ },
  { query: /\bhayat clinic\b/i, sourceId: 'case:hayat-clinic', passage: /published WeTrends case study/ },
  { query: /\bordonnox\b/i, sourceId: 'case:ordonnox', passage: /published WeTrends case study/ },
  // A close education result for an unsupported admissions question tests the live scope guard.
  { query: /\b(education|educational|nopeca|schools?|universit(?:y|ies)|admissions?)\b/i, sourceId: 'case:nopeca', passage: /published WeTrends case study/ },
  { query: /\b(launch|deploy)\b.*\b(websites?|sites?|web design)\b|\b(websites?|sites?|web design)\b.*\b(launch|deploy)\b/i, sourceId: 'service:web-design', passage: /process, Launch:/ },
  { query: /\b(cms|content management)\b/i, sourceId: 'service:web-design', passage: /CMS Integration/ },
  { query: /\b(web design|web development|websites?)\b/i, sourceId: 'service:web-design', passage: /custom websites, e-commerce and Next\.js applications/ },
  { query: /\b(video production|brand films?|drone|film crew)\b/i, sourceId: 'service:video-production', passage: /capabilities:/ },
  { query: /\b(brand identity|brand guidelines|logo design|packaging)\b/i, sourceId: 'service:brand-identity', passage: /capabilities:/ },
  { query: /\b(social media|paid social|community management)\b/i, sourceId: 'service:social-media', passage: /capabilities:/ },
  { query: /\b(animation|lottie|explainers?|motion design)\b/i, sourceId: 'service:animation', passage: /capabilities:/ },
  { query: /\b(seo|content strategy|editorial|copywriting)\b/i, sourceId: 'service:content-strategy', passage: /capabilities:/ },
];

export function getSubstituteSearchFixtures(query: string) {
  if (asksOnlyForUnpublishedCommitment(query)) return [];
  const matches = searchFixtures.filter((fixture) => fixture.query.test(query));
  // Fixtures simulate a ranked result list with one passage per document.
  return matches.filter((fixture, index) => matches.findIndex(({ sourceId }) => sourceId === fixture.sourceId) === index);
}
