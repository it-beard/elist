#!/usr/bin/env node
/**
 * Імпарт файла КДБ. Публічны анонс, дата праверкі і дата імпарту незалежныя.
 * Адсутнасць новага паведамлення адміну не азначае, што файл ужо ў базе.
 * Паведамленні бота пацвярджаюцца асобна пасля запісу праверанай базы ў Git.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT, CACHE_DIR, DATA_DIR, FORCE, FormatError, downloadBuffer, netError, readJson, runMain, writeSourceError, readLocal, writeJson, validDay, getSource, findLinks, hash, readBody, sourceHosts, publicUrl } from './common.mjs';
import { readXlsxSheets, unescapeXml, xlsxModified } from './xlsx.mjs';
import { mergeTerror, parseTerror } from './parse-terror.mjs';

import { checkDate, withoutPrivateFields } from './source-policy.mjs';

const DB_FILE = path.join(DATA_DIR, 'terror.json');
const META_FILE = path.join(DATA_DIR, 'terror-meta.json');
const SOURCE_PAGE = 'https://www.kgb.by/ru/perechen-inf-ru/';
const CHANNEL = process.env.TERROR_CHANNEL || 'KGB_BY_channel';
const PREVIEW_URL = `https://t.me/s/${CHANNEL}`;
const SOURCE_URL = process.env.TERROR_SOURCE || '';
const ENV_DATE = process.env.TERROR_DATE || '';
const TG = { apiId: process.env.TELEGRAM_API_ID, apiHash: process.env.TELEGRAM_API_HASH, session: process.env.TELEGRAM_SESSION };
const BOT = { token: process.env.TELEGRAM_BOT_TOKEN, admin: process.env.TELEGRAM_ADMIN_CHAT_ID?.trim() };
const PAGE_TIMEOUT = 20_000, FILE_TIMEOUT = 45_000, TG_LIMIT = 30;
const MIN_TOTAL = 300;   // нацыянальных запісаў у пераліку — сотні; менш — узяты не той ліст ці змяніўся фармат
const MAX_ADDED = Number(process.env.MAX_ADDED) || 100; // за адно абнаўленне КДБ дадае адзінкі-дзясяткі
const MAX_BOT_FILE = 5e6;  // файл пераліку ~0,5 МБ; большае боту не пераслалі б

const now = new Date().toISOString();
const today = now.slice(0, 10);
const [localFile, localDate] = process.argv.slice(2);

const TITLE_RE = /перечень\s+организаций\s+и\s+физических\s+лиц,?\s+причастных\s+к\s+террористической\s+деятельности/i;

/** «… от 11.09.2026» ці «2026-09-11» → ISO-дата; іншае — null. */
export function parseListDate(s) {
  const m = String(s || '').match(/(\d{1,2})\.(\d{2})\.(\d{4})/);
  const day = m ? [m[3], m[2], m[1].padStart(2, '0')].join('-') : s;
  return validDay(day) ? day : null;
}

/** Найноўшы пост канала з файлам пераліку: назва файла .xlsx і тэкст пра пералік; posts — [{ id, text, fileName }]. */
export function pickPost(posts) {
  return (posts || [])
    .filter((p) => /\.xlsx$/i.test(p.fileName || '') && TITLE_RE.test(p.text || ''))
    .sort((a, b) => b.id - a.id)[0] || null;
}

/**
 * Пасты з публічнага вэб-прэв’ю канала (t.me/s/…): { id, text, fileName, size, date } — найноўшыя спачатку. Спасылак на
 * самі файлы прэв’ю не дае, толькі назву і памер. Чыстая функцыя; HTML — чужы, бяруцца толькі патрэбныя фрагменты.
 */
