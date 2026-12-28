import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeShell, writeSnapshot } from '../scripts/snapshot.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
let folder;
afterEach(async () => { if (folder) await rm(folder, { recursive: true, force: true }); });

describe('Афлайн-зборка', () => {
  it('прывязвае кожны фрагмент і індэкс да метаданых. Калі не хапае файла, здымак не перапісваецца', async () => {
    folder = await mkdtemp(join(tmpdir(), 'elist-snapshot-'));
    const output = join(folder, 'snapshot.json');
    const index = JSON.stringify({ items: [1, 2, 3], chunk: 2 });
    await mkdir(join(folder, 'chunks'));
    await writeFile(join(folder, 'index.json'), index);
    await writeFile(join(folder, 'meta.json'), '{"total":3}');
    await writeFile(join(folder, 'chunks/0.json'), '[1,2]');
    await writeFile(join(folder, 'chunks/1.json'), '[3]');
    await writeSnapshot(folder);
    const original = await readFile(output, 'utf8');
    expect(JSON.parse(original)).toEqual({ meta: { total: 3 }, index: hash(index), chunks: [hash('[1,2]'), hash('[3]')] });
    await rm(join(folder, 'chunks/1.json'));
    await expect(writeSnapshot(folder)).rejects.toThrow();
    expect(await readFile(output, 'utf8')).toBe(original);
    await writeFile(join(folder, 'index.json'), '{"items":[1],"chunk":0}');
    await expect(writeSnapshot(folder)).rejects.toThrow(/індэкс/);
  });

  it('уключае хэшаваныя JS і CSS у абалонку, абнаўляе версію пры змене HTML', async () => {
    folder = await mkdtemp(join(tmpdir(), 'elist-worker-'));
    await mkdir(join(folder, 'assets'));
    const html = join(folder, 'index.html');
    const sw = join(folder, 'sw.js');
    const template = new URL('../public/sw.js', import.meta.url);
    const emit = async () => {
      await copyFile(template, sw);
      await writeShell(folder);
      return JSON.parse((await readFile(sw, 'utf8')).match(/const BUILD = (\{.*\});/)[1]);
    };
    await expect(emit()).rejects.toThrow(/JS/);
    for (const name of ['assets/demo-abc.js', 'assets/demo-xyz.css', 'index.html', 'faq.html', 'faq-en.html',
      'manifest.webmanifest', 'favicon.ico', 'icon-96.png', 'icon-192.png', 'icon-512.png']) {
      await writeFile(join(folder, name), name);
    }
    const first = await emit();
    expect(first.files).toEqual(expect.arrayContaining(['assets/demo-abc.js', 'assets/demo-xyz.css', 'index.html']));
    expect(first.integrity).toHaveLength(first.files.length);
    expect(first.integrity[first.files.indexOf('index.html')]).toBe('sha256-' + Buffer.from(hash('index.html'), 'hex').toString('base64'));
    expect(await emit()).toEqual(first);
    await writeFile(html, 'абноўлена');
    expect((await emit()).version).not.toBe(first.version);
  });
});
