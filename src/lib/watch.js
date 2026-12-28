import { parseQuery } from './normalize.js';
import { variants } from './translit.js';
import { search } from './search.js';

/** Токены запыту са спісу назірання — дакладныя + транслітарацыя (без прыблізнага пошуку, каб не трывожыць дарма). */
export const watchTokens = (q) => parseQuery(q).map(variants);

/** І пры даданні, і пры наступных праверках лічым усе запісы, у тым ліку ўлітыя з КДБ. */
export function watchMatches(items, q) {
  const tokens = watchTokens(q);
  return tokens.length ? search(items, tokens, { sort: 'newest', merged: true }) : [];
}

/**
 * Правярае кожны запыт са спісу назірання па індэксе.
 * entry: { q, seen: [id…], at }. Вяртае { entry, matches, fresh } — fresh = супадзенні, якіх карыстальнік яшчэ не бачыў.
 * Выпраўлены ў крыніцы запіс (editOf) лічыцца бачаным, калі бачылі якую-небудзь з яго папярэдніх версій. Запісы
 * пераліку КДБ, улінутыя ў запіс МУС (у выдачы схаваныя), тут улічваюцца: з’яўленне чалавека ў пераліку КДБ — новае.
 */
export function checkWatchlist(items, entries) {
  if (!entries.length) return [];
  const editOf = new Map();
  for (const it of items) if (it.editOf) editOf.set(it.id, it.editOf);
  const seenVia = (seen, id) => {
    for (let cur = id, i = 0; cur && i < 8; cur = editOf.get(cur), i++) if (seen.has(cur)) return true;
    return false;
  };
  return entries.map((entry) => {
    const matches = watchMatches(items, entry.q);
    const seen = new Set(entry.seen || []);
    const fresh = matches.filter((m) => !seenVia(seen, m.id));
    return { entry, matches, fresh };
  });
}
