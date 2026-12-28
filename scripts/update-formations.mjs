#!/usr/bin/env node
/**
 * Другі спіс: «Перечень организаций, формирований, ИП, причастных к экстремистской деятельности»
 * (рашэнні МУС і КДБ). МУС публікуе яго .xlsx-файлам у навіне (SOURCE_PAGE); старонка — Angular-SPA,
 * але пререндэраны HTML аддаецца з параметрам ?_escaped_fragment_=.
 *
 * Спампоўвае xlsx → разбірае (scripts/parse-formations.mjs) → даўносіць новыя запісы ў data/formations.json.
 * Структура і засцярогі — як у scripts/update.mjs для матэрыялаў (агульнае зліццё — mergeList у scripts/merge.mjs);
 * базу матэрыялаў і data/meta.json не кранае. Першы імпарт: added = null для ўсіх — нічога не лічыцца «новым»
 * і не ідзе ў дайджэст. Крыніца недаступная — sourceError у data/formations-meta.json, exit 0, база застаецца.
 *
 * Спісы фізічных асоб (.doc на той жа старонцы) наўмысна не бяруцца — гл. scripts/update-persons.mjs.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { CACHE_DIR, DATA_DIR, FORCE, downloadBuffer, writeJson, readLocal, FormatError, publicUrl, findLinks, readJson, runMain, writeSourceError } from './common.mjs';
import { mergeList } from './merge.mjs';
import { mvdHosts, mvdVersion, resolveMvd } from './source-policy.mjs';
import { readXlsx, xlsxModified } from './xlsx.mjs';
import { parseFormations } from './parse-formations.mjs';

const DB_FILE = path.join(DATA_DIR, 'formations.json');
const META_FILE = path.join(DATA_DIR, 'formations-meta.json');
const FILE_TIMEOUT = 120_000;
const MIN_ITEMS = 100;      // менш — змяніўся фармат файла ці ўзяты не той файл
const MAX_ADDED = Number(process.env.MAX_ADDED) || 100; // спіс расце на адзінкі за раз
// той жа запіс (назва + першае рашэнне): змена гэтых палёў — праўка моўчкі (edited), а не новы запіс
const FIELDS = ['kind', 'name', 'alias', 'links', 'address', 'basis', 'decidedBy', 'date', 'included', 'info', 'logo'];

const now = new Date().toISOString();
const today = now.slice(0, 10);
const localFile = process.argv[2]; // неабавязкова: лакальны .xlsx для тэсту

/** Спасылка на xlsx з пераліку арганізацый: сярод усіх .xlsx на старонцы — той, чый подпіс згадвае «организаций». */
export function findXlsxUrl(html, pageUrl) {
  const links = findLinks(html, pageUrl, /\.xlsx(?:[?#]|$)/i);
  if (!links.length) throw new Error('На старонцы не знойдзена спасылак на .xlsx');
  const matches = links.filter(l => /организаци|формировани/i.test(l.label));
  const urls = [...new Set((matches.length ? matches : links).map(l => l.url))];
  if (urls.length !== 1) throw new FormatError('Нельга адназначна вызначыць XLSX фарміраванняў');
  return urls[0];
}

async function main() {
  const meta = await readJson(META_FILE), db = await readJson(DB_FILE);
  let files, sourcePage, fallback;
  if (localFile) {
    files = [{ buf: await readLocal(localFile, 8_000_000) }];
  } else {
    try {
      ({ files, sourcePage, fallback } = await resolveMvd('formations', findXlsxUrl, async url => [
        { url: publicUrl(url), ...(await downloadBuffer(url, { timeout: FILE_TIMEOUT, maxBytes: 8_000_000, hosts: mvdHosts })) },
      ]));
    } catch (e) {
      if (e instanceof FormatError) throw e;
      await writeSourceError(META_FILE, e.message, now);
      console.warn('Крыніца фарміраванняў МУС недаступная, база захавана.');
      return;
    }
  }
  const { buf } = files[0];
  const parsed = parseFormations(readXlsx(buf));
  console.log(`Разабрана запісаў у крыніцы: ${parsed.length}`);
  if (parsed.length < MIN_ITEMS) throw new Error(`Занадта мала запісаў (${parsed.length}) — магчыма, змяніўся фармат файла ці ўзяты не той файл`);
  const version = mvdVersion({ db, parsed, fallback, kind: 'formations', meta, files, now, manual: Boolean(localFile), modified: xlsxModified(buf) });
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(path.join(CACHE_DIR, 'formations.xlsx'), buf);

  await fs.mkdir(DATA_DIR, { recursive: true });
  const { out, added, removed, restored, edited, initial } = mergeList(db, parsed, { today, force: FORCE, maxAdded: MAX_ADDED, fields: FIELDS });
  await writeJson(DB_FILE, out);

  await writeJson(META_FILE, {
    updated: added || removed || restored || edited || !meta.updated ? today : meta.updated,
    ...version, sourcePage: sourcePage || meta.sourcePage, fallback: fallback ?? meta.fallback ?? false,
    sourceFile: files[0].url || null,
    total: out.filter((x) => !x.removed).length,
    lastAdded: added && !initial ? today : meta.lastAdded || null,
    lastAddedCount: initial ? 0 : added || meta.lastAddedCount || 0,
  }, true);
  console.log(`Фарміраванні: дададзена ${added}, выпраўлена ${edited}, знікла ${removed}, усяго ў базе ${out.length}${initial ? ' (першы імпарт — без пазнакі «новае»)' : ''}`);
}

// пры імпарце з тэстаў (findXlsxUrl) нічога не запускаем. Засцярога спрацавала ці зламаўся разбор: sourceError у меце
// (сайт папярэдзіць, адмін атрымае алерт пры змене стану), база не кранаецца, exit 1 — крок у CI ідзе
// з continue-on-error, таму без гэтага збой быў бы нямы.
runMain(import.meta.url, main, { metaFile: localFile ? null : META_FILE });
