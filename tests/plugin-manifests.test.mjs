import { expect, test } from 'bun:test';
import manualPlugin from '../omp-di18n/index.ts';

const rootManifestUrl = new URL('../package.json', import.meta.url);
const nestedManifestUrl = new URL('../omp-di18n/package.json', import.meta.url);
const marketplaceUrl = new URL('../.omp-plugin/marketplace.json', import.meta.url);

test('root manifest is the single installable extension definition', async () => {
  const root = await Bun.file(rootManifestUrl).json();
  expect(root.name).toBe('omp-di18n');
  expect(root.author).toBe('Ronifue');
  expect(root.omp.description).toBeTruthy();
  expect(root.omp.extensions).toHaveLength(1);
  expect(await Bun.file(nestedManifestUrl).exists()).toBe(false);
  const extensionUrl = new URL(root.omp.extensions[0], rootManifestUrl);
  expect(await Bun.file(extensionUrl).exists()).toBe(true);
  expect(manualPlugin).toBe(require(Bun.fileURLToPath(extensionUrl)).default);
  expect(await Bun.file(new URL('omp-di18n.zh-CN.json', extensionUrl)).exists()).toBe(true);
});

test('marketplace delegates version and install root to the canonical manifest', async () => {
  const marketplace = await Bun.file(marketplaceUrl).json();
  const root = await Bun.file(rootManifestUrl).json();
  const plugin = marketplace.plugins.find(candidate => candidate.name === 'omp-di18n');
  expect(marketplace.owner.name).toBe(root.author);
  expect(plugin.author.name).toBe('Ronifue');
  expect(plugin.source).toBe('./');
  expect(marketplace.metadata.version).toBeUndefined();
  expect(plugin.version).toBeUndefined();
  const pluginManifestUrl = new URL(`../${plugin.source}package.json`, import.meta.url);
  expect(await Bun.file(pluginManifestUrl).exists()).toBe(true);
  expect((await Bun.file(pluginManifestUrl).json()).version).toBe(root.version);
});
