/**
 * Vite-плагін: дадае ў index.html тое, чаго не хапае SPA для GEO/SEO і бяспекі —
 *  · meta description і og/twitter з рэальнымі лічбамі (яны мяняюцца штодня);
 *  · canonical і hreflang;
 *  · Schema.org (WebSite + SearchAction, Dataset, WebApplication);
 *  · кантэнт для тых, хто не выконвае JS: краўлеры ChatGPT, Claude і Perplexity
 *    інакш бачаць пусты <div id="root">;
 *  · Content Security Policy праз <meta http-equiv> (GitHub Pages не аддае загалоўкаў):
 *    толькі свае скрыпты і стылі, інлайн-скрыпт тэмы — па sha256-хэшу, які лічыцца з гатовага
 *    HTML, таму змена інлайн-кода не ламае палітыку моўчкі. Толькі ў зборцы: dev-сервер Vite
 *    дадае ўласныя інлайн-скрыпты і websocket HMR.
 *
 * Змрочны бок SPA: React ачышчае #root пры мантаванні, таму фолбэк унутры
 * яго — карэктны прагрэсіўны прыём, а не клоўкінг: тэкст той самы, што
 * паказвае сам дадатак.
 */
import fs from 'node:fs';
import path from 'node:path';
import { SUMMARY, siteFacts } from '../src/lib/faq.js';
import { inlineJson, siteJsonLd } from './geo.mjs';
import { writeShell } from './snapshot.mjs';
import { csp, inlineScripts, inlineStyles } from './csp.mjs';

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

function readMeta(root) {
  for (const p of ['public/data/meta.json', 'data/meta.json']) {
    try { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  return {};
}

/** Тое, што бачаць краўлер і карыстальнік без JS: загаловак, факты, спасылкі. */
function fallback(base, f) {
  const counts = [
    f.total && `${esc(f.totalStr)} матэрыялаў`,
    f.formations && `${esc(f.formationsStr)} фарміраванняў`,
    f.persons && `${esc(f.personsStr)} асоб МУС`,
    f.terror && `${esc(f.terrorStr)} асоб КДБ`,
    f.wanted && `${esc(f.wantedStr)} у вышуку РФ`,
  ].filter(Boolean).join(' · ');
  return `
      <header class="top wrap">
        <div class="top-row"><h1>Пошук па экстрэмісцкіх спісах Беларусі</h1></div>
        <p class="sub">${counts || 'Пошук па афіцыйных спісах'}</p>
        ${f.delayed ? '<p class="notice warn">Частка крыніц адстае. Даты асобных спісаў глядзіце ў <a href="' + base + 'faq.html">даведцы</a>.</p>' : ''}
      </header>
      <main class="wrap">
        <p class="summary">Загрузка індэкса…</p>
        <noscript>
          <h2>Пошук па Рэспубліканскім спісе экстрэмісцкіх матэрыялаў, пераліку экстрэмісцкіх фарміраванняў, пераліках фізічных асоб МУС і КДБ ды базе вышуку РФ па беларусах</h2>
          <p>${esc(SUMMARY.be(f))}</p>
          <p>Пошук працуе ў браўзеры і патрабуе JavaScript. Без яго даступныя тэкставыя старонкі.</p>
          <ul>
            <li><a href="${base}faq.html">Пытанні і адказы: што такое спіс, што пагражае за рэпост, як праверыць канал</a></li>
            <li><a href="${base}faq-en.html">FAQ in English</a></li>
            <li><a href="${base}feed.xml">RSS-стужка новых запісаў</a></li>
            <li><a href="https://t.me/elist_by">Telegram-канал @elist_by</a></li>
            <li><a href="https://github.com/it-beard/elist">Адкрыты код на GitHub</a></li>
          </ul>
        </noscript>
      </main>`;
}

export function geo({ site = process.env.SITE_URL || 'https://elist.itbeard.com/', base = process.env.BASE_PATH || '/' } = {}) {
  const siteUrl = site.replace(/\/?$/, '/');
  return {
    name: 'geo',
    writeBundle({ dir }) { if (dir) return writeShell(dir); },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const root = ctx?.server?.config?.root || process.cwd();
        const f = siteFacts(readMeta(root));
        const desc = SUMMARY.be(f);
        const jsonLd = inlineJson(siteJsonLd({ site: siteUrl, facts: f, lang: 'be' }));
        const head = `<link rel="canonical" href="${esc(siteUrl)}">
<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large">
<link rel="search" type="application/opensearchdescription+xml" title="Экстр. спісы" href="${base}opensearch.xml">
<meta property="og:url" content="${esc(siteUrl)}">
<meta property="og:site_name" content="Пошук па экстрэмісцкіх спісах Беларусі">
<meta property="og:locale" content="be_BY">
<meta name="twitter:title" content="Пошук па экстрэмісцкіх спісах Беларусі">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(new URL('icon-512.png', siteUrl).href)}">
<script type="application/ld+json">${jsonLd}</script>
</head>`;
        let out = html
          // апісанне з жывымі лічбамі — самы моцны GEO-сігнал паводле даследавання
          .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*(">)/g, (_, start, end) => start + esc(desc) + end)
          .replace('</head>', () => head)
          .replace('<div id="root"></div>', () => `<div id="root">${fallback(base, f)}\n    </div>`);
        if (!ctx?.server) {
          const policy = csp({ scripts: inlineScripts(out), styles: inlineStyles(out) });
          out = out.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${esc(policy)}">`);
        }
        return out;
      },
    },
  };
}

export default geo;
