const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');

const exporter = join(__dirname, 'export-homepage-avatar-sources.mjs');
const run = (...args) => spawnSync(process.execPath, [exporter, ...args], { encoding: 'utf8' });
const inventoryRun = run();
assert.equal(inventoryRun.status, 0, inventoryRun.stderr);
assert.equal(inventoryRun.stdout, run().stdout);

const inventory = JSON.parse(inventoryRun.stdout);
const expectedSources = [
  ['service:animation', '/services/animation/', /Lottie Files/],
  ['service:brand-identity', '/services/brand-identity/', /Brand Guidelines, Packaging/],
  ['service:content-strategy', '/services/content-strategy/', /SEO refinement, internal linking, and performance tracking/],
  ['service:social-media', '/services/social-media/', /Community Management, Analytics, Paid Social/],
  ['service:video-production', '/services/video-production/', /Scriptwriting, storyboarding, location scouting, and crew assembly/],
  ['service:web-design', '/services/web-design/', /SEO Optimization, CMS Integration/],
  ['case:hayat-clinic', '/case-studies/hayat-clinic/', /appointment and communication workflows/],
  ['case:nopeca', '/case-studies/nopeca/', /UX Strategy, Web Design, Next\.js Build, SEO/],
  ['case:ordonnox', '/case-studies/ordonnox/', /AI-assisted healthcare administration platform/],
  ['case:savana-lounge', '/case-studies/savana-lounge/', /independent restaurant and cocktail lounge in Guildford/],
  ['case:voxbridge', '/case-studies/voxbridge/', /enrolment, scheduling, student progress and payment workflows/],
  ['public:events', '/events/corporate/', /photography and video for conferences.*schedule, rooms and priority moments/s],
  ['public:photoshoots', '/photoshoots/', /individual and group photography.*confirm the location, access and travel requirements in the quote/s],
];

assert.deepEqual(
  inventory.map(({ sourceId }) => sourceId).sort(),
  expectedSources.map(([sourceId]) => sourceId).sort(),
);
assert.equal(new Set(inventory.map(({ sourceId }) => sourceId)).size, inventory.length);
assert.equal(inventory.some(({ sourceId }) => sourceId.startsWith('faq:')), false);

for (const [sourceId, pathname, approvedDetail] of expectedSources) {
  const source = inventory.find((entry) => entry.sourceId === sourceId);
  assert.match(source.sourceRevision, /^[a-f0-9]{64}$/);
  assert.equal(source.filename, `${sourceId.replace(':', '-')}-${source.sourceRevision}.md`);
  assert.equal(source.canonicalUrl, `https://wetrends.co.uk${pathname}`);

  const document = run('--source', sourceId);
  assert.equal(document.status, 0, document.stderr);
  assert.match(document.stdout, approvedDetail);
  assert.doesNotMatch(document.stdout, /approvalReference|\/videos\/|\/images\/|\/gallery\/|\/events\/client\/|Endless Creative|with consultation details agreed for each project/);
}
assert.notEqual(run('--source', 'case:unpublished-education').status, 0);
assert.notEqual(run('--source', 'faq:pricing').status, 0);

const checksForExpandedFacts = [
  ['service:video-production', /Formats and cut-downs.*Scope, review rounds and delivery dates are agreed/s],
  ['service:brand-identity', /Brand identity is the visual system/],
  ['service:web-design', /Layouts and interactions are designed for small screens/],
  ['service:social-media', /Campaign goals, tracking and reporting are agreed before launch/],
  ['service:animation', /Motion systems can be adapted for web, presentations and social formats/],
  ['service:content-strategy', /Answer Engine Optimisation \(AEO\)/],
  ['case:nopeca', /Nopeca project details: London, UK, 2026/],
  ['public:events', /Can you deliver images during the event\?\nAdd fast previews/],
  ['public:photoshoots', /Clear usage and deliverables in the quote.*Real galleries published only with client permission/s],
];
for (const [sourceId, facts] of checksForExpandedFacts) {
  const document = run('--source', sourceId);
  assert.equal(document.status, 0, document.stderr);
  assert.match(document.stdout, facts);
  assert.doesNotMatch(document.stdout, /£3,000|£15,000|6 to 12 weeks/);
}

console.log('PASS deterministic homepage Avatar export for six services, five cases, Corporate Events and Photoshoots');
