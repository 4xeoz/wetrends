import { registerHooks } from 'node:module';
import { extname } from 'node:path';

// Read the same extensionless TypeScript modules used by Next.js.
const loader = registerHooks({
  resolve(specifier, context, nextResolve) {
    const path = specifier.startsWith('.') && !extname(specifier) ? `${specifier}.ts` : specifier;
    const resolution = nextResolve(path, context);
    return resolution.url.endsWith('.ts') ? { ...resolution, format: 'module-typescript' } : resolution;
  },
});
const { approvedSources } = await import('../lib/homepage-avatar/approved-sources.ts');
loader.deregister();

const [option, sourceId, ...extra] = process.argv.slice(2);
if (option === undefined) {
  const inventory = approvedSources.map(({ id, revision, card }) => ({
    sourceId: id,
    sourceRevision: revision,
    canonicalUrl: card ? new URL(card.pathname, 'https://wetrends.co.uk').href : null,
    filename: `${id.replace(':', '-')}-${revision}.md`,
  }));
  process.stdout.write(`${JSON.stringify(inventory, null, 2)}\n`);
} else {
  const source = approvedSources.find(({ id }) => id === sourceId);
  if (option !== '--source' || !source || extra.length) {
    console.error('Usage: node scripts/export-homepage-avatar-sources.mjs [--source <approved source ID>]');
    process.exitCode = 1;
  } else {
    process.stdout.write(source.documentText);
  }
}
