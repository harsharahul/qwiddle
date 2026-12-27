// Produces dist/, the exact set of files a Docklets worker needs. Client files
// become string modules because a worker can only load JavaScript modules.
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const MAP_KEYS = ['MAP_STYLE_URL', 'MAP_TILES_URL', 'MAP_GLYPHS_URL', 'MAP_ATTRIBUTION'];

export async function build() {
  try { process.loadEnvFile(new URL('.env', root)); } catch { /* .env is optional */ }
  const dist = new URL('dist/', root);
  await rm(dist, { recursive: true, force: true });
  await mkdir(new URL('assets/', dist), { recursive: true });
  await cp(new URL('worker.js', root), new URL('worker.js', dist));
  await cp(new URL('lib/', root), new URL('lib/', dist), { recursive: true });
  for (const name of await readdir(new URL('public/', root))) {
    const source = await readFile(new URL('public/' + name, root), 'utf8');
    if (source.includes('`') || source.includes('${')) throw new Error(name + ': client files cannot contain backticks or template placeholders.');
    await writeFile(new URL('assets/' + name + '.js', dist), 'export default String.raw`' + source + '`;\n');
  }
  const app = JSON.parse(await readFile(new URL('app.json', root), 'utf8'));
  const env = Object.fromEntries(MAP_KEYS.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  if (Object.keys(env).length) app.env = env;
  await writeFile(new URL('app.json', dist), JSON.stringify(app) + '\n');

  const names = (await readdir(dist, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
  let bytes = 0;
  for (const f of names) bytes += (await stat(f.parentPath + '/' + f.name)).size;
  if (names.length > 50 || bytes > 1048576) throw new Error('dist/ is over the Docklets worker limit of 50 files and 1 MiB.');
  return { files: names.length, bytes };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { files, bytes } = await build();
  console.log('Built dist/: ' + files + ' files, ' + Math.round(bytes / 1024) + ' KB');
}
