/**
 * Паведамленні адміну пра змену стану крыніц — чыстая логіка для scripts/alert.mjs source. Бягучыя мета-файлы
 * параўноўваюцца з тымі, што ў HEAD, і шлюцца толькі пераходы: крыніца перастала/пачала адказваць, уключылася/
 * выключылася запасная; для пералікаў МУС і КДБ sourceError — і недаступная крыніца, і засцярога, што спыніла абнаўленне.
 * steps — вынікі крокаў CI (steps.<id>.outcome): крок упаў, а ў меце няма sourceError — скрыпт не паспеў яе запісаць
 * (таймаўт кроку ці збой да запісу меты); інакш пра такое ніхто б не даведаўся.
 */
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const DIED = new Set(['failure', 'cancelled']); // крок не завяршыўся сам: упаў ці забіты таймаўтам

/** Паведамленні (масіў радкоў HTML) для пераходаў стану; пусты масіў — стан не змяніўся. */
export function sourceMessages({ cur = {}, prev = {}, curF = {}, prevF = {}, curP = {}, prevP = {}, curT = {}, prevT = {}, curW = {}, prevW = {}, steps = {} } = {}) {
  const msgs = [];
  if (Boolean(cur.sourceError) !== Boolean(prev.sourceError)) {
    msgs.push(cur.sourceError ? `⚠️ Крыніца не адказвае: ${esc(cur.sourceError)}` : '✅ Крыніца зноў адказвае.');
  }
  if (Boolean(cur.fallback) !== Boolean(prev.fallback)) {
    msgs.push(cur.fallback ? `⚠️ Афіцыйная крыніца недаступная, узятая запасная: ${esc(cur.sourcePage || '')}` : '✅ Зноў афіцыйная крыніца.');
  }
  // другі спіс: пералік экстрэмісцкіх фарміраванняў (МУС)
  if (Boolean(curF.sourceError) !== Boolean(prevF.sourceError)) {
    msgs.push(curF.sourceError ? `⚠️ Пералік фарміраванняў (МУС) не абнаўляецца: ${esc(curF.sourceError)}` : '✅ Пералік фарміраванняў (МУС) зноў абнаўляецца.');
  }
  if (DIED.has(steps.formations) && !curF.sourceError) {
    msgs.push('⚠️ Крок абнаўлення пераліку фарміраванняў (МУС) не завяршыўся (таймаўт ці збой да запісу меты).');
  }
  // трэці спіс: пералік фізічных асоб (МУС, некалькі .doc)
  if (Boolean(curP.sourceError) !== Boolean(prevP.sourceError)) {
    msgs.push(curP.sourceError ? `⚠️ Пералік фізічных асоб (МУС) не абнаўляецца: ${esc(curP.sourceError)}` : '✅ Пералік фізічных асоб (МУС) зноў абнаўляецца.');
  }
  if (DIED.has(steps.persons) && !curP.sourceError) {
    msgs.push('⚠️ Крок абнаўлення пераліку фізічных асоб (МУС) не завяршыўся (таймаўт ці збой да запісу меты).');
  }
  // пералік КДБ: асобы, датычныя да тэрарыстычнай дзейнасці (xlsx з Telegram-канала КДБ ці лакальна)
  if (curT.pendingImport && (!prevT.pendingImport || curT.availableDate !== prevT.availableDate)) {
    const link = Number.isSafeInteger(curT.availablePost)
      ? ' <a href="https://t.me/KGB_BY_channel/' + curT.availablePost + '">Допіс з файлам</a>' : '';
    msgs.push('⚠️ КДБ апублікаваў пералік ад ' + esc(curT.availableDate) + '. У базе застаецца версія ад ' + esc(curT.sourceDate) + '.' + link);
  } else if (prevT.pendingImport && !curT.pendingImport && curT.sourceDate >= prevT.availableDate) {
    msgs.push('✅ Імпартаваны пералік КДБ ад ' + esc(curT.sourceDate) + '.');
  } else if (!curT.pendingImport && Boolean(curT.sourceError) !== Boolean(prevT.sourceError)) {
    msgs.push(curT.sourceError ? `⚠️ Пералік КДБ (тэрарыстычная дзейнасць) не абнаўляецца: ${esc(curT.sourceError)}` : '✅ Пералік КДБ (тэрарыстычная дзейнасць) зноў абнаўляецца.');
  }
  if (DIED.has(steps.terror) && !curT.sourceError) {
    msgs.push('⚠️ Крок абнаўлення пераліку КДБ (тэрарыстычная дзейнасць) не завяршыўся (таймаўт ці збой да запісу меты).');
  }
  // чацвёрты спіс: база вышуку РФ па беларусах (JSON Медыязоны)
  if (Boolean(curW.sourceError) !== Boolean(prevW.sourceError)) {
    msgs.push(curW.sourceError ? `⚠️ База вышуку РФ (Медыязона) не абнаўляецца: ${esc(curW.sourceError)}` : '✅ База вышуку РФ (Медыязона) зноў абнаўляецца.');
  }
  if (DIED.has(steps.wanted) && !curW.sourceError) {
    msgs.push('⚠️ Крок абнаўлення базы вышуку РФ (Медыязона) не завяршыўся (таймаўт ці збой да запісу меты).');
  }
  for (const [label, current, previous] of [
    ['Матэрыялы', cur, prev], ['Фарміраванні МУС', curF, prevF], ['Фізічныя асобы МУС', curP, prevP],
    ['КДБ', curT, prevT], ['Вышук РФ', curW, prevW],
  ]) {
    const stale = m => m.sourceError || m.pendingImport || m.publicationStale || m.fallback;
    if (!stale(current) || !stale(previous) || current.checked === previous.checked) continue;
    const week = m => Math.floor(Date.parse(m.checked) / (7 * 86400_000));
    if (week(current) > week(previous) && current.availableDate === previous.availableDate) {
      msgs.push('⚠️ ' + label + ' — па-ранейшаму няма пацверджанага абнаўлення.' +
        (current.pendingImport ? ' Чакаецца файл ад ' + esc(current.availableDate) + '.' : ''));
    }
  }
  return msgs;
}
