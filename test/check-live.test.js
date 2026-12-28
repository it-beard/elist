import { describe, expect, it } from 'vitest';
import { hash } from '../scripts/common.mjs';
import { checkLive } from '../scripts/check-live.mjs';
import { sets } from '../scripts/validate-data.mjs';

const now = Date.parse('2026-12-28T08:43:00.000Z');
const iso = offset => new Date(now + offset).toISOString();

function publication() {
  const part = () => ({ total: 1, checkedAt: iso(-3600_000) });
  const meta = { ...part(), ...Object.fromEntries(sets.slice(1).map(key => [key, part()])) };
  const site = {
    '': 'home', 'index.html': 'home', 'assets/index-test.js': 'JS', 'assets/index-test.css': 'CSS',
    'data/index.json': JSON.stringify({ chunk: 1, items: ['a', 'b'].map(id => [0, 0, 0, 0, 0, 0, id]) }),
    'data/chunks/0.json': '[{"id":"a"}]', 'data/chunks/1.json': '[{"id":"b"}]',
  };
  const files = ['index.html', 'assets/index-test.js', 'assets/index-test.css'];
  const hashes = files.map(file => hash(site[file]));
  const integrity = hashes.map(sum => 'sha256-' + Buffer.from(sum, 'hex').toString('base64'));
  const version = hash('const BUILD = /*ELIST_BUILD*/ null;' + hashes.join(''));
  site['sw.js'] = 'const BUILD = ' + JSON.stringify({ files, integrity, version }) + ';';
  function publish() {
    site['data/meta.json'] = JSON.stringify(meta);
    site['data/snapshot.json'] = JSON.stringify({
      meta, index: hash(site['data/index.json']), chunks: [hash(site['data/chunks/0.json']), hash(site['data/chunks/1.json'])],
    });
  }
  publish();
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init });
    const text = site[new URL(url).pathname.slice(1)];
    return new Response(text, { status: text == null ? 404 : 200 });
  };
  return { meta, site, publish, requests, run: () => checkLive({ fetchImpl, now }) };
}

describe('Праверка апублікаванага сайта', () => {
  it('правярае ўсе файлы па адрасах браўзера, не дазваляе перанакіраванні', async () => {
    const { run, requests, site } = publication();
    expect(await run()).toMatchObject({ warnings: [], errors: [] });
    expect(requests.map(({ url }) => new URL(url).pathname.slice(1)).sort()).toEqual(Object.keys(site).sort());
    for (const { url, init } of requests) {
      expect(url.startsWith('https://elist.itbeard.com/')).toBe(true);
      expect(init).toMatchObject({ cache: 'no-store', redirect: 'error' });
      if (/\/data\/(?:index|chunks)/.test(url)) expect(url).toMatch(/\?v=[a-f0-9]{64}$/);
    }
  });

  it('паказвае папярэджанні за збоі крыніц асобна ад спынення раскладу', async () => {
    const { run, meta, publish } = publication();
    meta.persons.sourceError = '\n::error::private';
    meta.formations.fallback = true;
    meta.wanted.publicationStale = true;
    Object.assign(meta.terror, { sourceDate: '2026-10-10', availableDate: '2026-12-11', pendingImport: true });
    publish();
    const result = await run();
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(4);
    expect(result.warnings.join(' ')).toContain('чакаецца файл ад 2026-12-11');
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('прымае межы 36 г і 15 хв, адхіляе пратэрмінаваныя, адсутныя і будучыя спробы', async () => {
    const { run, meta, publish } = publication();
    meta.checkedAt = iso(-36 * 3600_000);
    meta.wanted.checkedAt = iso(900_000);
    meta.formations.checkedAt = iso(-36 * 3600_000 - 1);
    meta.persons.checkedAt = iso(900_001);
    delete meta.terror.checkedAt;
    publish();
    const { errors } = await run();
    expect(errors.map(s => s.split(' ')[0])).toEqual(['formations', 'persons', 'terror']);
  });

  it.each(['data/index.json', 'data/chunks/1.json', 'assets/index-test.js', 'assets/index-test.css', 'index.html'])
  ('адхіляе падмену /%s', async path => {
    const { run, site } = publication();
    site[path] += ' ';
    expect((await run()).errors.join(' ')).toContain('SHA-256 для /' + path);
  });

  it('выяўляе стары дэплой без snapshot.json і захоўвае папярэджанні крыніц', async () => {
    const { run, site, meta, publish } = publication();
    meta.sourceError = 'збой';
    publish();
    delete site['data/snapshot.json'];
    const { warnings, errors } = await run();
    expect(errors).toEqual(['HTTP 404 для /data/snapshot.json']);
    expect(warnings).toHaveLength(1);
  });

  it('здымак патрабуе тых жа метаданых і парадку ID', async () => {
    const { run, site, publish } = publication();
    site['data/meta.json'] = site['data/meta.json'].replace('"total":1', '"total":2');
    expect((await run()).errors.join(' ')).toContain('Розныя метаданыя');
    site['data/chunks/1.json'] = site['data/chunks/0.json'];
    publish();
    expect((await run()).errors.join(' ')).toContain('не адпавядае індэксу');
  });

  it('не пераходзіць па выпадковых адрасах з маніфеста і не друкуе іх', async () => {
    const { run, site, requests } = publication();
    site['sw.js'] = site['sw.js'].replace('index.html', 'https://example.com/private');
    const result = await run();
    expect(result.errors.join(' ')).toContain('Пашкоджаны маніфест');
    expect(JSON.stringify({ result, requests })).not.toContain('private');
  });
});
