import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

/** Адзіны здымак для кліента. Старыя data/meta.json і data/index.json застаюцца сумяшчальнымі. */
export async function writeSnapshot(out) {
  const meta = JSON.parse(await readFile(join(out, 'meta.json'), 'utf8'));
  const index = await readFile(join(out, 'index.json'));
  const { items, chunk } = JSON.parse(index);
  if (!Array.isArray(items) || !items.length || !Number.isSafeInteger(chunk) || chunk < 1) {
    throw new Error('Пашкоджаны індэкс базы');
  }
  const chunks = [];
  for (let n = 0; n * chunk < items.length; n++) {
    chunks.push(sha(await readFile(join(out, 'chunks', n + '.json'))));
  }
  await writeFile(join(out, 'snapshot.json'), JSON.stringify({ meta, index: sha(index), chunks }));
}

/** Падчас зборкі Vite імёны JS і CSS ужо вядомыя. Змяняем толькі гатовы dist/sw.js. */
export async function writeShell(dir) {
  const workerPath = join(dir, 'sw.js');
  const template = await readFile(workerPath, 'utf8');
  const assets = (await readdir(join(dir, 'assets'))).filter(name => /\.(?:js|css)$/.test(name)).sort().map(name => 'assets/' + name);
  if (!assets.some(name => name.endsWith('.js')) || !assets.some(name => name.endsWith('.css'))) {
    throw new Error('Для афлайн-рэжыму патрэбныя гатовыя JS і CSS');
  }
  const pages = ['index.html', 'faq.html', 'faq-en.html', 'manifest.webmanifest', 'favicon.ico', 'icon-96.png', 'icon-192.png', 'icon-512.png'];
  const files = [...pages, ...assets];
  const hashes = await Promise.all(files.map(async file => sha(await readFile(join(dir, file)))));
  const integrity = hashes.map(hash => 'sha256-' + Buffer.from(hash, 'hex').toString('base64'));
  const version = sha(template + hashes.join(''));
  if (!template.includes('/*ELIST_BUILD*/ null')) throw new Error('У sw.js няма месца для версіі зборкі');
  await writeFile(workerPath, template.replace('/*ELIST_BUILD*/ null', () => JSON.stringify({ files, integrity, version })));
}
