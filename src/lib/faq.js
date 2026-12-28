/**
 * Факты пра сайт і FAQ — агульная крыніца для статычных старонак, llms.txt
 * і Schema.org-разметкі (GEO: генератыўныя рухавікі цытуюць самадастатковыя
 * фрагменты з канкрэтнымі лічбамі, датамі і пытаннямі-загалоўкамі).
 */

import { lastSuccess, pendingImport } from './freshness.js';

/** 5989 → «5 989». */
export const fmtNum = (n) => String(n ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** ISO → «26.08.2026». */
export const fmtDay = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('.') : '');

/** Адсутнасць дакумента, недаступнасць крыніцы і дата файла незалежныя ад паспяховай праверкі. */
function sourceFacts(m = {}) {
  return {
    checked: fmtDay(lastSuccess(m)),
    changed: fmtDay(m.updated),
    version: fmtDay(m.sourceDate),
    failed: Boolean(m.sourceError),
    stale: Boolean(m.publicationStale),
    mirror: Boolean(m.fallback),
    pending: pendingImport(m),
    available: fmtDay(m.availableDate),
  };
}

function statusLine(s, lang) {
  const en = lang === 'en';
  const lines = [];
  if (s.version) lines.push(en ? `version of ${s.version}` : `версія ад ${s.version}`);
  else if (s.changed) lines.push(en ? `copy updated ${s.changed}` : `абнаўленне копіі ${s.changed}`);
  if (s.checked) lines.push(en ? `last successful check ${s.checked}` : `апошняя ўдалая праверка ${s.checked}`);
  if (s.failed) lines.push(en ? 'source check failed' : 'збой праверкі крыніцы');
  if (s.stale) lines.push(en ? 'publication may be outdated' : 'публікацыя магла састарэць');
  if (s.mirror) lines.push(en ? 'backup source' : 'запасная крыніца');
  if (s.pending) lines.push(en ? `awaiting import${s.available ? ` of the ${s.available} version` : ''}` : `чакаецца імпарт${s.available ? ` версіі ад ${s.available}` : ''}`);
  return lines.length ? ` (${lines.join(', ')})` : '';
}

/** Базавыя факты з публічнага meta.json (даступныя і без самой базы). */
export function siteFacts(meta = {}) {
  const fm = meta.formations || {}, pm = meta.persons || {}, wm = meta.wanted || {}, tm = meta.terror || {};
  const sources = {
    materials: sourceFacts(meta), formations: sourceFacts(fm), persons: sourceFacts(pm),
    wanted: sourceFacts(wm), terror: sourceFacts(tm),
  };
  const updated = [meta, fm, pm, wm, tm].map((m) => m.updated).filter(Boolean).sort().at(-1) || '';
  return {
    sources,
    delayed: Object.values(sources).some((s) => s.failed || s.stale || s.mirror || s.pending),
    total: meta.total || 0,
    totalStr: fmtNum(meta.total || 0),
    updated,
    updatedStr: fmtDay(updated),
    formations: fm.total || 0,
    formationsStr: fmtNum(fm.total || 0),
    formationsUpdatedStr: sources.formations.checked,
    persons: pm.total || 0,
    personsStr: fmtNum(pm.total || 0),
    personsUpdatedStr: sources.persons.checked,
    wanted: wm.total || 0,
    wantedStr: fmtNum(wm.total || 0),
    wantedUpdatedStr: sources.wanted.checked,
    wantedSourceStr: sources.wanted.version,
    terror: tm.total || 0,
    terrorStr: fmtNum(tm.total || 0),
    terrorUpdatedStr: sources.terror.checked,
    terrorSourceStr: sources.terror.version,
  };
}

const freshnessNote = (f, lang) => !f.delayed ? '' : lang === 'en'
  ? ' Some sources are delayed. A missing result does not guarantee absence from the public lists.'
  : ' Частка крыніц адстае. Адсутнасць выніку ў пошуку не гарантуе адсутнасці ў пераліках.';

const otherLists = (f, lang) => {
  const en = lang === 'en';
  const entries = [
    ['formations', en ? 'Interior Ministry / KGB formations' : 'фарміраванняў МУС/КДБ'],
    ['persons', en ? 'individuals on the Interior Ministry list' : 'асоб у пераліку МУС'],
    ['terror', en ? 'individuals on the KGB list' : 'асоб у пераліку КДБ'],
    ['wanted', en ? 'Belarusians in the RF wanted database (per Mediazona)' : 'беларусаў у базе вышуку РФ (паводле Медыязоны)'],
  ].filter(([key]) => f[key]).map(([key, title]) => `${f[key + 'Str']} ${title}${statusLine(f.sources[key], lang)}`);
  return entries.length ? ` ${en ? 'The database also holds' : 'Таксама ў базе'} ${entries.join(', ')}.` : '';
};

