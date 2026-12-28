/**
 * Радкі індэкса, фрагменты, публічная мета і RSS для scripts/build-index.mjs — чыстыя функцыі без файлаў.
 *
 * Чатыры спісы ў адным індэксе: спачатку матэрыялы (суды), за імі — экстрэмісцкія фарміраванні (МУС/КДБ), потым
 * фізічныя асобы (пералік МУС) і беларусы ў базе вышуку РФ (паводле Медыязоны), з пазнакай спіса ў кожным радку.
 * Так пошук, спіс назірання, «Новае» і пастаянныя спасылкі працуюць па ўсіх без асобнай логікі. Пяты набор — фізічныя
 * асобы з пераліку КДБ «датычных да тэрарыстычнай дзейнасці» (у базе list 't') — на сайце не асобны спіс, а частка
 * спіса асоб: уліваецца ў яго пры зборцы (foldTerror) і ідзе ў індэкс з пазнакай спіса 2, серыяй terror і слотам
 * mergedInto для тых, хто ёсць і ў пераліку МУС.
 */
import { normalizeCompact } from '../src/lib/normalize.js';
import { idNormalize } from '../src/lib/identity.js';
import { courtName, extractArticle } from '../src/lib/court.js';
import { articlesLabel, personSeries } from '../src/lib/person.js';
import { AGENCY_KEY, isIsoDate, personName, wantedTypeLabel } from '../src/lib/wanted.js';
import { TERROR_MARK, sameBirth, terrorStatus, terrorTypeLabel, validBirth } from '../src/lib/terror.js';

export const CHUNK = 200;

/** Слоўнік індэкса: радок → нумар (у парадку першага з’яўлення), list() — усе радкі. */
export const dict = () => {
  const map = new Map();
  return {
    id: (s) => { if (!map.has(s)) map.set(s, map.size); return map.get(s); },
    list: () => [...map.keys()],
  };
};

// «тып» і «суд» для фарміраванняў — кароткія падпісы, каб шукалася па словах «формирование», «кгб», «мвд»
export const KIND = { formation: 'Экстремистское формирование', organization: 'Экстремистская организация' };
export const DECIDER = { mvd: 'Решение МВД', kgb: 'Решение КГБ', court: 'Решение суда' };

// [тып, суд, дата, дададзена, выдалена, назва, id, артыкул, праўка чаго (editOf), заменены чым (replacedBy), спіс (0/1/2/3), № у крыніцы,
//  13-ы слот (толькі спіс асоб): для запісу пераліку КДБ — id запісу МУС пра таго ж чалавека (mergedInto), для запісу МУС — 1, калі ён ёсць і ў пераліку КДБ]
// слот «артыкул» для фарміраванняў — хто прыняў рашэнне (для статыстыкі): 1 МУС, 2 КДБ, 3 суд;
// для фізічных асоб — група артыкулаў КК (гл. person.js): 1 групавыя дзеянні, 2 выказванні, 3 экстрэмізм, 4 пералік КДБ, 0 іншае;
// для вышуку РФ — ведамства-ініцыятар (гл. wanted.js): 1 МУС, 2 КДК, 3 КДБ, 0 іншае/невядома.
// У радок фізічнай асобы для пошуку трапляюць імя, транслітарацыя і дата нараджэння; «тып» — артыкулы КК (плюс словы
// «террорист/тэрарыст», калі чалавек ёсць у пераліку КДБ), «суд» — суд з прысуду. Грамадзянства толькі ў фрагменце.
// Адрас і даведка не публікуюцца. Запіс пераліку КДБ: імя, транслітарацыя, іншыя
// напісанні і дата нараджэння; «тып» — «Террорист (перечень КГБ) … ст. 289 УК»; дата — версія пераліку, у якой ён з’явіўся.
// У радок вышуку РФ — імя, іншыя напісанні і год нараджэння; «тып» — «Розыск РФ по запросу МВД», «суд» — рэгіён ініцыятара;
// дата — дакладная дата абвяшчэння ў вышук (прыблізная «да …» — толькі ў фрагменце); нацыянальнасць у індэкс не ідзе.
const ART = { gpk: 1, kgs: 2 }, DEC = { mvd: 1, kgb: 2, court: 3 }, PSER = { protest: 1, speech: 2, ext: 3, terror: 4, other: 0 };
const WSER = { wmvd: 1, wkgk: 2, wkgb: 3 };

