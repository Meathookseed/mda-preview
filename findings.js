'use strict';
// The rules behind the summary of a report (RPT-07): which numbers are its
// headline, which cells are findings, how loud a difference is shown, and which
// table is open in the address. All of it is pure and tested with node.
const Findings = (() => {
  // From this many percentage points a certain difference is filled with colour.
  const STRONG_DELTA_PP = 5.0;
  const MIN_FINDING_PP = 3.0; // a smaller difference is no finding, however certain
  const MIN_REST = 100; // spots that the rows a row is tested against need together (BR-22)
  const SHOWN = 3; // findings at most
  const REPEAT = 2; // findings about the same action or bet size at most

  // chance is the standard error of the difference of two rates. Spots of one
  // player are alike, so deff says how many times fewer spots they are worth
  // (BR-22). Without it every spot counts.
  function chance(a, b) {
    const p = (a.hits + b.hits) / (a.total + b.total);
    return Math.sqrt(p * (1 - p) * ((a.deff || 1) / a.total + (b.deff || 1) / b.total));
  }
  // differ is a two-proportion z-test at 95% (ADR-28).
  const differ = (a, b, z = 1.96) => Math.abs(b.hits / b.total - a.hits / a.total) > z * chance(a, b);
  // apart tests the difference of two numbers that have a 95% margin each. fold
  // minus break-even needs it: it changes with the sizes faced too, so a test of
  // the fold rates alone answers another question (BR-14).
  const apart = (x, y, m1, m2) => Math.abs(y - x) > Math.hypot(m1, m2);
  // beyond tests one such number against zero: 1 above, -1 below, 0 not certain.
  const beyond = (x, margin) => (margin && Math.abs(x) > margin ? Math.sign(x) : 0);
  // limit is the z that n comparisons together pass by chance in 5% of all cases
  // (Bonferroni; the inverse normal is formula 26.2.23 of Abramowitz and Stegun).
  // Whoever picks the largest of many differences needs it (ADR-36).
  function limit(n) {
    const u = Math.sqrt(-2 * Math.log(0.05 / 2 / Math.max(n, 1)));
    return u - (2.515517 + 0.802853 * u + 0.010328 * u * u) / (1 + 1.432788 * u + 0.189269 * u * u + 0.001308 * u ** 3);
  }
  // rare: too few cases, or too few exceptions, for the test to hold.
  function rare(a, b) {
    const p = (a.hits + b.hits) / (a.total + b.total);
    return Math.min(a.total, b.total) * Math.min(p, 1 - p) < 5;
  }
  // certain is the test of a single difference, wherever one is marked.
  const certain = (a, b, z) => !rare(a, b) && differ(a, b, z);
  // gap is the difference of the numbers on screen, so it can be checked by eye.
  const gap = (x, y) => Math.round((+y.toFixed(1) - +x.toFixed(1)) * 10) / 10;
  // tier says how loud a difference is shown.
  const tier = (x, sure, weak) => (weak ? 'weak' : !sure || !x ? 'none' : Math.round(Math.abs(x) * 10) >= STRONG_DELTA_PP * 10 ? 'strong' : 'mild');

  /* ---------- the headline ---------- */
  // Tables without a total row. Where the rows are the same situation at different
  // positions, their sum is one. Where they are different situations, a sum would
  // mix them (DIV-03, DIV-04), so the rows named here stand side by side.
  const sideBySide = { spots: ['vs_open', 'opener_vs_3bet'], follow: ['xr', 'ip'] };

  // heads are the headline rows of a table. "of" lists the rows a head is the
  // total of. The report itself adds up the sums.
  function heads(tb) {
    const all = tb.data.find((r) => r.key === 'all');
    if (all) return [{ ...all, of: tb.data.map((r) => r.key).filter((k) => k !== 'all') }];
    if (tb.sums) return tb.sums.map((r) => ({ ...r, of: r.adds, sum: true }));
    const keys = sideBySide[tb.id] || [tb.data[0].key];
    return tb.data.filter((r) => keys.includes(r.key)).map((r) => ({ ...r, of: [] }));
  }

  /* ---------- the findings ---------- */
  // gaps lists the cells that differ for certain within pairs of rows, the largest
  // first: [place of the pair, row, row]. The more cells are looked at, the more
  // certain each one has to be. part: the second row is a part of the first and is
  // tested against the rest of it, which needs enough spots too. The same people
  // play both, which rest_deff allows for. A column that repeats others, like the sum of all bluffs, counts
  // only for the headline.
  function gaps(cols, pairs, part, repeats, min = MIN_REST) {
    const seen = [];
    for (const [row, x, y] of pairs) cols.forEach((c, col) => {
      const a = x.cells[col], b = y.cells[col];
      if (c.derived && !repeats || !a.total || !b.total || a.low || b.low) return;
      const rest = part ? { hits: a.hits - b.hits, total: a.total - b.total, deff: b.rest_deff } : a;
      if (!part || rest.total >= min) seen.push({ row, col, d: gap(a.pct, b.pct), rest, b: part ? { ...b, deff: b.rest_deff } : b });
    });
    const z = limit(seen.length);
    return seen.filter((g) => g.d && certain(g.rest, g.b, z)).map(({ row, col, d }) => ({ row, col, d })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d) || x.row - y.row || x.col - y.col);
  }
  // headline is the largest certain difference between two groups in the headline
  // rows, or null. Its row counts those.
  const headline = (left, right) => { const r = heads(right); return gaps(left.cols, heads(left).map((h, i) => [i, h, r[i]]), false, true)[0] || null; };
  // outside lists the differences outside the headline. With two groups that is
  // a certain difference between them. With one it is a row that differs for
  // certain from the other rows of its total.
  function outside(left, right, min) {
    const top = heads(left), at = left.data.map((r, i) => [i, r]);
    if (!right) return gaps(left.cols, at.map(([i, r]) => [i, top.find((h) => h.of.includes(r.key)), r]).filter(([, h]) => h), true, false, min);
    const rest = at.filter(([, r]) => !top.some((h) => h.key === r.key));
    return gaps(left.cols, (rest.length ? rest : at).map(([i, r]) => [i, r, right.data[i]]), false);
  }
  // findings picks up to three of them, none of them small: two that matter are
  // better than a third for the sake of it. A row gives one finding, because less
  // checking and more betting on one card is one finding. Another action or bet
  // size comes first; the same one may come once more, on another row.
  function findings(left, right, min) {
    const list = outside(left, right, min).filter((g) => Math.abs(g.d) >= MIN_FINDING_PP), out = [];
    for (const most of [1, REPEAT]) {
      for (const g of list) if (out.length < SHOWN && out.every((o) => o.row !== g.row) && out.filter((o) => o.col === g.col).length < most) out.push(g);
    }
    return out.sort((x, y) => list.indexOf(x) - list.indexOf(y));
  }

  /* ---------- one player on Start ---------- */
  // The same decisions counted in two reports: all answers to a c-bet, and their
  // two parts, out of position and in position. Folding more is calling less, so
  // these two are one choice and a raise is another.
  const WHOLE = 'vs_cbet', PARTS = ['xr', 'ip_raise'];
  const facesCbet = (g) => g.table.id === WHOLE || PARTS.includes(g.table.id);
  const sameChoice = (a, b) => facesCbet(a) && facesCbet(b) && (a.col.key === 'raise') === (b.col.key === 'raise');
  // positional: the part differs from the field in another way than the rest of the
  // whole does, so both say something. z is the limit of the list.
  function positional(a, b, z) {
    const [whole, part] = a.table.id === WHOLE ? [a, b] : [b, a];
    if (whole.table.id !== WHOLE || !PARTS.includes(part.table.id) || whole.row.key !== 'all' || part.row.key !== 'all' || whole.col.key !== part.col.key) return false;
    const less = (x, y) => ({ hits: x.hits - y.hits, total: x.total - y.total, deff: Math.max(x.deff || 1, y.deff || 1) });
    const own = less(whole.own, part.own), field = less(whole.field, part.field), rate = (x) => x.hits / x.total;
    if (own.total < MIN_REST || field.total < MIN_REST) return false;
    return Math.abs(rate(part.own) - rate(part.field) - rate(own) + rate(field)) > z * Math.hypot(chance(part.own, part.field), chance(own, field));
  }
  // distinct takes the first n of a ranked list of {tab, table, row, col, own, field}:
  // one per report, and no choice twice.
  function distinct(list, n, z) {
    const out = [];
    for (const g of list) if (out.length < n && out.every((o) => o.tab !== g.tab && (!sameChoice(o, g) || positional(o, g, z)))) out.push(g);
    return out;
  }

  /* ---------- the address ---------- */
  // Which table is open is no filter, so filter.js and the app do not know it. It
  // stands behind the filters: #reports/turn?compare=types&sub=vs-barrel. Without
  // it the first table is open.
  const slug = (id) => id.replaceAll('_', '-');
  const withSub = (hash, ids, id) => (ids.indexOf(id) > 0 ? hash + (hash.includes('?') ? '&' : '?') + 'sub=' + slug(id) : hash);
  // takeSub returns [link without sub, table or null]. An unknown one stays in the
  // link and is named there as a part that does not apply.
  function takeSub(reports, link) {
    const at = (link + '?').indexOf('?'), path = link.slice(0, at), parts = link.slice(at + 1).split('&').filter(Boolean);
    const sub = parts.find((p) => p.startsWith('sub=')), r = reports.find((x) => slug(x.id) === path);
    const tb = sub && r && r.tables.find((x) => slug(x.id) === sub.slice(4));
    if (!tb) return [link, null];
    const rest = parts.filter((p) => !p.startsWith('sub=')).join('&');
    return [path + (rest && '?' + rest), tb.id];
  }
  return { STRONG_DELTA_PP, MIN_FINDING_PP, sideBySide, chance, differ, certain, apart, beyond, limit, gap, tier, heads, headline, outside, findings, distinct, withSub, takeSub };
})();
if (typeof module !== 'undefined') module.exports = Findings;
