const BASE = `${import.meta.env.BASE_URL}data/`;
export const DATA_CACHE = 'elist-data:' + import.meta.env.BASE_URL;
const MANIFEST = BASE + 'snapshot.json';
const DIGEST = /^[a-f0-9]{64}$/;
const versioned = (file, hash) => BASE + file + '?v=' + hash;
const indexUrl = snapshot => versioned('index.json', snapshot.index);
const chunkUrl = (snapshot, n) => versioned('chunks/' + n + '.json', snapshot.chunks[n]);

// Адкрываем кэш толькі раз. Пасля «Ачысціць усё» нават позні адказ не створыць яго зноў.
let cachePromise;
let closed = false;
const requests = new Set();
function storage() {
  if (closed) return null;
  try { return cachePromise ??= caches.open(DATA_CACHE).catch(() => null); }
  catch { return null; } // адключаны Cache API або прыватны рэжым
}

export async function stopDataCache() {
  closed = true;
  for (const controller of requests) controller.abort();
  clearChunks();
  await cachePromise;
}

async function fromNetwork(url) {
  if (closed) throw new Error('Closed');
  const controller = new AbortController();
  requests.add(controller);
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return await response.arrayBuffer();
  } finally {
    requests.delete(controller);
    clearTimeout(timeout);
  }
}

const decode = bytes => JSON.parse(new TextDecoder().decode(bytes));
async function verified(bytes, expected) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(digest, n => n.toString(16).padStart(2, '0')).join('') !== expected) {
    throw new Error('Snapshot mismatch');
  }
  return decode(bytes);
}

async function store(cache, url, bytes) {
  if (!cache || closed) return false;
  try {
    await cache.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/json' } }));
    return true;
  } catch { return false; } // няма месца: пакідаем онлайн-пошук
}

/** Хэш прывязвае змесціва да здымка нават пры змене дэплою паміж двума запытамі. */
async function resource(cache, url, digest, { offline = false, reload = false } = {}) {
  if (!reload && cache) {
    try {
      const hit = await cache.match(url);
      if (hit) return { data: await verified(await hit.arrayBuffer(), digest), saved: true };
    } catch { /* пашкоджаная копія: паўтор з сеткі */ }
  }
  if (offline || closed) throw new Error('No matching offline copy');
  const bytes = await fromNetwork(url);
  const data = await verified(bytes, digest);
  const saved = await store(cache, url, bytes);
  return { data, saved };
}

function manifest(bytes) {
  const snap = decode(bytes);
  if (!snap.meta || !DIGEST.test(snap.index) || !Array.isArray(snap.chunks) || !snap.chunks.every(hash => DIGEST.test(hash))) {
    throw new Error('Invalid snapshot');
  }
  return snap;
}

async function load(cache, bytes, offline) {
  const snapshot = manifest(bytes);
  const { data, saved } = await resource(cache, indexUrl(snapshot), snapshot.index, { offline });
  const result = parseIndex(data);
  if (snapshot.chunks.length !== Math.ceil(result.items.length / result.chunkSize)) throw new Error('Incomplete snapshot');
  // Новы паказальнік публікуецца толькі пасля праверанага індэкса.
  const stored = saved && (offline || await store(cache, MANIFEST, bytes));
  const keys = stored ? await cache.keys().catch(() => []) : [];
  const keep = new Set([MANIFEST, indexUrl(snapshot), ...snapshot.chunks.map((_, n) => chunkUrl(snapshot, n))]);
  let available = 0;
  for (const key of keys) {
    const url = new URL(key.url);
    const path = url.pathname + url.search;
    if (keep.has(path)) {
      if (path.startsWith(BASE + 'chunks/')) available++;
    } else if (!offline) await cache.delete(key).catch(() => {});
  }
  return { ...result, meta: snapshot.meta, snapshot, stored, available, offline };
}

/** Ручная ці фонавая пераправерка патрабуе адказу сервера. Толькі першы запуск мае запасную копію. */
export async function fetchDatabase(refresh = false) {
  const cache = await storage();
  try {
    return await load(cache, await fromNetwork(MANIFEST), false);
  } catch (error) {
    if (closed || refresh || !cache) throw error;
    const fallback = await cache.match(MANIFEST).catch(() => null);
    if (!fallback) throw error;
    return load(cache, await fallback.arrayBuffer(), true);
  }
}

/**
 * Код у слоце «артыкул» → назва серыі статыстыкі (гл. stats.js): матэрыялы — артыкул, фарміраванні — хто прыняў
 * рашэнне, фізічныя асобы — група артыкулаў КК (гл. person.js; 4 — запіс пераліку КДБ «датычных да тэрарыстычнай
 * дзейнасці», якога няма ў пераліку МУС), вышук РФ — ведамства-ініцыятар (гл. wanted.js).
 */
