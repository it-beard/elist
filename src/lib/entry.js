/** Уваходныя спасылкі могуць мець #q= або стары ?q=. Апошні бачны серверу да запуску JS. */
const HASH_Q = /^#q=(.*)$/;

const decode = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };

/** Чыстая функцыя: { q, url } — запыт і адрас без яго; q === null, калі запыту ў адрасе няма. */
export function parseEntryUrl(href) {
  const u = new URL(href);
  const m = u.hash.match(HASH_Q);
  const q = m ? decode(m[1]) : u.searchParams.get('q');
  if (q === null) return { q: null, url: u.href };
  u.searchParams.delete('q');
  if (m) u.hash = '';
  return { q, url: u.href };
}

/** Спасылка на запыт для «падзяліцца»: хэш не адпраўляецца на сервер. */
export const queryLink = (q, base = '/') => `${location.origin}${base}#q=${encodeURIComponent(q)}`;

/** Запыт застаецца ў памяці старонкі. Прыбіраем таксама q са старых history.state. */
export function takeEntryQuery() {
  const { q, url } = parseEntryUrl(location.href);
  if (q !== null || history.state?.q !== undefined) {
    const { q: old, ...rest } = history.state || {};
    try { history.replaceState(rest, '', url); } catch { /* браўзер забараніў змену гісторыі */ }
  }
  return q;
}
