#!/usr/bin/env node
/**
 * data/materials.json + data/formations.json + data/persons.json + data/terror.json + data/wanted.json → public/data/{index.json,
 * chunks/N.json, meta.json}, public/feed.xml і GEO-файлы. Індэкс: кампактныя нармалізаваныя радкі для пошуку
 * (scripts/index-rows.mjs); фрагменты: поўныя запісы, якія браўзер падцягвае ляніва толькі для паказу. Перад гэтым — пералік
 * КДБ уліваецца ў спіс фізічных асоб (foldTerror: хто ёсць і ў пераліку МУС — адной карткай) і лічацца крос-спасылкі паміж
 * асобамі і базай вышуку РФ (linkLists). GEO-факты па гадах лічацца толькі па матэрыялах.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { dateWords } from '../src/lib/court.js';
import { ROOT } from './common.mjs';
import { readDatabase } from './validate-data.mjs';
import { writeSnapshot } from './snapshot.mjs';
import { CHUNK, chunkRecord, dict, feed, foldTerror, indexRow, linkLists, publicMeta } from './index-rows.mjs';
import { writeGeo } from './geo.mjs';

const OUT = path.join(ROOT, 'public', 'data');
// адрас сайта для RSS і пастаянных спасылак (у CI — GitHub Pages)
const SITE = (process.env.SITE_URL || 'https://elist.itbeard.com/').replace(/\/?$/, '/');
// шлях, з якога аддаецца сайт (GitHub Pages праекта — падтэчка)
const BASE = (process.env.BASE_PATH || '/').replace(/\/?$/, '/');

const {
  materials: { data: materials, meta }, formations: { data: formations, meta: fmeta },
  persons: { data: persons, meta: pmeta }, wanted: { data: wanted, meta: wmeta },
  terror: { data: terror, meta: tmeta },
} = await readDatabase();
const db = [...materials.map((x) => ({ ...x, list: 'm' })), ...formations.map((x) => ({ ...x, list: 'f' })), ...persons.map((x) => ({ ...x, list: 'p' })), ...wanted.map((x) => ({ ...x, list: 'w' })), ...terror.map((x) => ({ ...x, list: 't' }))];
const matching = {};
const merged = foldTerror(db, matching);
console.log(`Не злітыя супадзенні імёнаў МУС і КДБ: розныя або няпоўныя даты нараджэння — ${matching.unmatchedBirth}, некалькі кандыдатаў — ${matching.ambiguous}`);
const linked = linkLists(db);
const dicts = { types: dict(), courts: dict() };
const items = db.map((x) => indexRow(x, dicts));
const dates = Object.fromEntries([...new Set(items.map((i) => i[2]))].filter(Boolean).map((d) => [d, dateWords(d)]));

await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(path.join(OUT, 'chunks'), { recursive: true });
await fs.writeFile(path.join(OUT, 'index.json'), JSON.stringify({ chunk: CHUNK, types: dicts.types.list(), courts: dicts.courts.list(), dates, items }));
for (let c = 0; c * CHUNK < db.length; c++) {
  await fs.writeFile(path.join(OUT, 'chunks', `${c}.json`), JSON.stringify(db.slice(c * CHUNK, (c + 1) * CHUNK).map(chunkRecord)));
}
if (items.some((row, i) => row[6] !== db[i].id)) throw new Error('Памылка адпаведнасці індэкса базе');
const byId = new Map(db.map(row => [row.id, row]));
for (const row of db) {
  if (row.also?.some(id => !byId.get(id)?.also?.includes(row.id))) throw new Error('Аднабаковая спасылка');
  if (row.mergedInto && byId.get(row.mergedInto)?.birth !== row.birth) throw new Error('Розныя даты ў злітых запісах');
}
const pub = publicMeta(meta, fmeta, pmeta, wmeta, tmeta);
await fs.writeFile(path.join(OUT, 'meta.json'), JSON.stringify(pub, null, 2));
await writeSnapshot(OUT);
await fs.writeFile(path.join(ROOT, 'public', 'feed.xml'), feed(db, meta, SITE));
// GEO: robots.txt, llms.txt, sitemap.xml і статычныя FAQ-старонкі (статыстыка па гадах — толькі матэрыялы)
const geoFiles = await writeGeo({ root: ROOT, site: SITE, base: BASE, db: materials, meta: pub });
const size = (await fs.stat(path.join(OUT, 'index.json'))).size;
console.log(`Індэкс: ${materials.length} матэрыялаў + ${formations.length} фарміраванняў + ${persons.length} фізічных асоб + ${terror.length} з пераліку КДБ (${merged} ёсць і ў пераліку МУС) + ${wanted.length} у вышуку РФ (${linked} звязаных з асобамі), ${(size / 1e6).toFixed(2)} MB, фрагментаў: ${Math.ceil(db.length / CHUNK)}`);
console.log(`GEO: ${geoFiles.join(', ')}`);