const ART = { 1: 'gpk', 2: 'kgs' }, DEC = { 1: 'mvd', 2: 'kgb', 3: 'court' }, PSER = { 1: 'protest', 2: 'speech', 3: 'ext', 4: 'terror' }, WSER = { 1: 'wmvd', 2: 'wkgk', 3: 'wkgb' };
const LIST = { 1: 'f', 2: 'p', 3: 'w' };

/**
 * Індэкс → масіў зручных для пошуку аб’ектаў. list: 'm' — матэрыял, 'f' — экстрэмісцкае фарміраванне,
 * 'p' — фізічная асоба, 'w' — вышук РФ (у старым кэшы поля няма — усё матэрыялы); n — нумар у сваім спісе: для матэрыялаў
 * і фарміраванняў — пазіцыя ў публікацыі, для фізічных асоб — афіцыйны № з крыніцы або null (свежае дапаўненне,
 * якому МУС нумар яшчэ не даў: пазіцыя тут не падыходзіць, бо супадала б з чужымі нумарамі), для вышуку РФ — null
 * (нумароў у крыніцы няма). У спісе асоб 13-ы слот радка: для запісу пераліку КДБ — id запісу МУС пра таго ж чалавека
 * (merged: у выдачы такі радок схаваны, каб адзін чалавек не ішоў дзвюма карткамі), для запісу МУС — 1, калі чалавек
 * ёсць і ў пераліку КДБ; kgb — чалавек ёсць у пераліку КДБ (і той, і другі выпадак). Чыстая функцыя.
 */
export function parseIndex(idx) {
  const counters = { m: 0, f: 0, p: 0, w: 0 };
  const items = idx.items.map(([t, c, date, added, removed, name, id, art, editOf, replacedBy, list, num, extra], i) => {
    const l = LIST[list] || 'm';
    const pos = ++counters[l];
    return {
      i, id, date, added, removed, editOf: editOf || '', replacedBy: replacedBy || '',
      art: l === 'f' ? DEC[art] || 'court' : l === 'p' ? PSER[art] || 'other' : l === 'w' ? WSER[art] || 'wother' : ART[art] || 'none',
      list: l, n: l === 'p' ? num || null : l === 'w' ? null : pos,
      merged: l === 'p' && typeof extra === 'string' ? extra : '',
      kgb: l === 'p' && (extra === 1 || art === 4),
      h: `${name}\n${idx.types[t]}\n${idx.courts[c]}\n${idx.dates[date] || ''}`,
    };
  });
  return { chunkSize: idx.chunk, items, counts: counters };
}

const chunkCache = new Map();
const refreshed = new Set();
export const clearChunks = () => { chunkCache.clear(); refreshed.clear(); };

/** Паралельныя карткі з аднаго фрагмента выкарыстоўваюць агульны запыт. */
export function fetchChunk(snapshot, n, fresh = false) {
  if (!snapshot?.chunks[n] || closed) return Promise.reject(new Error('Missing chunk'));
  const key = chunkUrl(snapshot, n);
  const reload = fresh && !refreshed.has(key);
  if (reload || !chunkCache.has(key)) {
    if (reload) refreshed.add(key);
    const task = (async () => {
      const { data } = await resource(await storage(), key, snapshot.chunks[n], { reload });
      return data;
    })().catch(error => {
      if (chunkCache.get(key) === task) { chunkCache.delete(key); refreshed.delete(key); }
      throw error;
    });
    chunkCache.set(key, task);
  }
  return chunkCache.get(key);
}

/** Толькі па яўнай згодзе. Працуюць тры загрузкі за раз, без перадачы запытаў карыстальніка. */
export async function saveAllChunks(snapshot, onProgress, signal) {
  const cache = await storage();
  if (!cache || closed) throw new Error('No storage');
  let next = 0, done = 0;
  const worker = async () => {
    while (next < snapshot.chunks.length && !closed && !signal.aborted) {
      const n = next++;
      const { saved } = await resource(cache, chunkUrl(snapshot, n), snapshot.chunks[n]);
      if (!saved) throw new Error('No storage');
      if (!signal.aborted) onProgress(++done);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (closed || signal.aborted || done !== snapshot.chunks.length) throw new Error('Interrupted');
  const active = await cache.match(MANIFEST);
  const current = active && manifest(await active.arrayBuffer());
  if (!current || current.index !== snapshot.index || current.chunks.length !== snapshot.chunks.length ||
    current.chunks.some((hash, i) => hash !== snapshot.chunks[i]) || await savedChunks(snapshot) !== done) {
    throw new Error('New snapshot');
  }
}

export async function savedChunks(snapshot) {
  const cache = await storage();
  if (!cache) return 0;
  const keys = await cache.keys().catch(() => []);
  const paths = new Set(keys.map(key => {
    const url = new URL(key.url);
    return url.pathname + url.search;
  }));
  return snapshot.chunks.filter((_, n) => paths.has(chunkUrl(snapshot, n))).length;
}
