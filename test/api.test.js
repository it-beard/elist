import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { parseIndex } from '../src/lib/api.js';

// Радок індэкса: [тып, суд, дата, дададзена, выдалена, назва, id, артыкул, editOf, replacedBy, спіс (0/1/2), № у крыніцы]
const IDX = {
  chunk: 200,
  types: ['информационная продукция', 'экстремистское формирование', 'ст. 342 ук'],
  courts: ['суда ленинского района г.гродно', 'решение мвд', 'суда быховского района'],
  dates: { '2026-08-20': '20 августа 2026 20.08.2026' },
  items: [
    [0, 0, '2026-08-20', '', '', 'канал "свабода"', 'm1', 2, '', '', 0],
    [0, 0, '2026-08-20', '', '', 'стары радок без поля спіса', 'm2', 0],
    [1, 1, '2021-10-18', '', '', 'экстремистское формирование «dze.chat»', 'f1', 1, '', '', 1],
    [2, 2, '2022-03-23', '', '', 'ковалевский николай николаевич\nkavaleuski mikalai\n14.10.1983', 'p1', 1, '', '', 2, 1],
    [2, 2, '2026-09-04', '', '', 'байбак юрий юрьевич\nbaibak yury\n05.08.1969', 'p2', 2, '', '', 2, 0],
  ],
};

describe('parseIndex', () => {
  const { items, counts, chunkSize } = parseIndex(IDX);
  it('вызначае спіс, серыю статыстыкі і нумар у сваім спісе', () => {
    expect(chunkSize).toBe(200);
    expect(items.map((x) => x.list)).toEqual(['m', 'm', 'f', 'p', 'p']);
    expect(items.map((x) => x.art)).toEqual(['kgs', 'none', 'mvd', 'protest', 'speech']);
    // матэрыялы і фарміраванні — пазіцыя; фізічныя асобы — афіцыйны №, а без яго (свежае дапаўненне) — null:
    // пазіцыя супадала б з чужымі афіцыйнымі нумарамі
    expect(items.map((x) => x.n)).toEqual([1, 2, 1, 1, null]);
    expect(counts).toEqual({ m: 2, f: 1, p: 2, w: 0 });
  });
  it('радок пошуку змяшчае назву, тып, суд і дату словамі', () => {
    expect(items[0].h).toContain('20 августа 2026');
    expect(items[3].h).toContain('kavaleuski');
    expect(items[3].h).toContain('ст. 342 ук');
    expect(items[3].h).toContain('суда быховского района');
  });
});

const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const rows = [{ id: 'm1' }];
const snapshot = { index: digest(IDX), chunks: [digest(rows)], meta: { updated: '2026-12-01' } };
const json = data => new Response(JSON.stringify(data));

async function setup() {
  const versions = new Map();
  const cache = {
    match: async path => versions.get(path)?.clone(),
    put: async (path, response) => versions.set(path, response),
    keys: async () => [...versions.keys()].map(path => new Request(new URL(path, 'https://example.test/'))),
    delete: async req => versions.delete(req.url.replace('https://example.test', '')),
  };
  vi.stubGlobal('caches', { open: async () => cache });
  const network = vi.fn(async url => json(url.includes('snapshot') ? snapshot : url.includes('index') ? IDX : rows));
  vi.stubGlobal('fetch', network);
  return { ...await import('../src/lib/api.js'), network, versions };
}

describe('Здымак базы і афлайн-кэш', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('у кожнай версіі фрагмент у памяці адзін. Прымусовае абнаўленне таксама аб’ядноўвае запыты', async () => {
    const { network, fetchChunk, clearChunks } = await setup();
    const a = await fetchChunk(snapshot, 0);
    expect(network).toHaveBeenCalledOnce();
    expect(network.mock.calls[0][0]).toContain(snapshot.chunks[0]);
    expect(network.mock.calls[0][1].cache).toBe('no-store');
    const [b, c, d] = await Promise.all([1, 2, 3].map(() => fetchChunk(snapshot, 0, true)));
    expect(network).toHaveBeenCalledTimes(2);
    expect(b).toBe(c); expect(c).toBe(d);
    expect(b).not.toBe(a);
    expect(await fetchChunk(snapshot, 0)).toBe(b);
    expect(await fetchChunk(snapshot, 0, true)).toBe(b);
    clearChunks();
    await fetchChunk(snapshot, 0, true);
    expect(network).toHaveBeenCalledTimes(3);
    clearChunks();
    network.mockResolvedValueOnce(new Response('', { status: 503 }));
    await expect(fetchChunk(snapshot, 0, true)).rejects.toThrow(/503/);
    await expect(fetchChunk(snapshot, 0, true)).resolves.toEqual(rows);
  });

  it('праверка зноў патрабуе сувязі, пачатковае адкрыццё пазначае запасную копію', async () => {
    const { fetchDatabase, network, versions } = await setup();
    expect(await fetchDatabase()).toMatchObject({ stored: true, offline: false, available: 0 });
    expect(versions.size).toBe(2);
    network.mockRejectedValue(new Error('offline'));
    expect(await fetchDatabase()).toMatchObject({ stored: true, offline: true, meta: snapshot.meta });
    await expect(fetchDatabase(true)).rejects.toThrow('offline');
  });

  it('новы здымак з чужым індэксам не псуе папярэдні і не змешвае даныя', async () => {
    const { fetchDatabase, network, fetchChunk, versions } = await setup();
    await fetchDatabase();
    const other = { ...snapshot, index: digest({ ...IDX, chunk: 1 }), meta: { updated: '2026-12-02' } };
    network.mockResolvedValueOnce(json(other));
    await expect(fetchDatabase(true)).rejects.toThrow('Snapshot mismatch');
    network.mockResolvedValueOnce(json([{ id: 'm1', name: 'changed' }]));
    await expect(fetchChunk(snapshot, 0)).rejects.toThrow('Snapshot mismatch');
    expect(versions.size).toBe(2);
    network.mockRejectedValue(new Error('offline'));
    expect((await fetchDatabase()).meta).toEqual(snapshot.meta);
  });

  it('па згодзе можна спампаваць усе фрагменты. Пасля змены версіі састарэлыя знікаюць', async () => {
    const { saveAllChunks, fetchDatabase, fetchChunk, savedChunks, network, versions } = await setup();
    const progress = vi.fn();
    await fetchDatabase();
    await saveAllChunks(snapshot, progress, new AbortController().signal);
    expect(progress).toHaveBeenCalledWith(1);
    expect(await savedChunks(snapshot)).toBe(1);
    network.mockRejectedValue(new Error('offline'));
    expect(await fetchChunk(snapshot, 0)).toEqual(rows);
    const changed = { ...snapshot, chunks: [digest([{ id: 'new' }])] };
    network.mockResolvedValueOnce(json(changed));
    expect((await fetchDatabase(true)).available).toBe(0);
    expect(versions.size).toBe(2);
    await expect(fetchChunk(changed, 0)).rejects.toThrow('offline');
  });

  it('адмова кэша не ламае звычайны пошук і не абяцае афлайн-доступ', async () => {
    const { fetchDatabase } = await setup();
    vi.stubGlobal('caches', { open: async () => { throw new Error('denied'); } });
    expect(await fetchDatabase()).toMatchObject({ stored: false, offline: false });
  });
});
