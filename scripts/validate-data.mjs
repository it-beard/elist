import path from 'node:path';
import { DATA_DIR, readJson, runMain, validDay } from './common.mjs';
import { checkedSent } from './notify.mjs';

export const sets = ['materials', 'formations', 'persons', 'wanted', 'terror'];
export const metaName = kind => (kind === 'materials' ? '' : kind + '-') + 'meta.json';

export function validateList(kind, rows, meta, seen = new Set()) {
  const fail = why => { throw new Error(kind + ' — ' + why); };
  if (!Array.isArray(rows) || !rows.length || !meta || typeof meta !== 'object') fail('адсутнічае база або метаданыя');
  const ids = new Set();
  for (const x of rows) {
    if (!x || typeof x.name !== 'string' || !x.name.trim() || !/^[a-f0-9]{12}$/.test(x.id) || seen.has(x.id)) fail('некарэктны запіс ці паўторны ID');
    if ((kind === 'persons' || kind === 'terror') && ('address' in x || 'info' in x)) fail('прыватныя палі ў публічным файле');
    ids.add(x.id);
    seen.add(x.id);
  }
  for (const x of rows) {
    for (const id of [x.editOf, x.replacedBy]) if (id && (!ids.has(id) || id === x.id)) fail('няправільная спасылка на версію');
  }
  const total = rows.filter(x => !x.removed).length;
  if (!total || meta.total !== total || (kind === 'wanted' && meta.removedTotal !== rows.length - total)) fail('колькасць не супадае з метаданымі');
  if (!validDay(meta.checked) || !validDay(meta.updated) || !Number.isFinite(Date.parse(meta.checkedAt)) ||
      meta.checked !== meta.checkedAt.slice(0, 10)) fail('некарэктная дата праверкі');
  if (kind === 'persons') {
    if (!Number.isSafeInteger(meta.parts) || meta.parts <= 0 || !Array.isArray(meta.partCounts) ||
        meta.parts !== meta.partCounts.length || meta.partCounts.some(n => !Number.isSafeInteger(n) || n <= 0)) {
      fail('няпоўныя часткі МУС');
    }
    const counts = Array(meta.parts).fill(0);
    for (const { part, removed } of rows) {
      if (!removed && (!Number.isSafeInteger(part) || part < 1 || part > meta.parts ||
          ++counts[part - 1] > meta.partCounts[part - 1])) fail('няпоўныя часткі МУС');
    }
  }
  for (const key of ['lastSuccessAt', 'previewCheckedAt', 'importedAt']) {
    if (meta[key] && (!Number.isFinite(Date.parse(meta[key])) ||
        (key === 'lastSuccessAt' && Date.parse(meta[key]) > Date.parse(meta.checkedAt)))) fail('няправільная дата ' + key);
  }
  if (kind === 'terror' && (!validDay(meta.sourceDate) || Boolean(meta.pendingImport) !== Boolean(meta.availableDate && meta.availableDate > meta.sourceDate))) fail('супярэчлівыя даты КДБ');
  for (const key of ['sourceDate', 'availableDate', 'failingSince']) if (meta[key] && !validDay(meta[key])) fail('няправільная дата ' + key);
  for (const url of [meta.sourceFile, meta.sourcePage, ...(meta.sourceFiles || [])].filter(Boolean)) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) fail('непублічны адрас файла');
  }
}

export async function readDatabase(dir = DATA_DIR) {
  const db = {}, seen = new Set();
  for (const kind of sets) {
    const data = await readJson(path.join(dir, kind + '.json'));
    const meta = await readJson(path.join(dir, metaName(kind)));
    validateList(kind, data, meta, seen);
    db[kind] = { data, meta };
  }
  checkedSent(await readJson(path.join(dir, 'notified.json')));
  return db;
}

export function staleAttempt(meta, now = Date.now()) {
  const age = now - Date.parse(meta.checkedAt);
  return !Number.isFinite(age) || age < -900_000 || age > 36 * 3600_000;
}

export function sourceIssues(meta, now = Date.now()) {
  const issues = [];
  if (meta.sourceError) issues.push('збой крыніцы');
  if (meta.fallback) issues.push('запасная крыніца');
  if (meta.pendingImport || meta.availableDate > meta.sourceDate) issues.push('чакаецца файл ад ' + meta.availableDate);
  if (meta.publicationStale) issues.push('няма свежай публікацыі');
  if (staleAttempt(meta, now)) issues.push('няма нядаўняй спробы');
  return issues;
}

runMain(import.meta.url, async () => {
  const db = await readDatabase();
  for (const [kind, { meta }] of Object.entries(db)) {
    const issues = sourceIssues(meta);
    const line = kind + ' · ' + meta.total + ' · ' + (issues.join(', ') || 'праверана');
    console.log(line);
    if (issues.length && process.argv.includes('--fresh')) process.exitCode = 1;
  }
});
