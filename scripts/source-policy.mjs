import { validDay, fileDay, hash, fetchPrerendered, getSource, sourceHosts, FormatError, publicUrl } from './common.mjs';

export const mvdHosts = sourceHosts('www.mvd.gov.by', 'mvd.gov.by');
const defaultPage = 'https://www.mvd.gov.by/ru/news/8642';
const compact = rows => rows.reduce((max, x) => x > max && validDay(x) ? x : max, '');
export function latestEntry(rows, kind) {
  return compact(rows.filter(x => !x.removed).map(x => kind === 'persons' ? x.date : x.included || x.date));
}
export function checkDate(date, floor, today) {
  if (!validDay(date) || date > today || (floor && date < floor)) {
    throw new FormatError('Няправільная або састарэлая версія файла. Папярэдняя база захавана.');
  }
}

// Захоўваем ранейшыя файлы і не здымаем памылку першакрыніцы пры ручным імпарце.
export function manualState(meta, now, manual) {
  if (!manual) return { checked: now.slice(0, 10), checkedAt: now, lastSuccessAt: now, sourceError: null };
  return {
    checked: meta.checked, checkedAt: meta.checkedAt, lastSuccessAt: meta.lastSuccessAt || null,
    sourceError: meta.sourceError || null, failingSince: meta.failingSince, importedAt: now,
  };
}

export function mvdVersion({ db, parsed, kind, meta, files, now, manual, modified, fallback = false }) {
  const today = now.slice(0, 10);
  const old = latestEntry(db, kind), latest = latestEntry(parsed, kind);
  checkDate(latest, old, today);
  const dates = files.map(f => fileDay(f.res));
  const hashes = files.map(f => hash(f.buf));
  const newPart = files.some((f, i) => meta.fileHashes?.[i] && hashes[i] !== meta.fileHashes[i]);
  const last = dates.at(-1);
  const saved = modified || last;
  if (saved) checkDate(saved, meta.documentDate, today);
  for (const [i, d] of dates.entries()) {
    if (d) checkDate(d, meta.fileDates?.[i], today);
  }
  const ids = new Set(parsed.map(x => x.id));
  const lost = db.some(x => !x.removed && !ids.has(x.id));
  const advanced = latest > old || (saved && saved > (meta.documentDate || meta.updated));
  if (!advanced && (lost || (manual && (newPart || !meta.fileHashes)))) {
    throw new FormatError('Нельга пацвердзіць навейшую версію МУС. Папярэдняя база захавана.');
  }
  if (modified && modified < (meta.documentDate || meta.updated)) {
    throw new FormatError('Дата захавання файла ранейшая за папярэднюю версію МУС');
  }
  const date = latest > old ? latest : meta.lastPublicationChange || meta.updated || latest;
  return {
    ...manualState(meta, now, manual),
    ...(fallback ? { lastSuccessAt: meta.lastSuccessAt || null, mirrorCheckedAt: now } : {}),
    latestEntry: latest, lastPublicationChange: date,
    publicationStale: Date.parse(today) - Date.parse(date) > 30 * 86400_000,
    fileHashes: hashes, fileDates: dates.map((d, i) => d || meta.fileDates?.[i] || null),
    documentDate: saved || meta.documentDate || null,
  };
}

// Першакрыніца з прэрэндэрам, паўтор са звычайнай HTML-старонкай і настроеныя люстэркі.
// Не выкарыстоўваем старыя прамыя спасылкі без пацверджання з актуальнай старонкі.
export async function resolveMvd(kind, find, load) {
  const primary = [defaultPage, 'https://mvd.gov.by/ru/news/8642'];
  const pages = [...new Set([...primary, process.env[kind.toUpperCase() + '_SOURCE'], process.env.MVD_MIRROR].filter(Boolean))];
  let firstError;
  for (const [index, page] of pages.entries()) {
    let docs;
    for (const prerender of [true, false]) {
      try {
        const opts = { timeout: prerender ? 30_000 : 15_000, hosts: mvdHosts };
        const html = prerender ? await fetchPrerendered(page, opts) : (await getSource(page, opts)).buf.toString('utf8');
        docs = find(html, page);
        break;
      } catch (e) { firstError ||= e; }
    }
    if (!docs) continue;
    try {
      return { files: await load(docs), sourcePage: publicUrl(page), fallback: index >= primary.length };
    } catch (e) { if (e instanceof FormatError) throw e; firstError ||= e; }
  }
  throw firstError || new Error('Старонка МУС недаступная');
}

export function withoutPrivateFields(rows) {
  return rows.map(({ address, info, ...r }) => r);
}