/** Статыстыка па самой базе — толькі там, дзе яна ёсць (зборка). */
export function dataStats(db = []) {
  const years = {};
  let info = 0;
  for (const x of db) {
    const y = (x.date || '').slice(0, 4);
    if (/^\d{4}$/.test(y)) years[y] = (years[y] || 0) + 1;
    if (/информационная продукция/i.test(x.type || '')) info += 1;
  }
  return {
    byYear: Object.entries(years).sort((a, b) => b[0].localeCompare(a[0])),
    infoShare: db.length ? Math.round((info / db.length) * 1000) / 10 : 0,
  };
}

const LEGAL_BE = {
  admin: 'Распаўсюд (рэпост, перасылка, публікацыя), выраб, захоўванне і перавозка матэрыялаў са спісу — адміністрацыйнае парушэнне паводле арт. 19.11 КаАП: штраф да 20 базавых велічынь або арышт для фізічных асоб, да 100 БВ для індывідуальных прадпрымальнікаў і да 500 БВ для арганізацый.',
  crime: 'За ўдзел у «экстрэмісцкім фарміраванні», садзейнічанне, данаты ці перадачу інфармацыі — крымінальная адказнасць (арт. 361-1 удзел, 361-2 фінансаванне, 361-4 садзейнічанне КК).',
  wanted: 'У расійскі вышук беларусы трапляюць па запыце беларускіх ведамстваў (МУС, Камітэт дзяржкантролю, КДБ): чалавека шукаюць і ў Беларусі, і ў Расіі, а затрымаць і выдаць могуць у Расіі і ў краінах, якія з ёй супрацоўнічаюць (у прыватнасці, у СНД і АДКБ). Артыкул у базе не пазначаецца. Выключэнне з базы не азначае, што крымінальны пераслед спынены, а адсутнасць у базе — што ў Беларусі няма крымінальнай справы.',
  persons: 'У пералік фізічных асоб трапляюць, як правіла, людзі з прысудам, які ўступіў у сілу, па «экстрэмісцкіх» артыкулах КК (найчасцей 342, 130, 368, 369, 361-х); радзей — асобы, справу якіх суд спыніў па нерэабілітавальных падставах ці якім прызначыў прымусовае лячэнне. Паводле закона «Аб супрацьдзеянні экстрэмізму» уключэнне цягне за сабой абмежаванні — у прыватнасці, на педагагічную і выдавецкую дзейнасць, дзяржаўную і вайсковую службу, валоданне зброяй — да пагашэння ці зняцця судзімасці і яшчэ пяць гадоў пасля; выключаюць з пераліку праз пяць гадоў пасля пагашэння (зняцця) судзімасці, пры адмене прысуду або смерці.',
  terror: 'У пералік КДБ трапляюць людзі з прысудам па «тэрарыстычных» і сумежных артыкулах КК (289, 290-1–290-5, 293, 295, 359, а таксама 130 і 361) і тыя, каго па іх толькі абвінавацілі — яшчэ да суда, нярэдка завочна. Банкі і іншыя фінансавыя арганізацыі абавязаныя замарожваць сродкі і блакаваць аперацыі асоб з пераліку, а перадача такому чалавеку грошай ці маёмасці можа лічыцца фінансаваннем тэрарыстычнай дзейнасці (арт. 290-1 КК). Дат уключэння і выключэння пералік не публікуе.',
};
const LEGAL_EN = {
  admin: 'Distribution (repost, forwarding, publishing), production, storage and transport of listed materials is an administrative offence under Art. 19.11 of the Administrative Code: a fine of up to 20 base units or arrest for individuals, up to 100 base units for sole traders and up to 500 for organisations.',
  crime: 'Participation in an “extremist formation”, assistance, donations or passing information to one is a criminal offence (Criminal Code Art. 361-1 participation, 361-2 financing, 361-4 assistance).',
  wanted: 'Belarusians end up on the Russian wanted list at the request of Belarusian agencies (the Interior Ministry, the State Control Committee, the KGB): the person is sought both in Belarus and in Russia, and can be detained and extradited in Russia and in countries that cooperate with it (in particular the CIS and CSTO). The database does not state the article. Removal from the database does not mean the criminal prosecution has ended, and absence from it does not mean there is no criminal case in Belarus.',
  persons: 'The persons list usually holds people with a final conviction under “extremism” articles of the Criminal Code (most often 342, 130, 368, 369, 361-x); occasionally people whose case a court closed on non-rehabilitating grounds or who were sent for compulsory treatment. Under the Law on Countering Extremism, listing brings restrictions — in particular on teaching, publishing, state and military service and owning weapons — until the conviction is expunged or lifted and for five more years; a person is removed five years after expungement, if the verdict is quashed, or on death.',
  terror: 'The KGB list holds people convicted under “terrorism” and related articles of the Criminal Code (289, 290-1–290-5, 293, 295, 359, as well as 130 and 361) and people merely charged under them — before any trial, often in absentia. Banks and other financial institutions must freeze the assets and block the transactions of listed persons, and giving such a person money or property may count as financing terrorist activity (Art. 290-1 CC). The list publishes no dates of inclusion or removal.',
};

