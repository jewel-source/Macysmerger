const SHORT = { STREET:'ST', AVENUE:'AVE', ROAD:'RD', DRIVE:'DR', LANE:'LN', PLACE:'PL', CIRCLE:'CIR',
  COURT:'CT', BOULEVARD:'BLVD', PARKWAY:'PKWY', HIGHWAY:'HWY', TERRACE:'TER', APARTMENT:'APT', WAY:'WY',
  NORTH:'N', SOUTH:'S', EAST:'E', WEST:'W' };

export const words = s => (s || '').toUpperCase().replace(/[.'’]/g, '').split(/[^A-Z0-9]+/)
  .filter(Boolean).map(w => SHORT[w] || w);

// Fewest edits needed to find `needle` anywhere inside `hay` (tolerates OCR slips).
function distance(needle, hay) {
  let prev = new Array(hay.length + 1).fill(0);
  for (let i = 1; i <= needle.length; i++) {
    const cur = [i];
    for (let j = 1; j <= hay.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j-1] + 1, prev[j-1] + (needle[i-1] === hay[j-1] ? 0 : 1));
    prev = cur;
  }
  return Math.min(...prev);
}

// Returns null (no match) or the number of character errors (0 = exact).
export function score(slip, labelText, fuzzy) {
  const hayWords = words(labelText), hay = hayWords.join('');
  const name = words(slip.name), street = words(slip.street);
  if (!name.length || !street.length) return null;
  // House and apartment numbers must be exact, or 12 Main St could take the label for 112 Main St.
  const nums = street.filter(w => /^\d+$/.test(w));
  if (!nums.every(n => hayWords.includes(n))) return null;
  let total = 0;
  for (const part of [name[0], name.at(-1), street.join('')]) {
    const d = hay.includes(part) ? 0 : fuzzy ? distance(part, hay) : Infinity;
    if (d > Math.max(part.length >= 4 ? 1 : 0, Math.floor(part.length * 0.15))) return null;
    total += d;
  }
  return total;
}

// slips: [{name, street}], labels: [{text, ocr}]. Each label is used once.
export function match(slips, labels) {
  const pairs = [];
  slips.forEach((s, i) => labels.forEach((l, j) => {
    const d = score(s, l.text, l.ocr);
    if (d !== null) pairs.push({ i, j, d });
  }));
  pairs.sort((a, b) => a.d - b.d || a.i - b.i || a.j - b.j);
  const result = slips.map(() => ({ label: null, note: '' }));
  const used = new Set();
  const key = s => words(s.name).join('') + '|' + words(s.street).join('');
  for (const { i, j, d } of pairs) {
    if (result[i].label !== null || used.has(j)) continue;
    used.add(j);
    const same = slips.filter(s => key(s) === key(slips[i])).length;
    result[i] = { label: j, note: same > 1 ? 'Same name and address on several slips. Check this one.'
      : d > 0 ? 'Read by OCR with small differences. Check this one.' : '' };
  }
  return result;
}
