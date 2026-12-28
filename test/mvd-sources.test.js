import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormatError, hash } from '../scripts/common.mjs';
import { latestEntry, mvdVersion, resolveMvd, withoutPrivateFields } from '../scripts/source-policy.mjs';
import { findXlsxUrl } from '../scripts/update-formations.mjs';
import { findPersonDocs, partsProblem } from '../scripts/update-persons.mjs';

const page = 'https://www.mvd.gov.by/ru/news/8642';
const xlsx = '<a href="/abc.xlsx?v=1">Перечень формирований</a>';
const doc = (file, n) => `<a href="/${file}.doc?rev=1">Перечень граждан ${n ? 'Часть ' + n : ''}</a>`;

describe('Старонка МУС', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('прымае параметры файлаў і дубль спасылкі, адхіляе неадназначны выбар XLSX', () => {
    expect(findXlsxUrl(xlsx + xlsx + '<a href="/other.xlsx">Іншае</a>', page)).toBe('https://www.mvd.gov.by/abc.xlsx?v=1');
    expect(() => findXlsxUrl(xlsx + xlsx.replace('abc', 'xyz'), page)).toThrow(FormatError);
    expect(() => findXlsxUrl('<a href="/1.xlsx">1</a><a href="/2.xlsx">2</a>', page)).toThrow(FormatError);
  });

  it('сартуе часткі па нумары, не прымае пропуск, паўтор нумара ці змяшаную нумарацыю', () => {
    const first = doc('a', 1);
    expect(findPersonDocs(doc('b', 2) + first + first, page).map(d => d.url)).toEqual([
      'https://www.mvd.gov.by/a.doc?rev=1', 'https://www.mvd.gov.by/b.doc?rev=1',
    ]);
    for (const n of [3, 1, null]) expect(() => findPersonDocs(first + doc('b', n), page)).toThrow(FormatError);
  });

  it('пасля збою прэрэндэру чытае звычайны HTML, без пазнакі запасной крыніцы', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(new Response(xlsx));
    vi.stubGlobal('fetch', fetch);
    const result = await resolveMvd('formations', findXlsxUrl, async url => [url]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([page + '?_escaped_fragment_=', page]);
    expect(result).toEqual({ sourcePage: page, fallback: false, files: ['https://www.mvd.gov.by/abc.xlsx?v=1'] });
  });

  it('пасля збояў пераходзіць на дазволенае люстэрка і прыбірае параметры з публічнага адраса', async () => {
    vi.stubEnv('PERSONS_SOURCE', '');
    vi.stubEnv('MVD_MIRROR', 'https://mvd.gov.by/backup?rev=2');
    const fetch = vi.fn(async url => new URL(url).pathname === '/backup'
      ? new Response(doc('a', 1)) : new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const result = await resolveMvd('persons', findPersonDocs, async docs => docs.map(d => d.url));
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(result).toEqual({ fallback: true, sourcePage: 'https://mvd.gov.by/backup', files: ['https://mvd.gov.by/a.doc?rev=1'] });
  });

  it('пры памылцы фармату спампаванага файла спыняецца да люстэрка', async () => {
    vi.stubEnv('MVD_MIRROR', 'https://mvd.gov.by/backup');
    const fetch = vi.fn(async () => new Response(xlsx));
    vi.stubGlobal('fetch', fetch);
    const load = async () => { throw new FormatError('Няправільны файл'); };
    await expect(resolveMvd('formations', findXlsxUrl, load)).rejects.toThrow(FormatError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('калі абодва варыянты старонкі недаступныя, не бярэ ранейшыя файлы', async () => {
    vi.stubEnv('PERSONS_SOURCE', '');
    vi.stubEnv('MVD_MIRROR', '');
    const fetch = vi.fn().mockRejectedValue(new Error('timeout'));
    const load = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(resolveMvd('persons', findPersonDocs, load)).rejects.toThrow('timeout');
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(load).not.toHaveBeenCalled();
  });
});

describe('Версія пераліку МУС', () => {
  const now = '2026-12-28T12:00:00.000Z';
  const meta = {
    updated: '2026-09-25', checked: '2026-12-27', checkedAt: '2026-12-27T09:00:00.000Z',
    lastSuccessAt: '2026-10-22T09:22:58.957Z', sourceError: 'timeout', failingSince: '2026-10-22',
  };
  const db = [{ id: 'a', date: '2026-09-04' }, { id: 'b', date: '2026-09-18' }];
  const files = [{ buf: Buffer.from('doc') }];
  const input = { kind: 'persons', db, parsed: db, meta, files, now, manual: false };

  it('для фарміраванняў бярэ дату ўключэння, для асоб дату запісу, прапускае выдаленых', () => {
    const rows = [...db, { date: '2026-08-01', included: '2026-10-01' }, { date: '2026-11-01', removed: '2026-12-01' }];
    expect(latestEntry(rows, 'formations')).toBe('2026-10-01');
    expect(latestEntry(rows, 'persons')).toBe('2026-09-18');
  });

  it('спыняе імпарт ранейшых DOC нават пры страце менш за 2 % апошняй часткі', () => {
    expect(partsProblem([1466, 1415, 1583, 2410], [1466, 1415, 1583, 2440])).toBeNull();
    for (const manual of [true, false]) {
      expect(() => mvdVersion({ ...input, manual, parsed: [db[0]] })).toThrow(FormatError);
      expect(() => mvdVersion({ ...input, manual, parsed: [db[1]] })).toThrow(FormatError);
    }
  });

  it('правярае дату захавання XLSX, дату кожнай часткі і даты з будучыні', () => {
    const newer = [...db, { id: 'c', date: '2026-12-23' }];
    for (const manual of [true, false]) {
      for (const modified of ['2026-08-01', '2026-12-29', '2026-11-31']) {
        expect(() => mvdVersion({ ...input, parsed: newer, kind: 'formations', manual, modified })).toThrow(FormatError);
      }
    }
    const part = day => ({ ...files[0], res: { headers: new Headers({ 'last-modified': day }) } });
    const oldFirst = [part('2026-08-01'), part('2026-12-23')];
    expect(() => mvdVersion({ ...input, files: oldFirst, parsed: newer,
      meta: { ...meta, fileDates: ['2026-09-01', '2026-09-18'] } })).toThrow(FormatError);
    const futureFirst = [part('2026-12-29'), part('2026-12-23')];
    expect(() => mvdVersion({ ...input, files: futureFirst, parsed: newer })).toThrow(FormatError);
    expect(() => mvdVersion({ ...input, parsed: [{ id: 'z', date: '2026-12-29' }] })).toThrow(FormatError);
  });

  it('паспяховая праверка люстэрка не змяняе час апошняга адказу першакрыніцы', () => {
    const version = mvdVersion({ ...input, fallback: true });
    expect(version).toMatchObject({ checkedAt: now, mirrorCheckedAt: now, lastSuccessAt: meta.lastSuccessAt });
    expect(mvdVersion({ ...input, fallback: true, meta: { ...meta, lastSuccessAt: null } }).lastSuccessAt).toBeNull();
  });

  it('ручны імпарт свежага файла не выдае сябе за аднаўленне сувязі', () => {
    const parsed = [...db, { id: 'c', date: '2026-12-20' }];
    const version = mvdVersion({ ...input, manual: true, parsed });
    expect(version).toMatchObject({
      sourceError: meta.sourceError, failingSince: meta.failingSince, checked: meta.checked, checkedAt: meta.checkedAt,
      lastSuccessAt: meta.lastSuccessAt, importedAt: now, latestEntry: '2026-12-20', publicationStale: false,
      fileHashes: [hash(files[0].buf)],
    });
  });

  it('адрознівае стары змест ад недаступнай крыніцы і адхіляе непацверджаную ручную замену', () => {
    const version = mvdVersion(input);
    expect(version).toMatchObject({ checkedAt: now, lastSuccessAt: now, sourceError: null, publicationStale: true });
    expect(() => mvdVersion({ ...input, manual: true })).toThrow(FormatError);
    expect(() => mvdVersion({ ...input, manual: true, meta: { ...meta, fileHashes: [hash('other')] } })).toThrow(FormatError);
  });

  it('папярэджвае пра нязменную публікацыю толькі пасля 30 поўных дзён', () => {
    const version = date => mvdVersion({ ...input, meta: { ...meta, lastPublicationChange: date } });
    expect(version('2026-11-28').publicationStale).toBe(false);
    expect(version('2026-11-27').publicationStale).toBe(true);
  });

  it('прыбірае прыватныя палі з актыўных і выдаленых запісаў асоб', () => {
    const rows = [{ ...db[0], address: 'адрас', info: 'статус' }, { ...db[1], removed: '2026-10-01', info: '' }];
    expect(withoutPrivateFields(rows)).toEqual([db[0], { ...db[1], removed: '2026-10-01' }]);
  });
});
