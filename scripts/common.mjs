/**
 * Агульнае для скрыптоў абнаўлення (update*.mjs) і зборкі: шляхі, сеціва з таймаўтамі і праверкай паўнаты
 * спампаванага файла, запыты да Telegram з паўторамі, чытанне JSON, запіс sourceError у мету і запуск main()
 * толькі пры прамым выкліку.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const CACHE_DIR = path.join(ROOT, '.cache');
export const UA = 'Mozilla/5.0 (compatible; extremist-materials-search; +https://github.com/it-beard/elist)';
export const FORCE = ['1', 'true'].includes(process.env.UPDATE_FORCE);

/** Збой фармату: файл спампаваны цалкам, але не разбіраецца — паўтараць спампоўку няма сэнсу, гэта не сетка. */
export class FormatError extends Error {
  constructor(message) { super(message); this.name = 'FormatError'; }
}

export async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (e) {
    if (e.code === 'ENOENT' && arguments.length > 1) return fallback;
    throw new Error('Не ўдалося прачытаць JSON у ' + path.basename(file));
  }
}

const header = (headers, name) => (typeof headers?.get === 'function' ? headers.get(name) : headers?.[name]) ?? '';

/**
 * Колькі байт мусіць быць у целе адказу, калі гэта можна праверыць: content-length без сціску (fetch аддае
 * распакаванае цела, а пры gzip загаловак — пра сціснутае). null — праверыць нельга (сціск ці няма загалоўка).
 */
export function expectedLength(headers) {
  const enc = String(header(headers, 'content-encoding')).trim().toLowerCase();
  if (enc && enc !== 'identity') return null;
  const n = Number(header(headers, 'content-length'));
  return n > 0 ? n : null;
}

/** Ці поўны адказ: памер цела супадае з content-length, калі яго можна праверыць (гл. expectedLength). */
export function isComplete(headers, length) {
  const expected = expectedLength(headers);
  return expected === null || expected === length;
}

export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const validDay = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x;
export const fileDay = res => {
  const ms = Date.parse(res?.headers?.get('last-modified') || '');
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
};
export function errorText(error) {
  return String(error?.message || error).replace(/(?:https?|file):\/\/\S+/gi, '[адрас]')
    .replace(/[\r\n]+/g, ' ').slice(0, 300);
}
export function publicUrl(addr) {
  const url = new URL(addr);
  return url.origin + url.pathname;
}
export async function writeJson(file, value, pretty = false) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(tmp, JSON.stringify(value, null, pretty ? 2 : 0) + (pretty ? '\n' : ''), { flag: 'wx' });
    await fs.rename(tmp, file);
  } finally { await fs.rm(tmp, { force: true }); }
}
export async function readLocal(file, maxBytes = 32 * 1024 * 1024) {
  const st = await fs.lstat(file);
  if (!st.isFile() || !st.size || st.size > maxBytes) throw new FormatError('Няправільны памер ці тып файла');
  return fs.readFile(file);
}

// Дамены люстэркаў вызначаюцца ўладальнікам. Кожны пераход правяраецца да запыту.
export const sourceHosts = (...hosts) => [...hosts, ...(process.env.SOURCE_HOSTS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)];
export function allowedUrl(addr, hosts) {
  const u = new URL(addr);
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !hosts.includes(u.hostname)) {
    throw new FormatError('Адрас крыніцы не ўваходзіць у дазволеныя HTTPS-адрасы');
  }
  return u.href;
}
export async function readBody(res, maxBytes) {
  const tooLarge = () => new FormatError('Перавышаны ліміт памеру адказу');
  if (expectedLength(res.headers) > maxBytes) {
    await res.body?.cancel();
    throw tooLarge();
  }
  const chunks = [];
  let size = 0;
  if (res.body) {
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > maxBytes) throw tooLarge();
      chunks.push(chunk);
    }
  } else {
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > maxBytes) throw tooLarge();
    return data;
  }
  return Buffer.concat(chunks, size);
}

export async function getSource(addr, { hosts = [new URL(addr).hostname], timeout = 30_000, maxBytes = 3_000_000 } = {}) {
  const signal = AbortSignal.timeout(timeout);
  let url = addr;
  for (let i = 0; i <= 3; i++) {
    const res = await fetch(allowedUrl(url, hosts), { headers: { 'user-agent': UA }, redirect: 'manual', signal });
    if (res.ok) {
      const buf = await readBody(res, maxBytes);
      if (!isComplete(res.headers, buf.length)) throw new Error('абарваны файл (' + buf.length + ' з ' + expectedLength(res.headers) + ' байт)');
      return { buf, res };
    }
    await res.body?.cancel();
    const loc = res.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(res.status) || !loc) {
      throw Object.assign(new Error('HTTP ' + res.status), { status: res.status });
    }
    url = new URL(loc, url).href;
  }
  throw new Error('Занадта шмат перанакіраванняў');
}