/**
 * FAQ: пытанне — самадастатковы адказ (першы сказ адказвае цалкам).
 * a(f) атрымлівае факты: { totalStr, updatedStr, infoShare }.
 */
export const FAQ = {
  be: [
    {
      q: 'Што такое Рэспубліканскі спіс экстрэмісцкіх матэрыялаў?',
      a: (f) => `Рэспубліканскі спіс экстрэмісцкіх матэрыялаў — афіцыйны пералік тэкстаў, відэа, каналаў, сайтаў, акаўнтаў, кніг і сімвалікі, якія беларускія суды прызналі экстрэмісцкімі. У базе сайта ${f.totalStr} запісаў${statusLine(f.sources.materials, 'be')}. Кожны запіс з’яўляецца пасля рашэння канкрэтнага суда і змяшчае тып матэрыялу, яго апісанне, назву суда і дату рашэння. ${LEGAL_BE.admin}${otherLists(f, 'be')}${freshnessNote(f, 'be')}`,
    },
    {
      q: 'Як праверыць, ці трапіў мой Telegram-канал, нік, сайт ці я сам у спіс?',
      a: () => 'Увядзіце нік, назву канала, спасылку, назву ці імя і прозвішча (кірыліцай або лацінкай, як у пашпарце) у поле пошуку на галоўнай старонцы — вынік з’явіцца адразу, за мілісекунды, і адразу па ўсіх спісах (запісы спісу матэрыялаў пазначаныя чырвонай палоскай і плашкай «Матэрыял», пераліку фарміраванняў — фіялетавай палоскай і плашкай «Фарміраванне», пераліку фізічных асоб — бірузовай палоскай і плашкай «Асоба», з датай нараджэння «д.н.», каб адрозніць цёзак, базы вышуку РФ — бурштынавай палоскай і плашкай «Вышук РФ», з годам нараджэння «г.н.»). Пошук не ўлічвае рэгістар, «ё/е», лацінскую і кірылічную «i» і віды лапак; у запыце адкідаюцца «https://», «www.», «@» у пачатку і «/» у канцы, а пошук падрадковы — кароткі запыт «nick» знойдзе і «@nick», і «t.me/nick», і «nick.by». Кірыліца і лацінка шукаюцца адразу ў абодва бакі (транслітарацыя). Калі дакладных супадзенняў няма, сайт паказвае словы з памылкамі: адна памылка для слоў з 5–7 літар, дзве — ад 8 літар (карацейшыя словы шукаюцца толькі дакладна).',
    },
    {
      q: 'Колькі запісаў у спісе і як часта ён абнаўляецца?',
      a: (f) => `У базе сайта ${f.totalStr} запісаў матэрыялаў${statusLine(f.sources.materials, 'be')}.${otherLists(f, 'be')} Аўтаматычная праверка адбываецца паводле раскладу. Калі крыніца не адказвае або файл не праходзіць праверку, на сайце застаецца папярэдняя копія.${freshnessNote(f, 'be')}`,
    },
    {
      q: 'Што такое пералік фізічных асоб, датычных да экстрэмісцкай дзейнасці?',
      a: (f) => `Пералік грамадзян Беларусі, замежнікаў і асоб без грамадзянства, «датычных да экстрэмісцкай дзейнасці», вядзе МУС. Для сайта выкарыстаны апублікаваныя ведамствам .doc-файлы${f.persons ? `. У базе сайта ${f.personsStr} чалавек${statusLine(f.sources.persons, 'be')}` : ''}. ${LEGAL_BE.persons} На сайце паказваюцца імя, транслітарацыя, грамадзянства, дата нараджэння, падстава і дата ўключэння. Месцазнаходжанне не паказваецца. Сайт паказвае гэтыя запісы з бірузовай палоскай і плашкай «Асоба» і дазваляе шукаць па імені кірыліцай ці лацінкай, а даты нараджэння («д.н.») дапамагаюць адрозніць цёзак. Даведку з пераліку («адбывае пакаранне», «судзімасць не пагашана») сайт не паказвае: МУС не абнаўляе яе ва ўжо апублікаваных частках, таму ў старых запісах яна часта састарэлая. Калі вядомы адрас зыходнага файла, на старонцы запісу ёсць спасылка на адпаведную частку пераліку.`,
    },
    {
      q: 'Што такое база вышуку РФ па беларусах і адкуль гэтыя даныя?',
      a: (f) => `Гэта не афіцыйны спіс Беларусі, а выбарка з базы вышуку МУС РФ: грамадзяне і ўраджэнцы Беларусі, якіх Расія абвясціла ў вышук. Сама база МУС РФ аддае толькі пошук па імені з капчай і не адказвае з-за мяжы, таму даныя бяруцца са штодзённай выбаркі Медыязоны-Беларусь, якая публікуе іх адкрыта${f.wanted ? `. У базе сайта ${f.wantedStr} чалавек${statusLine(f.sources.wanted, 'be')}` : ''}. Дата версіі файла даступная ў шапцы. ${LEGAL_BE.wanted} У кожным запісе — прозвішча, імя і імя па бацьку (як у базе, па-руску), год нараджэння, нацыянальнасць, ведамства Беларусі, па чыім запыце абвешчаны вышук, і яго рэгіён, дата абвяшчэння ў вышук (у часткі запісаў — прыблізная, «да …»), іншыя напісанні імя і пазнака, калі чалавек выключаны з базы. Сайт паказвае гэтыя запісы з бурштынавай палоскай і плашкай «Вышук РФ». Спасылкі паміж вышукам і пералікамі асоб МУС ці КДБ паказваюць магчымыя супадзенні. Аднолькавых імя і года нараджэння недастаткова, каб пацвердзіць асобу.`,
    },
    {
      q: 'Што такое пералік асоб, датычных да тэрарыстычнай дзейнасці (КДБ), і як ён паказваецца на сайце?',
      a: (f) => `Гэта афіцыйны «Перечень организаций и физических лиц, причастных к террористической деятельности», які вядзе КДБ: фізічныя асобы і арганізацыі з рашэннямі беларускіх судоў і КДБ, а побач — замежнікі і арганізацыі з санкцыйных пералікаў ААН (іх сайт не паказвае)${f.terror ? `. У базе сайта ${f.terrorStr} чалавек па беларускіх справах${statusLine(f.sources.terror, 'be')}` : ''}. ${LEGAL_BE.terror} Большасць гэтых людзей ёсць і ў пераліку фізічных асоб МУС, таму на сайце пералік КДБ не асобны спіс: яго людзі ідуць у тым жа спісе «Асобы». Пры адназначным супадзенні імя і поўнай даты нараджэння запісы паказваюцца адной карткай пераліку МУС з малінавай плашкай «тэрарыст · КДБ» і палямі пераліку КДБ на старонцы запісу; астатнія запісы КДБ паказваюцца асобнымі карткамі з малінавай палоскай і плашкай «Тэрарыст · КДБ». Слова «тэрарыст» у пошуку знаходзіць іх усіх. На сайце паказваюцца імя, транслітарацыя, грамадзянства, дата нараджэння, падстава (прысуд ці абвінавачанне з артыкуламі КК) і нумар у пераліку; дат уключэння пералік не публікуе, таму сайт паказвае версію пераліку, у якой запіс з’явіўся. КДБ публікуе абнаўленні ў сваім Telegram-канале. На сайце яны з’яўляюцца толькі пасля атрымання і праверкі файла.`,
    },
    {
      q: 'Што пагражае за рэпост ці захоўванне матэрыялу са спісу?',
      a: () => `${LEGAL_BE.admin} На практыцы падставай для пратакола бываюць стары рэпост, захаваны файл, стыкер ці спасылка ў перапісцы. Гэта не юрыдычная кансультацыя: пры рэальнай праблеме звярніцеся да праваабаронцаў.`,
    },
    {
      q: 'Ці лічыцца парушэннем сама падпіска на канал са спісу?',
      a: () => 'Сама падпіска на канал са спісу ў законе як парушэнне не названая, але пры праверцы тэлефона падпіскі і захаваныя матэрыялы разглядаюць як «захоўванне» і падставу для пытанняў. Перад паездкай у Беларусь праваабаронцы раяць адпісацца, выдаліць чаты, файлы і кэш, і ў ідэале не везці прыладу з такой гісторыяй.',
    },
    {
      q: 'Чым спіс экстрэмісцкіх матэрыялаў адрозніваецца ад спісу экстрэмісцкіх фарміраванняў, пераліку фізічных асоб і базы вышуку РФ?',
      a: (f) => `Гэта чатыры розныя спісы, і сайт шукае адразу па ўсіх. Спіс «экстрэмісцкіх матэрыялаў» фармуюць суды — за яго парушэнне адміністрацыйная адказнасць; запісы маюць чырвоную палоску і плашку «Матэрыял» з артыкулам рашэння. Пералік «экстрэмісцкіх фарміраванняў» вядуць МУС і КДБ${f.formations ? ` (${f.formationsStr} запісаў)` : ''}; у выніках пошуку такія запісы пазначаныя фіялетавай палоскай і плашкай «Фарміраванне». ${LEGAL_BE.crime} Пералік фізічных асоб, «датычных да экстрэмісцкай дзейнасці», вядзе МУС${f.persons ? ` (${f.personsStr} чалавек)` : ''}: гэта людзі з прысудам ці іншым рашэннем суда па «экстрэмісцкіх» артыкулах, пазначаныя бірузовай палоскай і плашкай «Асоба». Пералік асоб, «датычных да тэрарыстычнай дзейнасці», вядзе КДБ${f.terror ? ` (${f.terrorStr} чалавек па беларускіх справах)` : ''}: на сайце гэта не асобны спіс, а частка спісу асоб — такія людзі маюць малінавую плашку «тэрарыст · КДБ». База вышуку МУС РФ па беларусах${f.wanted ? ` (${f.wantedStr} чалавек, выбарка Медыязоны абнаўляецца штодня)` : ''} — не афіцыйны спіс Беларусі: у расійскі вышук трапляюць па запыце беларускіх ведамстваў; такія запісы пазначаныя бурштынавай палоскай і плашкай «Вышук РФ». Укладкі пад полем пошуку «Усе · Матэрыялы · Фарміраванні · Асобы · Вышук РФ» паказваюць, колькі знойдзена ў кожным спісе, і абмяжоўваюць вынікі адным спісам. Многія рэсурсы і людзі ёсць адразу ў некалькіх спісах.`,
    },
    {
      q: 'Ці бяспечна карыстацца гэтым сайтам?',
      a: () => 'Тэкст з поля пошуку апрацоўваецца ў браўзеры. Праграма не выкарыстоўвае аналітыку і не адпраўляе ўведзены тэкст на сервер. Хостынг бачыць IP-адрас і адрасы запытаных старонак і фрагментаў базы. У старых спасылках тэкст запыту мог трапляць на сервер разам з адрасам. Кнопка «Спасылка» змяшчае запыт пасля знака #. Гэтую частку бачыць атрымальнік спасылкі. Спіс назірання і налады захоўваюцца ў браўзеры. Кнопка «Ачысціць усё» выдаляе даныя праграмы. Гісторыю наведванняў і HTTP-кэш трэба чысціць асобна ў наладах браўзера. Знешнія сайты, у тым ліку афіцыйныя першакрыніцы, могуць збіраць звесткі пра наведнікаў.',
    },
    {
      q: 'Як даведацца, што ў спіс дадалі нешта новае?',
      a: () => 'Укладка «Новае» паказвае запісы, якія сайт выявіў у спісах за апошнія 30 дзён (з фільтрамі па спісах і кнопкай «Выдаленыя» для зніклых запісаў). Каб не сачыць уручную, ёсць тры спосабы. Назіранне: увядзіце свой нік ці канал і націсніце «Сачыць» — пры кожным адкрыцці сайт правярае ўсе такія запыты і паказвае зверху, ці з’явілася нешта новае (з неабавязковымі браўзернымі апавяшчэннямі). RSS-стужка feed.xml — для любога чытача стужак (адна агульная стужка новых запісаў; для сваіх слоў — спіс назірання). Telegram-канал @elist_by — дайджэст новых запісаў пасля кожнага абнаўлення.',
    },
    {
      q: 'Ці афіцыйны гэта сайт?',
      a: () => 'Гэта незалежны сайт з адкрытым кодам. Звесткі паходзяць з публікацый Мінінфарма, МУС і КДБ, а таксама з выбаркі Медыязоны-Беларусь. Публічныя пералікі могуць быць няпоўнымі. У выпадку затрымкі крыніцы вынікі адпавядаюць апошняй захаванай копіі. Афіцыйныя сайты могуць збіраць звесткі пра наведнікаў.',
    },
    {
      q: 'Што рабіць, калі я знайшоў сябе ці свой рэсурс у спісе?',
      a: () => 'Праверце тэкст запісу, дату і падставу — назву суда для матэрыялаў, рашэнне МУС/КДБ для фарміраванняў, прысуд і дату нараджэння для фізічнай асобы, год нараджэння і ведамства для запісу вышуку РФ (у пераліках шмат цёзак): менавіта яны вызначаюць, што і калі прызналі экстрэмісцкім. Для фарміравання адказнасць крымінальная, таму варта звярнуцца па кансультацыю адразу. Калі вы ў базе вышуку РФ, вас могуць затрымаць і выдаць не толькі ў Расіі, але і ў краінах, якія з ёй супрацоўнічаюць, — перад паездкамі пракансультуйцеся з праваабаронцамі. Дадайце запыт у спіс назірання, каб убачыць, калі з’явіцца новы звязаны запіс. Пра свае рызыкі і магчымасць абскарджання пракансультуйцеся з праваабаронцамі: Праваабарончы цэнтр «Вясна» і Human Constanta.',
    },
    {
      q: 'Ці працуе пошук без інтэрнэту?',
      a: () => 'Без сеткі пошук даступны пасля захавання сайта і індэксу ў браўзеры. Звычайна захоўваюцца толькі загружаныя фрагменты з карткамі. Каб усе карткі былі даступныя афлайн, загадзя пацвердзіце спампоўку поўнай базы ў панэлі «Назіранне». Браўзер можа выдаліць кэш, калі на прыладзе не хапае месца. Без сеткі праверыць абнаўленні немагчыма.',
    },
    {
      q: 'Ці можна разгарнуць уласнае люстэрка сайта?',
      a: () => 'Так. Сайт статычны: `npm run build` дае тэчку dist/, якую можна выкласці на любы хостынг — GitHub Pages, Netlify, Cloudflare Pages, свой сервер ці IPFS. Задайце зменныя BASE_PATH (шлях, з якога аддаецца сайт) і SITE_URL (поўны адрас), каб спасылкі былі правільныя. Код і інструкцыя — у рэпазіторыі на GitHub.',
    },
  ],
  en: [
    {
      q: 'What is the Republican list of extremist materials of Belarus?',
      a: (f) => `The Republican list of extremist materials is the official register of texts, videos, channels, websites, accounts, books and symbols that Belarusian courts have ruled extremist. The site holds ${f.totalStr} entries${statusLine(f.sources.materials, 'en')}. Each entry follows a decision by a specific court and carries the material type, its description, the court name and the decision date. ${LEGAL_EN.admin}${otherLists(f, 'en')}${freshnessNote(f, 'en')}`,
    },
    {
      q: 'How do I check whether my Telegram channel, handle, website or I myself am on the list?',
      a: () => 'Type the handle, channel name, link, title, or a first name and surname (Cyrillic or Latin, as in a passport) into the search box on the front page — results appear instantly, in milliseconds, across all lists at once (entries from the materials list carry a red left border and “Material” label, formations a purple left border and “Formation” label, persons a teal left border and “Person” label with the date of birth “b.” to tell namesakes apart, and the RF wanted database an amber left border and “RF wanted” label with the year of birth). Search ignores case, “ё/е”, Latin vs Cyrillic “i” and quote styles; a leading “https://”, “www.” or “@” and a trailing “/” are dropped from the query, and matching is by substring — a short query like “nick” also finds “@nick”, “t.me/nick” and “nick.by”. Cyrillic and Latin are matched both ways (transliteration). When there is no exact match, the site shows words with typos: one letter for 5–7-letter words, two from 8 letters (shorter words match exactly only).',
    },
    {
      q: 'How many entries are on the list and how often is it updated?',
      a: (f) => `The site holds ${f.totalStr} material entries${statusLine(f.sources.materials, 'en')}.${otherLists(f, 'en')} Source checks run automatically on a schedule. The site keeps the previous copy when the source is unavailable or the file fails validation.${freshnessNote(f, 'en')}`,
    },
    {
      q: 'What is the list of individuals involved in extremist activity?',
      a: (f) => `The list of citizens of Belarus, foreign nationals and stateless persons “involved in extremist activity” is kept by the Interior Ministry. The site uses the .doc files published by the Ministry${f.persons ? `. The site lists ${f.personsStr} people${statusLine(f.sources.persons, 'en')}` : ''}. ${LEGAL_EN.persons} The site shows the name, transliteration, citizenship, birth date, grounds and date of inclusion. Location is omitted. The site shows these entries with a teal left border and “Person” label, lets you search by name in Cyrillic or Latin, and the dates of birth (“b.”) help tell namesakes apart. The reference note from the list (“serving the sentence”, “conviction not expunged”) is not shown: the Interior Ministry does not update it in parts it has already published, so in older entries it is often out of date. Where available, the entry page links to the relevant source document.`,
    },
    {
      q: 'What is the RF wanted database of Belarusians and where does the data come from?',
      a: (f) => `It is not an official Belarusian list but an extract from the Russian Interior Ministry wanted database: citizens and natives of Belarus whom Russia has put on its wanted list. The Russian database itself offers only a captcha-protected search by name and does not respond from abroad, so the data comes from Mediazona Belarus’s daily extract, which it publishes openly${f.wanted ? `. The site lists ${f.wantedStr} people${statusLine(f.sources.wanted, 'en')}` : ''}. The header shows the file date. ${LEGAL_EN.wanted} Each entry carries the surname, first name and patronymic (as in the database, in Russian), the year of birth, nationality, the Belarusian agency that requested the search and its region, the date the search was announced (approximate, “before …”, for some entries), other spellings of the name and a mark when the person has been removed from the database. The site shows these entries with an amber left border and “RF wanted” label. Links between the wanted database and the Interior Ministry or KGB lists indicate possible matches. A name and year of birth alone cannot establish identity.`,
    },
    {
      q: 'What is the KGB list of individuals involved in terrorist activity, and how is it shown on the site?',
      a: (f) => `It is the official “List of organisations and individuals involved in terrorist activity” kept by the KGB: individuals and organisations with decisions of Belarusian courts and the KGB, alongside foreigners and organisations from UN sanctions lists (the site does not show those)${f.terror ? `. The site lists ${f.terrorStr} people in Belarusian cases${statusLine(f.sources.terror, 'en')}` : ''}. ${LEGAL_EN.terror} Most of these people are also on the Interior Ministry list of individuals, so on the site the KGB list is not a separate list: its people appear in the same “Persons” list. Entries with a unique match on name and full date of birth appear as a single Interior Ministry card with a crimson “terrorist · KGB” label and the KGB list fields on the entry page; other KGB entries appear on separate cards with a crimson left border and “Terrorist · KGB” label. The word “terrorist” in the search finds them all. The site shows the name, transliteration, citizenship, date of birth, grounds (a verdict or charges with Criminal Code articles) and the number in the list; the list publishes no inclusion dates, so the site shows the version of the list in which the entry appeared. The KGB announces updates on its Telegram channel. They appear on this site once the file has been received and verified.`,
    },
    {
      q: 'What are the penalties for reposting or storing a listed material?',
      a: () => `${LEGAL_EN.admin} In practice an old repost, a saved file, a sticker or a link in a chat has been enough for a charge. This is not legal advice: for a real problem, contact human rights defenders.`,
    },
    {
      q: 'Is merely subscribing to a listed channel an offence?',
      a: () => 'Merely subscribing to a listed channel is not named as an offence in the law, but during phone checks subscriptions and saved materials are treated as “storage” and grounds for questioning. Before travelling to Belarus, rights defenders advise unsubscribing, deleting chats, files and caches — ideally not carrying a device with such history at all.',
    },
    {
      q: 'How does the list of extremist materials differ from the list of extremist formations, the list of individuals and the RF wanted database?',
      a: (f) => `They are four different lists, and the site searches all of them at once. The list of “extremist materials” is formed by courts (red left border and “Material” label) and carries administrative liability. The list of “extremist formations” is maintained by the Interior Ministry and the KGB${f.formations ? ` (${f.formationsStr} entries)` : ''}; such results carry a purple left border and “Formation” label. ${LEGAL_EN.crime} The list of individuals “involved in extremist activity” is kept by the Interior Ministry${f.persons ? ` (${f.personsStr} people)` : ''}: people with a conviction or another court decision under “extremism” articles, marked with a teal left border and “Person” label. The list of individuals “involved in terrorist activity” is kept by the KGB${f.terror ? ` (${f.terrorStr} people in Belarusian cases)` : ''}: on the site it is not a separate list but part of the persons list — such people carry a crimson “terrorist · KGB” label. The Russian Interior Ministry wanted database of Belarusians${f.wanted ? ` (${f.wantedStr} people, Mediazona’s extract is updated daily)` : ''} is not an official Belarusian list: people get there at the request of Belarusian agencies; such entries carry an amber left border and “RF wanted” label. The tabs under the search box — “All · Materials · Formations · Persons · RF wanted” — show how many matches each list has and limit the results to one list. Many resources and people appear on several lists at once.`,
    },
    {
      q: 'Is this site safe to use?',
      a: () => 'The browser processes text typed into the search box. The app uses no analytics and does not send the typed query to a server. The host sees your IP address and the requested page and data file paths. Older links can send a query as part of the address. The “Link” button puts the query after the # sign. Anyone with the link can read it. The watchlist and settings are stored in this browser. “Clear everything” removes app data. Clear browser history and the HTTP cache separately in your browser settings. External sites, including official sources, may collect visitor data.',
    },
    {
      q: 'How do I find out when something new is added to the list?',
      a: () => 'The “What’s new” tab shows entries the site found across the lists in the last 30 days (with list filters and a toggle for removed entries). To avoid checking by hand there are three ways. Watchlist: type your handle or channel and press “Watch” — every time you open the site it re-checks all such queries and shows at the top whether anything new appeared, with optional browser notifications. The RSS feed feed.xml works in any feed reader (one shared feed of new entries; for your own keywords use the watchlist). The Telegram channel @elist_by posts a digest after every update.',
    },
    {
      q: 'Is this an official site?',
      a: () => 'This is an independent, open source site. Its data comes from publications by the Ministry of Information, the Interior Ministry, the KGB and Mediazona Belarus. Public lists may be incomplete. If a source is delayed, results reflect the last saved copy. Official sites may collect visitor information.',
    },
    {
      q: 'What should I do if I find myself or my resource on the list?',
      a: () => 'Check the entry text, the date and the grounds — the court name for materials, the Interior Ministry / KGB decision for formations, the verdict and the date of birth for a person, the year of birth and the requesting agency for an RF wanted entry (the lists have many namesakes): they define what was ruled extremist and when. For a formation the liability is criminal, so seek advice right away. If you are in the RF wanted database, you can be detained and extradited not only in Russia but also in countries that cooperate with it — consult rights defenders before travelling. Add the query to your watchlist to see when a related entry appears. Consult human rights defenders about your risks and possible appeal: Viasna Human Rights Centre and Human Constanta.',
    },
    {
      q: 'Does the search work offline?',
      a: () => 'Offline search becomes available once the browser has saved the app and index. By default, only previously loaded entry files are cached. For access to all entries offline, confirm the full download in the “Watchlist” panel while online. The browser may evict cached data if storage runs low. Checking for updates requires a connection.',
    },
    {
      q: 'Can I run my own mirror of the site?',
      a: () => 'Yes. The site is static: `npm run build` produces a dist/ folder you can host anywhere — GitHub Pages, Netlify, Cloudflare Pages, your own server or IPFS. Set BASE_PATH (the path the site is served from) and SITE_URL (the full address) so links resolve correctly. Code and instructions are in the GitHub repository.',
    },
  ],
};

