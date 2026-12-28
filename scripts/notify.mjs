#!/usr/bin/env node
/**
 * Дайджэст новых запісаў у Telegram-канал (запускаецца ў CI пасля абнаўлення). Адбор, фарматаванне і разбіццё
 * на паведамленні — scripts/digest.mjs; тут — файлы, пробны рэжым і адпраўка.
 * Патрабуе TELEGRAM_BOT_TOKEN і TELEGRAM_CHAT_ID; без іх проста выходзіць.
 * TELEGRAM_TEST=1 — пробнае паведамленне з узорам апошніх запісаў: у адмін-чат (TELEGRAM_ADMIN_CHAT_ID),
 * толькі ў асабісты чат адміністратара. Рэальныя новыя запісы ў пробным рэжыме не кранаюцца і не пазначаюцца.
 *
 * Абарона ад дублёў: адпраўленыя id захоўваюцца ў data/notified.json (камітуецца ў рэпо).
 * Воркфлоў ходзіць двойчы на суткі, таму «новае за сёння» само па сабе не крытэрый —
 * шлём толькі тое, чаго яшчэ не было ў канале. Незасланае за апошнія WINDOW_DAYS дзён
 * дабіраецца пры наступным запуску, калі адпраўка ўпала. Выпраўлены ў крыніцы запіс (editOf)
 * не абвяшчаецца, калі яго папярэднюю версію ўжо дасылалі.
 * Сеткавы збой паўтараецца (fetchRetry); калі не дапамагло — exit 1: джоб чырвоны, але даныя камітуюцца і сайт
 * публікуецца (незалежная публікацыя), а дайджэст дашле наступны запуск.
 */
import path from 'node:path';
import { DATA_DIR, fetchRetry, readJson, runMain, validDay, writeJson } from './common.mjs';
import { buildDigest, plural, selectFresh, shiftDays } from './digest.mjs';
import { foldTerror } from './index-rows.mjs';

const STATE_FILE = path.join(DATA_DIR, 'notified.json');
async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID, adminChat = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim();
  const SITE = (process.env.SITE_URL || 'https://elist.itbeard.com/').replace(/\/?$/, '/');
  const test = ['1', 'true'].includes(process.env.TELEGRAM_TEST);
  const WINDOW_DAYS = 7;   // як глыбока дабіраем незасланыя запісы
  const KEEP_DAYS = 60;    // як доўга трымаем адзнакі ў data/notified.json

  if (test && !/^[1-9]\d*$/.test(adminChat || '')) throw new Error('Для тэсту патрэбны прыватны адмін-чат');
  if (!token || (!test && !chat)) { console.log('Telegram не наладжаны — прапускаю.'); return; }

  const materials = await readJson(path.join(DATA_DIR, 'materials.json'));
  const formations = await readJson(path.join(DATA_DIR, 'formations.json'));
  const persons = await readJson(path.join(DATA_DIR, 'persons.json'));
  const wanted = await readJson(path.join(DATA_DIR, 'wanted.json'));
  const terror = await readJson(path.join(DATA_DIR, 'terror.json'));
  const db = [...materials.map((x) => ({ ...x, list: 'm' })), ...formations.map((x) => ({ ...x, list: 'f' })), ...persons.map((x) => ({ ...x, list: 'p' })), ...terror.map((x) => ({ ...x, list: 't' })), ...wanted.map((x) => ({ ...x, list: 'w' }))];
  // хто з пераліку КДБ ёсць і ў пераліку МУС — спасылка ў дайджэсце вядзе на запіс МУС, а ў суме па спісах ён лічыцца адзін раз
  const merged = foldTerror(db);
  const byId = new Map(db.map((x) => [x.id, x]));
  const live = (a) => a.filter((x) => !x.removed).length;
  const totals = { m: live(materials), f: live(formations), p: live(persons), t: live(terror), w: live(wanted) }; // памер кожнага спіса для шапкі
  totals.all = totals.m + totals.f + totals.p + totals.t + totals.w - merged;
  const sent = checkedSent(await readJson(STATE_FILE));
  const today = new Date().toISOString().slice(0, 10);
  const since = shiftDays(today, -WINDOW_DAYS);

  // Пробны рэжым: заўсёды ўзор з апошніх запісаў, а не рэальныя новыя — інакш яны пайшлі б у канал двойчы.
  const fresh = test
    ? [
      ...materials.filter((x) => !x.removed).sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 3).map((x) => ({ ...x, list: 'm' })),
      ...formations.filter((x) => !x.removed).slice(-1).map((x) => ({ ...x, list: 'f' })),
      ...persons.filter((x) => !x.removed).slice(-1).map((x) => ({ ...x, list: 'p' })),
      ...terror.filter((x) => !x.removed).slice(-1).map((x) => ({ ...x, list: 't' })),
      ...wanted.filter((x) => !x.removed && x.date).slice(-1).map((x) => ({ ...x, list: 'w' })),
    ]
    : selectFresh(db, sent, since);
  if (!fresh.length) { console.log('Новых запісаў няма — паведамленне не патрэбнае.'); return; }
  const target = test ? adminChat : chat;
  const n = fresh.length;
  const { messages, ids } = buildDigest(fresh, { site: SITE, test, today, totals });

  /** Захаваць адзнакі пра адпраўку, адкінуўшы старыя (файл не расце бясконца). */
  async function saveState() {
    const keepFrom = shiftDays(today, -KEEP_DAYS);
    const kept = Object.fromEntries(Object.entries(sent).filter(([, d]) => d >= keepFrom).sort());
    await writeJson(STATE_FILE, { sent: kept }, true);
  }

  await deliverDigest({ messages, ids }, {
    sent, byId, today, test, saveState,
    send: (text, i) => fetchRetry(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: target, text, parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        disable_notification: i > 0, // гук — толькі на першую частку
      }),
    }, { label: 'Telegram' }),
  });
  console.log(`Адпраўлена ў Telegram${test ? ' (тэст)' : ''}: ${n} ${plural(n, 'запіс', 'запісы', 'запісаў')}, ${messages.length} ${plural(messages.length, 'паведамленне', 'паведамленні', 'паведамленняў')}.`);
}

/** Адсутнасць гісторыі адпраўкі стварае рызыку паўторнай рассылкі. */
export function checkedSent(state) {
  const sent = state?.sent;
  if (!sent || typeof sent !== 'object' || Array.isArray(sent) || !Object.keys(sent).length ||
      Object.entries(sent).some(([id, date]) => !/^[0-9a-f]{12}$/.test(id) || !validDay(date))) {
    throw new Error('Пашкоджана гісторыя адпраўкі ў notified.json');
  }
  return sent;
}

export async function deliverDigest({ messages, ids }, { sent, byId, today, test, send, saveState }) {
  if (!messages.length || messages.length !== ids.length ||
      ids.some(group => !group.length || group.some(id => !byId.has(id)))) {
    throw new Error('Няправільная чарга дайджэсту');
  }
  for (const [i, text] of messages.entries()) {
    const response = await send(text, i);
    if (!response.ok) throw new Error(`Telegram HTTP ${response.status}`);
    const result = await response.json().catch(() => null);
    if (result?.ok !== true) throw new Error('Telegram не пацвердзіў адпраўку');
    if (test) continue;
    for (const id of ids[i]) {
      sent[id] = today;
      const prev = byId.get(id)?.editOf;
      if (prev) sent[prev] = today;
    }
    await saveState();
  }
}

runMain(import.meta.url, main);
