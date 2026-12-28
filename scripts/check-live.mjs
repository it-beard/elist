/** Штодзённая праверка таго, што сапраўды атрымлівае браўзер. Без npm і доступу да крыніц спісаў. */
import { appendFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { fetchRetry, hash, isComplete, readBody, runMain, validDay } from './common.mjs';
import { sets, sourceIssues, staleAttempt } from './validate-data.mjs';

const SITE = 'https://elist.itbeard.com/';
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const shellPath = /^(?:index\.html|faq(?:-en)?\.html|manifest\.webmanifest|favicon\.ico|icon-\d+\.png|assets\/[\w.-]+\.(?:js|css))$/;

// У лог і GitHub Actions трапляюць толькі кантраляваныя паведамленні. Ніводнага фрагмента адказу ці тэксту sourceError.
class CheckError extends Error {}
function check(ok, reason) {
  if (!ok) throw new CheckError(reason);
}
function decode(bytes, path) {
  try { return JSON.parse(bytes); }
  catch { throw new CheckError('Некарэктны JSON у ' + path); }
}

async function download(path, fetchImpl, expected) {
  const url = SITE + path + (expected ? '?v=' + expected : '');
  const res = await fetchRetry(url, { cache: 'no-store' }, { retries: 2, timeout: 20_000, fetchImpl, label: path })
    .catch(() => { throw new CheckError('Не ўдалося загрузіць /' + path); });
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => {});
    throw new CheckError('HTTP ' + res.status + ' для /' + path);
  }
  const bytes = await readBody(res, path === 'data/index.json' ? 32_000_000 : 4_000_000)
    .catch(() => { throw new CheckError('Не ўдалося прачытаць /' + path); });
  check(bytes.length && isComplete(res.headers, bytes.length), 'Няпоўны файл /' + path);
  check(!expected || hash(bytes) === expected, 'Не супадае SHA-256 для /' + path);
  return bytes;
}

async function verifyData(get, meta) {
  const snapshot = decode(await get('data/snapshot.json'), 'data/snapshot.json');
  check(isDeepStrictEqual(snapshot?.meta, meta), 'Розныя метаданыя ў snapshot.json і meta.json');
  const { index, chunks } = snapshot;
  check(digest(index) && Array.isArray(chunks) && chunks.length <= 1000 && chunks.every(digest), 'Няправільныя сумы ў snapshot.json');
  const db = decode(await get('data/index.json', index), 'data/index.json');
  check(Array.isArray(db?.items) && db.items.length && Number.isSafeInteger(db.chunk) && db.chunk > 0 &&
    Math.ceil(db.items.length / db.chunk) === chunks.length, 'Не супадаюць памеры індэкса і здымка');
  for (let n = 0; n < chunks.length; n += 4) {
    await Promise.all(chunks.slice(n, n + 4).map(async (sum, offset) => {
      const file = 'data/chunks/' + (n + offset) + '.json';
      const rows = decode(await get(file, sum), file);
      const start = (n + offset) * db.chunk;
      check(Array.isArray(rows) && rows.length === Math.min(db.chunk, db.items.length - start) &&
        rows.every((row, i) => row?.id && row.id === db.items[start + i]?.[6]), 'Фрагмент не адпавядае індэксу — ' + file);
    }));
  }
  return 'Правераны індэкс і ўсе фрагменты (' + chunks.length + ')';
}

async function verifyShell(get) {
  // Чытаем толькі JSON-маніфест, без выканання загружанага JavaScript.
  const worker = (await get('sw.js')).toString('utf8');
  const manifest = worker.match(/^const BUILD = (\{.*\});$/m)?.[1];
  check(manifest, 'Няма маніфеста зборкі ў sw.js');
  const { files, integrity, version } = decode(manifest, 'sw.js');
  check(Array.isArray(files) && files.length <= 64 && new Set(files).size === files.length &&
    files.every(p => typeof p === 'string' && p.length <= 200 && shellPath.test(p)) &&
    files.includes('index.html') && files.some(p => p.endsWith('.js')) && files.some(p => p.endsWith('.css')) &&
    Array.isArray(integrity) && integrity.length === files.length, 'Пашкоджаны маніфест файлаў у sw.js');
  const hashes = [];
  for (const [i, file] of files.entries()) {
    const sum = hash(await get(file));
    check(integrity[i] === 'sha256-' + Buffer.from(sum, 'hex').toString('base64'), 'Не супадае SHA-256 для /' + file);
    if (file === 'index.html') check(hash(await get('')) === sum, 'Галоўная старонка не адпавядае index.html');
    hashes.push(sum);
  }
  const template = worker.replace(manifest, '/*ELIST_BUILD*/ null');
  check(hash(template + hashes.join('')) === version, 'Не супадае версія зборкі sw.js');
  return 'Правераны галоўная старонка, sw.js і файлы сайта (' + files.length + ')';
}

export async function checkLive({ fetchImpl = fetch, now = Date.now() } = {}) {
  const get = (path, expected) => download(path, fetchImpl, expected);
  const lines = [], warnings = [], errors = [];
  try {
    const meta = decode(await get('data/meta.json'), 'data/meta.json');
    for (const kind of sets) {
      const m = kind === 'materials' ? meta : meta?.[kind];
      check(Number.isSafeInteger(m?.total) && m.total > 0 && (!m.availableDate || validDay(m.availableDate)),
        'Некарэктныя метаданыя — ' + kind);
      const issues = sourceIssues(m, now);
      const time = Date.parse(m.checkedAt);
      const stamp = Number.isFinite(time) ? new Date(time).toISOString() : 'няма даты';
      const line = kind + ' · ' + stamp + ' · ' + (issues.join(', ') || 'праверана');
      lines.push(line);
      if (staleAttempt(m, now)) errors.push(line);
      else if (issues.length) warnings.push(line);
    }
    lines.push(await verifyData(get, meta));
    lines.push(await verifyShell(get));
  } catch (e) {
    const reason = e instanceof CheckError ? e.message : 'Не ўдалося праверыць апублікаваныя файлы';
    errors.push(reason);
    lines.push(reason);
  }
  return { lines, warnings, errors };
}

runMain(import.meta.url, async () => {
  const { lines, warnings, errors } = await checkLive();
  for (const line of lines) console.log(line);
  for (const warning of warnings) console.warn('::warning::' + warning);
  for (const error of errors) console.error('::error::' + error);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const title = errors.length ? 'Памылка праверкі' : warnings.length ? 'Ёсць папярэджанні' : 'Праверка паспяховая';
    await appendFile(process.env.GITHUB_STEP_SUMMARY, '## ' + title + ' · ' + SITE + '\n\n- ' + lines.join('\n- ') + '\n');
  }
  if (errors.length) process.exitCode = 1;
});