/** Кароткае апісанне сайта з лічбамі — для meta description, llms.txt і JSON-LD. */
export const SUMMARY = {
  be: (f) => `Пошук па экстрэмісцкіх спісах Беларусі: ${f.totalStr} запісаў Рэспубліканскага спісу экстрэмісцкіх матэрыялаў${f.formations ? `, ${f.formationsStr} запісаў пераліку экстрэмісцкіх фарміраванняў МУС/КДБ` : ''}${f.persons ? `, ${f.personsStr} чалавек з пераліку фізічных асоб МУС` : ''}${f.terror ? `, ${f.terrorStr} чалавек з пераліку КДБ` : ''}${f.wanted ? ` і ${f.wantedStr} беларусаў у базе вышуку РФ (паводле Медыязоны)` : ''}. Дата кожнага спіса пазначана асобна.${freshnessNote(f, 'be')}`,
  en: (f) => `Search the extremist lists of Belarus: ${f.totalStr} entries of the Republican list of extremist materials${f.formations ? `, ${f.formationsStr} entries of the Interior Ministry / KGB list of extremist formations` : ''}${f.persons ? `, ${f.personsStr} people from the Interior Ministry list of individuals` : ''}${f.terror ? `, ${f.terrorStr} people on the KGB list` : ''}${f.wanted ? ` and ${f.wantedStr} Belarusians in the RF wanted database (per Mediazona)` : ''}. Each list has a separate date.${freshnessNote(f, 'en')}`,
};

