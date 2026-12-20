/**
 * Bank texts → a short, stable merchant key.
 *
 *   "CRV*MIGROS ZUERICH HB 12.03.2026 Kartennr. XXXX1234" → "migros hb"
 *   "LIDL Fil. 211"                                         → "lidl"
 *   "Coop-1905 ZH Bahnhofbruc"                              → "coop"
 *
 * The rule: drop payment-service prefixes, then keep words until the first
 * one with a digit in it (branch numbers, dates, card numbers come after the
 * name), skipping filler and place names, and keep at most two words.
 *
 * merchantKey(titleCase(key)) === key, so a Description the import writes
 * keys back to the same merchant next time.
 */

const PREFIXES = new Set(['crv', 'twint', 'sumup', 'sq', 'paypal', 'zettle', 'izettle', 'pos', 'ecom', 'www']);

const FILLER = new Set([
  'the', 'fil', 'filiale', 'ag', 'gmbh', 'sa', 'sarl', 'ltd', 'limited', 'aps', 'as', 'bv', 'nv', 'inc',
  'co', 'kg', 'oy', 'ab', 'spzoo', 'sp', 'zoo', 'payment', 'card', 'kartennr', 'zahlung', 'platnosc',
  'karta', 'from', 'to', 'for', 'of', 'and', 'und', 'de', 'la', 'le', 'der', 'die', 'das', 'com',
]);

const PLACES = new Set([
  'zurich', 'zuerich', 'zh', 'zu', 'ch', 'bern', 'basel', 'geneve', 'geneva', 'lausanne', 'luzern',
  'winterthur', 'glattbrugg', 'opfikon', 'oerlikon', 'wien', 'vienna', 'graz', 'salzburg', 'innsbruck',
  'linz', 'at', 'london', 'uk', 'gb', 'amsterdam', 'nl', 'warszawa', 'warsaw', 'krakow', 'pl',
  'kobenhavn', 'copenhagen', 'dk',
]);

/** Lower-case, accents and Polish/Nordic letters folded to plain ASCII. */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ł/g, 'l')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

function tokens(text: string): string[] {
  return fold(text).split(/[^a-z0-9]+/).filter(Boolean);
}

export function merchantKey(text: string): string {
  const all = tokens(text);
  let start = 0;
  while (start < all.length && PREFIXES.has(all[start])) start++;
  const rest = all.slice(start);

  const kept: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (/\d/.test(t)) {
      if (kept.length > 0) break;
      // "Filiale 5921 …": a branch number before any name. What follows is
      // the street, so the branch itself is the best key there is.
      if (i > 0) return rest.slice(Math.max(0, i - 1), i + 1).join(' ');
      continue;
    }
    if (t.length < 2 || FILLER.has(t) || PLACES.has(t)) continue;
    kept.push(t);
    if (kept.length === 2) break;
  }
  if (kept.length > 0) return kept.join(' ');
  // Nothing but filler and numbers ("Filiale 5921"): keep them, so different
  // branches at least stay apart instead of all becoming "".
  return rest.slice(0, 2).join(' ');
}

/** The first word of the key, when it's distinctive enough to stand alone. */
export function brandOf(key: string): string | null {
  const first = key.split(' ')[0];
  return first && first.length >= 4 && !/\d/.test(first) ? first : null;
}

export function titleCase(key: string): string {
  return key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