export async function fetchPrerendered(page, { timeout = 30_000, hosts } = {}) {
  const url = new URL(page);
  url.searchParams.set('_escaped_fragment_', '');
  return (await getSource(url.href, { timeout, hosts })).buf.toString('utf8');
}

/**
 * Спасылкі <a href="…">подпіс</a> са старонкі, чый href праходзіць extRe (напрыклад /\.docx?$/i):
 * абсалютны url (з папраўкай &amp;), подпіс без тэгаў у адзін радок, i — парадак на старонцы.
 */
export function findLinks(html, pageUrl, extRe) {
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].replace(/&amp;/g, '&');
    if (href.search(extRe) === -1) continue;
    out.push({ url: new URL(href, pageUrl).href, label: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), i: out.length });
  }
  return out;
}

/** Спампаваць файл: HTTP-статус, паўната (isComplete), мінімальны памер; у лог — «Спампавана: …». Вяртае { buf, res }. */
export async function downloadBuffer(url, { timeout = 180_000, minBytes = 10_000, maxBytes = 32 * 1024 * 1024, hosts } = {}) {
  const { buf, res } = await getSource(url, { timeout, maxBytes, hosts });
  if (buf.length < minBytes) throw new Error('файл падазрона малы');
  console.log('Спампавана з ' + new URL(url).hostname + ' (' + buf.length + ' байт)');
  return { buf, res };
}

/** Тэкст сеткавай памылкі з прычынай: у «fetch failed» сама прычына (ECONNRESET, ENOTFOUND…) схаваная ў cause. */
export const netError = (e) => (e?.cause?.code || e?.cause?.message ? `${e.message} (${e.cause.code || e.cause.message})` : String(e?.message || e));

/**
 * Запыт з паўторамі для Telegram Bot API: адзін сеткавы збой не мусіць валіць джоб. Паўтараюцца сеткавая памылка
 * (fetch кідае — запыт да сервера не дайшоў), HTTP 429 і 5xx; таймаўт — не: адказу няма, але паведамленне магло
 * сысці, і паўтор даў бы дубль у канале. Пасля апошняй спробы — тая ж памылка ці той жа адказ, што без паўтораў.
 * У лог ідзе толькі label: адрас запыту змяшчае токен бота.
 */
export async function fetchRetry(url, init = {}, { retries = 3, timeout = 30_000, pause = 2000, label = 'Запыт', fetchImpl = fetch } = {}) {
  for (let attempt = 1; ; attempt++) {
    let res, err;
    try {
      res = await fetchImpl(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeout) });
      if (res.status !== 429 && res.status < 500) return res;
    } catch (e) {
      if (e.name === 'TimeoutError' || e.name === 'AbortError') throw e;
      err = e;
    }
    if (attempt >= retries) { if (err) throw err; return res; }
    console.warn(`${label}: спроба ${attempt}/${retries} не ўдалася (${err ? netError(err) : `HTTP ${res.status}`}), паўтараю…`);
    await res?.body?.cancel().catch(() => {});
    await new Promise((r) => setTimeout(r, pause * attempt));
  }
}

/**
 * Пазначыць збой у меце (сайт папярэдзіць, адмін атрымае алерт пры змене стану), базу не чапаць. failingSince — дата
 * першага збою запар, г.зн. з якога дня спіс не абнаўляецца (шапка паказвае яе, а не дату апошняй спробы): новы збой —
 * сёння, паўторны — застаецца як была; удалае абнаўленне перапісвае мету нанова, без гэтага поля.
 */
export async function writeSourceError(metaFile, message, now = new Date().toISOString()) {
  const meta = await readJson(metaFile, {});
  const today = now.slice(0, 10);
  const failingSince = meta.sourceError && meta.failingSince ? meta.failingSince : today;
  const success = meta.lastSuccessAt || (!meta.sourceError && !meta.fallback && !meta.pendingImport && meta.checkedAt !== now && meta.checkedAt);
  await writeJson(metaFile, { ...meta, ...(success ? { lastSuccessAt: success } : {}), checked: today, checkedAt: now, sourceError: errorText(message), failingSince }, true);
}

/**
 * Запусціць main() толькі пры прамым выкліку скрыпта (пры імпарце з тэстаў — не). Збой (засцярога, фармат):
 * у лог, sourceError у мету (калі зададзены metaFile — сайт папярэдзіць, адмін атрымае алерт) і exit 1.
 */
export function runMain(importMetaUrl, main, { metaFile = null } = {}) {
  if (!process.argv[1] || path.resolve(process.argv[1]) !== fileURLToPath(importMetaUrl)) return;
  main().catch(async (e) => {
    console.error(errorText(e));
    if (metaFile) { try { await writeSourceError(metaFile, e.message); } catch (e2) { console.error(errorText(e2)); } }
    process.exit(1);
  });
}