/** У кожнай крыніцы свая версія, дата праверкі і стан імпарту. */
function listFacts(f, lang) {
  const labels = lang === 'en'
    ? ['Material entries', 'Extremist formations (Interior Ministry / KGB)', 'Individuals on the Interior Ministry list', 'Individuals on the KGB list in Belarusian cases', 'Belarusians in the Russian Interior Ministry wanted database (per Mediazona)']
    : ['Запісаў спісу матэрыялаў', 'Экстрэмісцкіх фарміраванняў (МУС/КДБ)', 'Фізічных асоб у пераліку МУС', 'Асоб у пераліку КДБ па беларускіх справах', 'Беларусаў у базе вышуку МУС РФ (паводле Медыязоны)'];
  return ['materials', 'formations', 'persons', 'terror', 'wanted'].flatMap((key, i) => {
    if (i && !f[key]) return [];
    const count = i ? f[key + 'Str'] : f.totalStr;
    return [[labels[i], count + statusLine(f.sources[key], lang)]];
  });
}

export const KEY_FACTS = {
  be: (f) => [
    ...listFacts(f, 'be'),
    ['Абнаўленне', 'аўтаматычныя праверкі паводле раскладу. Крыніцы могуць адставаць'],
    ['Крыніцы', 'афіцыйныя публікацыі Мінінфарма, МУС, КДБ і выбарка Медыязоны-Беларусь'],
    ['Пошук', 'у браўзеры, кірыліца і лацінка, памылкі ў 1–2 літары ў словах ад 5 літар'],
    ['Прыватнасць', 'уведзены тэкст апрацоўваецца лакальна, спіс назірання застаецца на прыладзе'],
    ['Афлайн', 'пасля кэшавання індэксу. Усе карткі можна спампаваць асобна'],
    ['Кошт', 'бясплатна, без рэгістрацыі'],
    ['Код', 'адкрыты, GitHub'],
  ],
  en: (f) => [
    ...listFacts(f, 'en'),
    ['Updates', 'scheduled automatic checks. Sources can be delayed'],
    ['Sources', 'official publications from the Ministry of Information, the Interior Ministry and the KGB, plus Mediazona Belarus’s extract'],
    ['Search', 'in the browser, Cyrillic and Latin, 1–2 letter typos in words of 5+ letters'],
    ['Privacy', 'typed queries run locally, your watchlist stays on this device'],
    ['Offline', 'once the index is cached. All entries can be downloaded separately'],
    ['Price', 'free, no sign-up'],
    ['Code', 'open source, GitHub'],
  ],
};