/** Радок індэкса запісу x (x.list: 'm' матэрыял | 'f' фарміраванне | 'p' фізічная асоба | 't' асоба з пераліку КДБ | 'w' вышук РФ); types/courts — dict(). */
export function indexRow(x, { types, courts }) {
  if (x.list === 't') {
    return [
      types.id(normalizeCompact(terrorTypeLabel(x.articles))),
      courts.id(''),
      x.since || '',
      x.added || '',
      x.removed || '',
      normalizeCompact([x.name, x.translit, x.aka, x.birth].filter(Boolean).join('\n')),
      x.id,
      PSER.terror,
      x.editOf || '',
      x.replacedBy || '',
      2,
      x.num || 0,
      x.mergedInto || '',
    ];
  }
  if (x.list === 'w') {
    return [
      types.id(normalizeCompact(wantedTypeLabel(x.agency))),
      courts.id(normalizeCompact(x.region || '')),
      x.date || '',
      x.added || '',
      x.removed || '',
      normalizeCompact([x.name, ...(x.aliases || []), x.year].filter(Boolean).join('\n')),
      x.id,
      WSER[AGENCY_KEY[x.agency]] || 0,
      x.editOf || '',
      x.replacedBy || '',
      3,
      0,
    ];
  }
  if (x.list === 'p') {
    return [
      types.id(normalizeCompact(x.kgb ? [articlesLabel(x.articles), TERROR_MARK, articlesLabel(x.kgb.articles)].filter(Boolean).join(' · ') : articlesLabel(x.articles))),
      courts.id(normalizeCompact(x.court || '')),
      x.date || '',
      x.added || '',
      x.removed || '',
      normalizeCompact([x.name, x.translit, x.kgb?.translit, x.kgb?.aka, x.birth].filter(Boolean).join('\n')),
      x.id,
      PSER[personSeries(x.articles)] || 0,
      x.editOf || '',
      x.replacedBy || '',
      2,
      x.num || 0,
      ...(x.kgb ? [1] : []),
    ];
  }
  if (x.list === 'f') {
    return [
      types.id(normalizeCompact(KIND[x.kind] || KIND.formation)),
      courts.id(normalizeCompact(DECIDER[x.decidedBy] || '')),
      x.date || '',
      x.added || '',
      x.removed || '',
      normalizeCompact([x.name, x.alias, x.links, x.address, x.basis].filter(Boolean).join('\n')),
      x.id,
      DEC[x.decidedBy] || 0, '', '', 1,
    ];
  }
  return [
    types.id(normalizeCompact(x.type)),
    courts.id(normalizeCompact(courtName(x.court))),
    x.date || '',
    x.added || '',
    x.removed || '',
    normalizeCompact(x.name),
    x.id,
    ART[extractArticle(x.court)?.code] || 0,
    x.editOf || '',
    x.replacedBy || '',
    0,
  ];
}

/**
 * Улівае пералік КДБ у спіс фізічных асоб: жывы запіс КДБ пра таго ж чалавека, што і жывы запіс пераліку МУС (тое ж
 * імя і тая ж поўная дата нараджэння, адназначная пара), не паказваецца асобна: ён атрымлівае
 * mergedInto (id запісу МУС; у пошуку такія радкі схаваныя, у «Новым» бачныя, а пастаянная спасылка вядзе на запіс
 * МУС), а запіс МУС — kgb з палямі пераліку КДБ (у фрагмент: пазнака «тэрарыст · КДБ» на картцы і палі на старонцы
 * запісу; у індэкс — словы для пошуку і 13-ы слот). Запіс КДБ без пары застаецца самастойным запісам спіса асоб
 * (серыя terror). Лічыцца пры кожнай зборцы — выбыў адзін з запісаў, сувязь знікае. db мяняецца на месцы; вяртае
 * колькасць уліных запісаў. У stats лічым супадзенні па імені без адназначнай пары, без персанальных даных.
 */
export function foldTerror(db, stats = {}) {
  const people = new Map(), mvdNames = new Set();
  Object.assign(stats, { ambiguous: 0, unmatchedBirth: 0 });
  for (const x of db) {
    if (x.list === 'p') delete x.kgb;
    else if (x.list === 't') delete x.mergedInto;
    else continue;
    if (x.removed || x.replacedBy || !x.name?.trim()) continue;
    const name = idNormalize(x.name);
    if (x.list === 'p') mvdNames.add(name);
    const key = `${name}|${x.birth}`;
    if (!people.has(key)) people.set(key, { name, p: [], t: [] });
    people.get(key)[x.list].push(x);
  }
  let merged = 0;
  for (const group of people.values()) {
    if (!group.t.length || !mvdNames.has(group.name)) continue;
    if (!group.p.length || !sameBirth(group.p[0].birth, group.t[0].birth)) {
      stats.unmatchedBirth += group.t.length;
      continue;
    }
    if (group.p.length !== 1 || group.t.length !== 1) {
      stats.ambiguous += group.t.length;
      continue;
    }
    const p = group.p[0], x = group.t[0];
    x.mergedInto = p.id;
    p.kgb = { id: x.id, num: x.num, basis: x.basis, articles: x.articles, status: terrorStatus(x.basis), since: x.since || '' };
    if (x.aka) p.kgb.aka = x.aka;
    if (x.translit && idNormalize(x.translit) !== idNormalize(p.translit || '')) p.kgb.translit = x.translit;
    merged++;
  }
  return merged;
}