export function parseChannelPreview(html) {
  const text = (s) => unescapeXml(String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')).replace(/\s+/g, ' ').trim();
  const posts = [];
  for (const chunk of String(html || '').split(/(?=<div class="tgme_widget_message_wrap)/)) {
    const id = Number((chunk.match(/\bdata-post="[^"/]+\/(\d+)"/) || [])[1]);
    if (!id) continue;
    posts.push({
      id,
      text: text((chunk.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/) || [])[1]),
      fileName: text((chunk.match(/tgme_widget_message_document_title[^>]*>([^<]*)</) || [])[1]),
      size: text((chunk.match(/tgme_widget_message_document_extra[^>]*>([^<]*)</) || [])[1]),
      date: (chunk.match(/<time\b[^>]*\bdatetime="([^"]+)"/) || [])[1] || '',
    });
  }
  return posts.sort((a, b) => b.id - a.id);
}

/** Дата версіі пераліку з паста: з тэксту «… от 11.09.2026», інакш — дзень публікацыі паста. */
export const postDate = (post) => (post ? parseListDate(post.text) || (post.date || '').slice(0, 10) || null : null);

/**
 * Ці трэба паведаміць адміну пра пост: версія ў ім навейшая за тую, што ў базе (meta.sourceDate), і пра гэты пост яшчэ
 * не паведамлялі (meta.announcedPost). Чыстая функцыя.
 */
export const isFreshPost = (post, meta = {}) => Boolean(post) && postDate(post) > (meta.sourceDate || '') && post.id > (meta.announcedPost || 0);

// ---------- Bot API: паведамленні адміну і файл, перасланы боту ----------

async function botCall(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${BOT.token}/${method}`, {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  const data = JSON.parse((await readBody(r, 2_000_000)).toString());
  if (!r.ok || !data.ok) {
    // Не пісаць у лог адрас запыту, ідэнтыфікатары чатаў ці адвольныя адказы API.
    const reason = ['message to forward not found', 'chat not found', 'message can\'t be forwarded',
      'bot is not a member', 'bot was blocked', 'not enough rights'].find(s => data.description?.toLowerCase().includes(s));
    throw new Error('Telegram ' + method + ' HTTP ' + r.status + (reason ? ' — ' + reason : ''));
  }
  return data.result;
}

/** Файлы .xlsx з паведамленняў update у адмін-чаце (перасланыя пасты канала); чыстая функцыя. */
export function botInboxFiles(updates, adminChat) {
  return (updates || [])
    .map((u) => u.message)
    .filter((m) => m && String(m.chat?.id) === String(adminChat) && /\.xlsx$/i.test(m.document?.file_name || '') && (m.document.file_size || 0) <= MAX_BOT_FILE)
    .map((m) => ({
      fileId: m.document.file_id,
      fileName: m.document.file_name,
      listDate: parseListDate(m.caption || m.text || ''),
      sourceUrl: m.forward_origin?.type === 'channel' && m.forward_origin.chat?.username
        ? `https://t.me/${m.forward_origin.chat.username}/${m.forward_origin.message_id}`
        : `telegram-bot:${m.document.file_name}`,
    }));
}

async function botFile(fileId) {
  const file = await botCall('getFile', { file_id: fileId });
  if (!file.file_path || file.file_size > MAX_BOT_FILE) throw new FormatError('Няправільны памер укладання');
  const r = await fetch('https://api.telegram.org/file/bot' + BOT.token + '/' + file.file_path, {
    redirect: 'error', signal: AbortSignal.timeout(FILE_TIMEOUT),
  });
  if (!r.ok) throw new Error('Telegram file: HTTP ' + r.status);
  return readBody(r, MAX_BOT_FILE);
}

export async function confirmInbox(offset) {
  if (!Number.isSafeInteger(offset) || offset <= 0 || !BOT.token) throw new Error('Няправільны параметр пацвярджэння бота');
  await botCall('getUpdates', { offset, limit: 1, timeout: 0 });
}

async function fetchFromTelegram() {
  const { TelegramClient, StringSession } = await import('./mtproto/client.mjs');
  const client = new TelegramClient(new StringSession(TG.session), Number(TG.apiId), TG.apiHash, { connectionRetries: 3 });
  await client.connect();
  try {
    if (!(await client.isUserAuthorized())) throw new Error('сесія Telegram не аўтарызаваная — згенеруйце TELEGRAM_SESSION нанова (scripts/telegram-session.mjs)');
    const msgs = await client.getMessages(CHANNEL, { limit: TG_LIMIT });
    const posts = msgs.map((m) => ({
      id: m.id, text: m.message || '', date: m.date, raw: m,
      fileName: m.document?.attributes?.find((a) => a.className === 'DocumentAttributeFilename')?.fileName || '',
    }));
    const post = pickPost(posts);
    if (!post) throw new Error(`у апошніх ${TG_LIMIT} пастах @${CHANNEL} няма файла пераліку (.xlsx)`);
    if (Number(post.raw.document.size) > MAX_BOT_FILE) throw new FormatError('Завялікі файл Telegram');
    const media = await client.downloadMedia(post.raw, {});
    const buf = Buffer.isBuffer(media) ? media : Buffer.from(media || []);
    if (buf.length < 10_000) throw new Error('файл з Telegram падазрона малы ці пусты');
    const listDate = parseListDate(post.text) || (post.date ? new Date(post.date * 1000).toISOString().slice(0, 10) : null);
    return { buf, sourceUrl: `https://t.me/${CHANNEL}/${post.id}`, listDate };
  } finally {
    await client.disconnect().catch(() => {});
  }
}

// ---------- прэв’ю канала: ці ёсць новая версія ----------

/** Апошні пост з файлам пераліку ў публічным прэв’ю канала (null — паста няма). Сетка: кідае памылку. */
async function latestChannelPost() {
  const { buf } = await getSource(PREVIEW_URL, { hosts: ['t.me'], timeout: PAGE_TIMEOUT });
  const post = pickPost(parseChannelPreview(buf.toString('utf8')));
  if (!post || !validDay(postDate(post))) throw new Error('Няма правяральнага допісу КДБ');
  checkDate(postDate(post), null, today);
  return post;
}

export function previewStatus(meta, post) {
  const availableDate = [postDate(post), meta.availableDate].filter(validDay).sort().at(-1) || null;
  const pendingImport = !!availableDate && availableDate > (meta.sourceDate || '');
  const availablePost = post && postDate(post) === availableDate ? post.id : meta.availablePost;
  return { availableDate, availablePost, pendingImport };
}

const sites = ['www.kgb.by', 'kgb.by'];
const trusted = sourceHosts(...sites, 'github.com', 'user-attachments.githubusercontent.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com');
export function officialFile(html, page = SOURCE_PAGE) {
  const links = findLinks(html, page, /\.xlsx(?:[?#]|$)/i);
  const named = links.filter(l => /перечень|тэр[ао]р|террор/i.test(l.label));
  const unique = [...new Set((named.length ? named : links).map(l => l.url))];
  if (unique.length !== 1) throw new FormatError('Нельга адназначна вызначыць файл КДБ');
  return unique[0];
}

async function fetchOfficial() {
  let lastError;
  for (const host of sites) {
    try {
      const page = new URL(SOURCE_PAGE);
      page.hostname = host;
      const { buf } = await getSource(page.href, { hosts: sites, timeout: PAGE_TIMEOUT });
      const url = officialFile(buf.toString('utf8'), page.href);
      const file = await downloadBuffer(url, { hosts: sites, timeout: FILE_TIMEOUT, maxBytes: MAX_BOT_FILE });
      return { buf: file.buf, sourceUrl: publicUrl(url) };
    } catch (e) { lastError = e; }
  }
  throw lastError;
}

// ---------- прамы адрас файла (TERROR_SOURCE) ----------

/**
 * Файл па прамым адрасе з паўторамі: гэты шлях запускаюць уручную, і адзін сеткавы збой раннера не мусіць каштаваць
 * новага запуску. Таймаўт не паўтараецца — у кроку воркфлоў ліміт 5 хвілін. Пасля апошняй спробы — тая ж памылка.
 */
export async function downloadSource(url, { retries = 3, pause = 5000, download = downloadBuffer } = {}) {
  for (let attempt = 1; ; attempt++) {
    try { return (await download(url, { timeout: FILE_TIMEOUT, hosts: trusted, maxBytes: MAX_BOT_FILE })).buf; } catch (e) {
      if (attempt >= retries || e.name === 'TimeoutError') throw e;
      console.warn(`Спроба ${attempt}/${retries} не ўдалася (${url.startsWith('https://') ? publicUrl(url) : 'КДБ'}): ${netError(e)}, паўтараю…`);
      await new Promise((r) => setTimeout(r, pause * attempt));
    }
  }
}

export function versionOf(buf, label, prev, asOf = today) {
  const saved = xlsxModified(buf);
  if (!label && !saved) throw new FormatError('Няма даты версіі КДБ');
  const date = label || saved;
  checkDate(date, prev.sourceDate, asOf);
  if (saved) {
    checkDate(saved, prev.documentDate, asOf);
    if (label && Math.abs(Date.parse(saved) - Date.parse(date)) > 7 * 86400_000) {
      throw new FormatError('Дата КДБ не адпавядае часу захавання XLSX');
    }
  }
  const digest = hash(buf);
  if (prev.fileHash && (prev.sourceDate === date) !== (prev.fileHash === digest)) {
    throw new FormatError('Змяніўся толькі файл або толькі дата версіі КДБ. Патрэбна зверка.');
  }
  return { sourceDate: date, documentDate: saved, fileHash: digest };
}

export function prepareTerror({ buf, sourceUrl, listDate }, db, prev) {
  if (!buf?.length || buf.length > MAX_BOT_FILE) throw new FormatError('Няправільны памер XLSX');
  const version = versionOf(buf, listDate, prev);
  const stats = {};
  const parsed = withoutPrivateFields(parseTerror(readXlsxSheets(buf), stats));
  if (parsed.length < MIN_TOTAL || stats.skipped || new Set(parsed.map(x => x.id)).size !== parsed.length) {
    throw new FormatError('Няпоўны пералік КДБ або паўторныя ID');
  }
  const { out, added, edited, edits, removed, initial, restored } = mergeTerror(
    withoutPrivateFields(db), parsed, { today, force: FORCE, maxAdded: MAX_ADDED, listDate: version.sourceDate },
  );
  const changed = added || removed || edited || edits.length || restored;
  const meta = {
    ...prev, ...version,
    updated: changed || !prev.updated ? today : prev.updated,
    checked: today, checkedAt: now, lastSuccessAt: now, sourceError: null,
    importedAt: version.fileHash === prev.fileHash ? prev.importedAt || now : now,
    sourcePage: SOURCE_PAGE,
    sourceFile: sourceUrl?.startsWith('https://') ? publicUrl(sourceUrl) : null,
    channel: 'https://t.me/' + CHANNEL,
    parse: stats, total: out.filter(x => !x.removed).length,
    lastAdded: added && !initial ? today : prev.lastAdded || null,
    lastAddedCount: initial ? 0 : added || prev.lastAddedCount || 0,
  };
  delete meta.failingSince;
  Object.assign(meta, previewStatus(meta, null));
  console.log('КДБ, версія ' + version.sourceDate + '. Дададзена ' + added + ', выдалена ' + removed + ', актыўных ' + meta.total);
  return { out, meta };
}

async function commitImport(files, prev) {
  let out = await readJson(DB_FILE), meta = prev;
  // Спачатку праверыць увесь пакет. Пры збоі апошняга файла першы таксама не публікуецца.
  const sorted = files.map(f => ({ ...f, listDate: f.listDate ||
      (hash(f.buf) === prev.fileHash ? prev.sourceDate : xlsxModified(f.buf)) }))
    .sort((a, b) => String(a.listDate).localeCompare(String(b.listDate)));
  for (const f of sorted) ({ out, meta } = prepareTerror(f, out, meta));
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(path.join(CACHE_DIR, 'terror.xlsx'), sorted.at(-1).buf);
  await writeJson(DB_FILE, out);
  await writeJson(META_FILE, meta, true);
}

// Bot API паказвае толькі апошняе замацаванае паведамленне. Нічога не дасылае.
export async function pinnedFile(post, call = botCall, download = botFile) {
  const chat = await call('getChat', { chat_id: '@' + CHANNEL });
  const pinned = chat?.pinned_message;
  const doc = pinned?.document;
  if (chat?.type !== 'channel' || chat.username?.toLowerCase() !== CHANNEL.toLowerCase() ||
      !post || pinned?.message_id !== post.id || !doc?.file_id || !/\.xlsx$/i.test(doc.file_name || '') ||
      doc.file_size > MAX_BOT_FILE) throw new FormatError('Няма замацаванага файла патрэбнай версіі');
  return { buf: await download(doc.file_id), sourceUrl: 'https://t.me/' + CHANNEL + '/' + post.id, listDate: postDate(post) };
}

// Адмоўны ID можа належаць закрытай групе або закрытаму каналу. Перад перасылкай правяраем чат праз API.
export async function privateAdmin(admin, call = botCall, digest = process.env.TELEGRAM_CHAT_ID) {
  const id = String(admin || '').trim();
  if (!/^-?[1-9]\d*$/.test(id)) throw new Error('Не зададзены лікавы ID адмін-чата');
  const chat = await call('getChat', { chat_id: id });
  if (String(chat?.id) !== id) throw new Error('Не пацверджаны адмін-чат');
  if (chat.type === 'private') return id;
  if (!['group', 'supergroup', 'channel'].includes(chat.type)) throw new Error('Невядомы тып адмін-чата');
  if (chat.username || chat.active_usernames?.length) throw new Error('Адмін-чат мае публічны адрас. Перасылка заблакаваная.');
  if (chat.linked_chat_id) throw new Error('Адмін-чат звязаны з іншым чатам. Перасылка заблакаваная.');
  // Закрыты канал адміністратара і канал публічнага дайджэста павінны быць рознымі.
  if (chat.type === 'channel' || digest) {
    if (!digest?.trim()) throw new Error('Нельга выключыць канал дайджэста');
    const target = await call('getChat', { chat_id: digest.trim() });
    if (!target?.id || String(target.id) === id || String(target.linked_chat_id) === id) {
      throw new Error('Чат звязаны з дайджэстам. Перасылка заблакаваная.');
    }
  }
  return id;
}

export async function forwardFile(post, admin, call = botCall, download = botFile) {
  if (!Number.isSafeInteger(post?.id) || post.id <= 0) throw new Error('Няправільны нумар допісу');
  const destination = await privateAdmin(admin, call);
  const message = await call('forwardMessage', {
    chat_id: destination, from_chat_id: '@' + CHANNEL, message_id: post.id, disable_notification: true,
  });
  const doc = message.document;
  if (!doc?.file_id || doc.file_size > MAX_BOT_FILE || !/\.xlsx$/i.test(doc.file_name || '') ||
      message.forward_origin?.message_id !== post.id ||
      message.forward_origin?.chat?.username?.toLowerCase() !== CHANNEL.toLowerCase()) {
    throw new FormatError('Няма пацверджанага файла з канала КДБ');
  }
  return { buf: await download(doc.file_id), sourceUrl: 'https://t.me/' + CHANNEL + '/' + post.id, listDate: postDate(post) };
}

export function inboxDate(name) {
  const match = name.match(/\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2}/)?.[0];
  const listDate = parseListDate(match);
  if (match && !listDate) throw new FormatError('Няправільная дата файла КДБ');
  return listDate;
}

async function main() {
  let meta = await readJson(META_FILE);
  if (localFile === '--verify-forward') {
    if (process.env.KGB_FORWARD_TO_ADMIN !== 'true' || !BOT.token || !BOT.admin) {
      throw new Error('Перасылка файла адміну не наладжаная');
    }
    const post = await latestChannelPost();
    if (post?.id !== meta.availablePost || postDate(post) !== meta.sourceDate || !meta.fileHash) {
      throw new Error('Праверка патрабуе імпартаванай версіі апошняга допісу');
    }
    const file = await forwardFile(post, BOT.admin);
    if (hash(file.buf) !== meta.fileHash) throw new FormatError('Файл не супадае з версіяй у базе');
    console.log('Файл з Bot API і файл у базе маюць аднолькавую кантрольную суму. Версія ' + meta.sourceDate);
    return;
  }
  if (localFile === '--inbox') {
    const dir = path.join(ROOT, 'inbox', 'terror');
    const names = (await fs.readdir(dir)).filter(n => !n.startsWith('.') && n.endsWith('.xlsx'));
    if (!names.length || names.length > 12) throw new FormatError('Няправільная колькасць файлаў КДБ');
    const files = [];
    for (const name of names) {
      files.push({ listDate: inboxDate(name), buf: await readLocal(path.join(dir, name), MAX_BOT_FILE) });
    }
    await commitImport(files, meta);
    return;
  }
  if (localFile) {
    const listDate = parseListDate(localDate);
    if (localDate && !listDate) throw new FormatError('Няправільная дата версіі КДБ');
    await commitImport([{ buf: await readLocal(localFile, MAX_BOT_FILE), listDate }], meta);
    return;
  }
  let post;
  try { post = await latestChannelPost(); }
  catch { console.warn('Не атрымалася прачытаць прэв’ю канала КДБ.'); }
  meta = { ...meta, ...previewStatus(meta, post), checked: today, checkedAt: now };
  if (post) meta.previewCheckedAt = now;
  // Анонс павінен захавацца нават пры збоі загрузкі, разбору ці праверкі дат.
  await writeJson(META_FILE, meta, true);

  const direct = async () => {
    const listDate = parseListDate(ENV_DATE);
    if (ENV_DATE && !listDate) throw new FormatError('Няправільная дата TERROR_DATE');
    return { buf: await downloadSource(SOURCE_URL), listDate, sourceUrl: null };
  };
  if (SOURCE_URL && process.env.TERROR_MANUAL === 'true') {
    await commitImport([await direct()], meta);
    return;
  }
  let botError = false;
  if (BOT.token && BOT.admin && process.env.KGB_SKIP_INBOX !== 'true') {
    let updates;
    try { updates = await botCall('getUpdates', { allowed_updates: ['message'], timeout: 0 }); }
    catch { botError = true; console.warn('Не ўдалося праверыць уваходныя файлы бота.'); }
    if (updates?.length) {
      const files = [];
      for (const f of botInboxFiles(updates, BOT.admin)) {
        const buf = await botFile(f.fileId);
        const listDate = f.listDate || xlsxModified(buf);
        if (listDate && listDate < meta.sourceDate) {
          console.warn('Прапушчана старая версія пераліку з адмін-чата.');
          continue;
        }
        files.push({ ...f, buf, listDate });
      }
      if (files.length) {
        await commitImport(files, meta);
        meta = await readJson(META_FILE);
      }
      const offset = Math.max(...updates.map(u => u.update_id)) + 1;
      if (process.env.GITHUB_OUTPUT && Number.isSafeInteger(offset)) {
        await fs.appendFile(process.env.GITHUB_OUTPUT, 'offset=' + offset + '\n');
      }
      if (files.length && !meta.pendingImport) return;
    }
  }

  const candidates = [];
  if (BOT.token && post && meta.pendingImport) candidates.push(['Замацаваны допіс КДБ', () => pinnedFile(post)]);
  if (TG.apiId && TG.apiHash && TG.session && (!post || meta.pendingImport)) candidates.push(['MTProto', fetchFromTelegram]);
  if (SOURCE_URL) candidates.push(['TERROR_SOURCE', direct]);
  if (!post || meta.pendingImport) candidates.push(['Сайт КДБ', fetchOfficial]);
  if (process.env.KGB_FORWARD_TO_ADMIN === 'true' && BOT.token && BOT.admin &&
      post && postDate(post) > meta.sourceDate && post.id !== meta.forwardedPost) {
    candidates.push(['Файл праз бота', async () => {
      const file = await forwardFile(post, BOT.admin);
      meta.forwardedPost = post.id;
      await writeJson(META_FILE, meta, true);
      return file;
    }]);
  }
  let failed = false;
  for (const [label, get] of candidates) {
    try {
      const file = await get();
      console.log('КДБ — атрыманы файл. Крыніца — ' + label);
      if (meta.pendingImport && !file.listDate && meta.fileHash === hash(file.buf)) {
        throw new FormatError('Крыніца вярнула ранейшы файл');
      }
      // Версію з допісу прыпісваем толькі сапраўды далучанаму да яго файлу.
      if (!file.listDate && meta.fileHash === hash(file.buf)) file.listDate = meta.sourceDate;
      if (meta.pendingImport && versionOf(file.buf, file.listDate, meta).sourceDate < meta.availableDate) {
        throw new FormatError('Крыніца адстае ад абвешчанай версіі');
      }
      await commitImport([file], meta);
      return;
    } catch (e) {
      failed = true;
      if (label === 'Файл праз бота' && /^Telegram (forwardMessage|getFile|getChat) HTTP /.test(e.message)) {
        console.warn(e.message);
      }
      console.warn(label + ' — ' + (e instanceof FormatError ? 'файл адхілены' : 'не атрымалася загрузіць або праверыць файл'));
    }
  }
  if (!post || botError || failed || meta.pendingImport || !meta.sourceDate || postDate(post) < meta.sourceDate) {
    const reason = meta.pendingImport ? 'Абвешчаны новы пералік КДБ, файл яшчэ не імпартаваны'
      : 'Не пацверджана актуальнасць пераліку КДБ';
    await writeSourceError(META_FILE, reason, now);
    return;
  }
  if (!meta.pendingImport) {
    meta.sourceError = null;
    delete meta.failingSince;
    meta.lastSuccessAt = now;
  }
  await writeJson(META_FILE, meta, true);
}

runMain(import.meta.url, main, { metaFile: localFile ? null : META_FILE });