/**
 * Магчымае супадзенне паводле імя (ці яго варыянта з базы вышуку) і года нараджэння.
 * Улічваем толькі актыўныя запісы без канфліктаў у крыніцы. У also — спасылкі ў абодва бакі.
 * Для кожнай спасылкі з вышуку ў alsoSources захоўваем крыніцу запісу (p — МУС, t — КДБ).
 */
export function linkLists(db) {
  const live = (x) => !x.removed && !x.replacedBy && !x.sourceVariants;
  const key = (name, year) => `${idNormalize(name)}|${year}`;
  const persons = new Map();
  for (const x of db) {
    delete x.also;
    delete x.alsoSources;
    if (!live(x) || !['p', 't'].includes(x.list) || x.mergedInto || !x.name || !validBirth(x.birth)) continue;
    const k = key(x.name, x.birth.slice(-4));
    if (!persons.has(k)) persons.set(k, []);
    persons.get(k).push(x);
  }
  let pairs = 0;
  for (const x of db) {
    if (x.list !== 'w' || !live(x)) continue;
    const matches = new Set([x.name, ...(x.aliases || [])].filter(Boolean).flatMap(n => persons.get(key(n, x.year)) || []));
    for (const person of matches) {
      (person.also ??= []).push(x.id);
      (x.also ??= []).push(person.id);
      (x.alsoSources ??= []).push(person.list);
      pairs++;
    }
  }
  return pairs;
}

/**
 * Поўны запіс для фрагмента. Адрас і даведку фізічных асоб не публікуем.
 * Поле part — нумар .doc-часткі пераліку (адрасы частак у меце), kgb —
 * палі пераліку КДБ, калі чалавек ёсць і там (foldTerror). Запіс пераліку КДБ ідзе ў фрагмент як асоба (list 'p')
 * з пазнакай крыніцы src: 'kgb', станам справы (status) і mergedInto — id запісу МУС пра таго ж чалавека.
 */
export const chunkRecord = (x) => (x.list === 'w'
  ? { id: x.id, list: 'w', name: x.name, aliases: x.aliases, year: x.year, nationality: x.nationality, region: x.region, agency: x.agency, date: x.date, before: x.before, first: x.first, category: x.category, rf: x.rf, also: x.also, alsoSources: x.alsoSources, sourceVariants: x.sourceVariants }
  : x.list === 't'
  ? { id: x.id, list: 'p', src: 'kgb', num: x.num, name: x.name, translit: x.translit, aka: x.aka, citizenship: x.citizenship, birth: x.birth, basis: x.basis, articles: x.articles, status: terrorStatus(x.basis), since: x.since, mergedInto: x.mergedInto, also: x.also }
  : x.list === 'p'
  ? { id: x.id, list: 'p', num: x.num, name: x.name, translit: x.translit, citizenship: x.citizenship, birth: x.birth, basis: x.basis, articles: x.articles, included: x.included, date: x.date, part: x.part, kgb: x.kgb, also: x.also }
  : x.list === 'f'
    ? { id: x.id, list: 'f', kind: x.kind, name: x.name, alias: x.alias, links: x.links, address: x.address, basis: x.basis, decidedBy: x.decidedBy, date: x.date, included: x.included, info: x.info, logo: x.logo }
    : { id: x.id, type: x.type, name: x.name, court: x.court, order: x.order });

/**
 * Публічны meta.json: адрасы крыніц не трапляюць; звесткі пра іншыя спісы — у meta.formations / meta.persons / meta.wanted /
 * meta.terror (null, калі няма). sourceDate вышуку (дата файла Медыязоны) і пераліку КДБ (дата версіі пераліку) —
 * публічныя: яны паказваюцца ў шапцы; адрас Telegram-канала КДБ (channel) — таксама. Выключэнне — .doc-часткі пераліку
 * асоб (meta.persons.files, па парадку частак): старонка запісу дае спасылку на файл, у якім чалавек ёсць. Лакальны
 * запуск (file://) у публічную мету не трапляе.
 */
export function publicMeta(meta, fmeta = {}, pmeta = {}, wmeta = {}, tmeta = {}) {
  const strip = ({ sourcePage, sourceFile, sourceFiles, ...rest }) => rest; // eslint-disable-line no-unused-vars
  const pub = strip(meta), f = strip(fmeta), p = strip(pmeta), w = strip(wmeta), t = strip(tmeta);
  // Нумар часткі мусіць адпавядаць месцу ў масіве, нават калі асобная спасылка непублічная.
  const files = (pmeta.sourceFiles || []).map(u => {
    try {
      const url = new URL(u);
      return url.protocol === 'https:' && !url.username && !url.password ? url.origin + url.pathname : null;
    } catch { return null; }
  });
  if (files.some(Boolean)) p.files = files;
  pub.formations = Object.keys(f).length ? f : null;
  pub.persons = Object.keys(p).length ? p : null;
  pub.wanted = Object.keys(w).length ? w : null;
  pub.terror = Object.keys(t).length ? t : null;
  return pub;
}

export function esc(s) { return String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])); }

/** RSS: апошнія даданыя запісы (або па даце рашэння, пакуль няма гісторыі абнаўленняў); site — адрас сайта са слэшам. */
export function feed(rows, meta, site) {
  // выпраўлены запіс захоўвае guid сваёй першай версіі — чытач стужак не паказвае яго як новы
  const editOf = new Map(rows.filter((x) => x.editOf).map((x) => [x.id, x.editOf]));
  const root = (id) => { let cur = id; for (let i = 0; i < 8 && editOf.has(cur); i++) cur = editOf.get(cur); return cur; };
  const withAdded = rows.filter((x) => x.added && !x.removed && !x.replacedBy && !x.sourceVariants);
  const pick = (withAdded.length ? withAdded.sort((a, b) => b.added.localeCompare(a.added)) : rows.filter((x) => x.list === 'm' && !x.removed && !x.replacedBy).sort((a, b) => (b.date || '').localeCompare(a.date || ''))).slice(0, 100);
  const items = pick.map((x) => {
    const when = new Date(x.added || x.date || x.since || meta.updated).toUTCString();
    const title = (x.list === 'w' ? personName(x.name) : x.name).replace(/\s+/g, ' ').slice(0, 140);
    const category = x.list === 'w' ? 'Вышук РФ (база МУС РФ паводле Медыязоны)' : x.list === 't' ? 'Фізічная асоба (пералік КДБ — тэрарыстычная дзейнасць)' : x.list === 'p' ? 'Фізічная асоба (пералік МУС)' : x.list === 'f' ? 'Экстрэмісцкае фарміраванне (МУС/КДБ)' : x.type;
    // фізічная асоба: транслітарацыя і падстава — без даты нараджэння і адраса;
    // пералік КДБ: падстава і версія пераліку, у якой запіс з’явіўся; хто ёсць і ў пераліку МУС — спасылка вядзе на запіс МУС;
    // вышук РФ: ведамства-ініцыятар, рэгіён і дата вышуку — без года нараджэння (ён на старонцы запісу)
    const body = x.list === 'w' ? [x.agency && `Па запыце: ${x.agency}${x.region ? `, ${x.region}` : ''}`, !x.agency && x.region, isIsoDate(x.date) ? `Абвешчаны ў вышук: ${x.date.split('-').reverse().join('.')}` : x.before && `У базе вышуку да ${x.before.split('-').reverse().join('.')}`].filter(Boolean).join('\n\n')
      : x.list === 't' ? [x.translit, x.basis, x.since && `У пераліку КДБ з версіі ад ${x.since.split('-').reverse().join('.')}`, x.mergedInto && 'Ёсць і ў пераліку фізічных асоб МУС'].filter(Boolean).join('\n\n')
      : x.list === 'p' ? [x.translit, x.basis, x.included && `Уключаны ў пералік: ${x.included}`].filter(Boolean).join('\n\n')
      : x.list === 'f' ? [x.alias, x.links, x.basis].filter(Boolean).join('\n\n') : `${x.name}\n\n${x.court}`;
    return `<item><title>${esc(title)}</title><link>${site}#/r/${x.mergedInto || x.id}</link><guid isPermaLink="false">${root(x.id)}</guid><pubDate>${when}</pubDate><category>${esc(category)}</category><description>${esc(body)}</description></item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Пошук па экстрэмісцкіх спісах Беларусі — новыя запісы</title><link>${site}</link><description>Неафіцыйная стужка новых запісаў у Рэспубліканскім спісе экстрэмісцкіх матэрыялаў, пераліку экстрэмісцкіх фарміраванняў МУС/КДБ, пераліку фізічных асоб МУС, пераліку асоб, датычных да тэрарыстычнай дзейнасці (КДБ), і базе вышуку РФ па беларусах (паводле Медыязоны). Абнаўляецца двойчы на дзень.</description><language>be</language><image><url>${site}icon-192.png</url><title>Пошук па экстрэмісцкіх спісах Беларусі</title><link>${site}</link></image><lastBuildDate>${new Date(meta.updated).toUTCString()}</lastBuildDate>
${items}
</channel></rss>`;
}
