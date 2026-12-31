'use strict';
// What a report shows, as one object, and its form in the page's address:
//   #reports/flop-cbet?compare=types&matchup=btn_bb&opp=reg
// This mirrors internal/reports/selection.go; both are tested against
// testdata/filters.json (ADR-33). A selection is
//   { report, stake, speed, dealt, compare, left, right, player, period, period2,
//     opp, matchup, pot, specific: { filters that only this report has } }
const Filters = (() => {
  const shared = ['opp', 'matchup', 'pot']; // filters that several reports have
  const sided = { '': ['all', '', 'all', ''], types: ['reg', 'fish', 'all', ''], field: ['field', 'player', 'all', ''], time: ['all', '', 'quarter', 'month'], own: ['all', 'all', 'all', 'all'] };
  const periodForm = /^(all|month|quarter|(\d{4}-\d\d-\d\d)?\.\.(\d{4}-\d\d-\d\d)?)$/;
  const standard = { stake: 'all', speed: 'all', dealt: '3-6' };
  const slug = (id) => id.replaceAll('_', '-');
  const valueOf = (s, key) => (shared.includes(key) ? s[key] : s.specific[key]) || '';
  const setValue = (s, key, v) => { (shared.includes(key) ? s : s.specific)[key] = v; };
  const named = (s) => [s.left, s.right].some((l) => l === 'player' || l === 'field');
  const escape = (v) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replaceAll('%3A', ':');
  // choice finds a value among the options of a filter, in any case.
  const choice = (filters, key, v) => filters.find((f) => f.key === key)?.options.find((o) => o.value.toLowerCase() === v.toLowerCase())?.value;

  // possible: the option's needs are met by the values of the other filters.
  const possible = (option, value) => Object.entries(option.needs || {}).every(([key, allowed]) => allowed.includes(value(key)));
  // unmet is the first filter whose value needs another one that is not set.
  const unmet = (report, value) => report.filters.find((f) => f.options.some((o) => o.value === value(f.key) && !possible(o, value)))?.key;

  // blank is a selection with nothing chosen. home are the defaults of the shared
  // axes, if they are not the standard ones: the preview has only regular tables.
  function blank(report, compare = '', home = standard) {
    const [left, right, period, period2] = sided[compare];
    const s = { report: report.id, ...home, compare, left, right, player: '', period, period2, opp: '', matchup: '', pot: '', specific: {} };
    for (const f of report.filters) setValue(s, f.key, f.default);
    return s;
  }
  // hash names what differs from the defaults, always in the same order.
  function hash(reports, s, home = standard) {
    const r = reports.find((x) => x.id === s.report), [left, right, period, period2] = sided[s.compare], parts = [];
    const add = (key, value, usual) => { if (value && value !== usual) parts.push(key + '=' + escape(value)); };
    add('stake', s.stake.toLowerCase(), home.stake);
    add('speed', s.speed, home.speed);
    add('dealt', s.dealt, home.dealt);
    add('compare', s.compare, '');
    if (s.compare !== 'types' && s.compare !== 'field') add('left', s.left, left);
    if (s.compare === 'own') add('right', s.right, right);
    if (named(s)) add('player', s.player, '');
    add('period', s.period, period);
    if (period2) add('period2', s.period2, period2);
    for (const f of r.filters) add(f.key, valueOf(s, f.key).toLowerCase(), f.default.toLowerCase());
    return slug(r.id) + (parts.length ? '?' + parts.join('&') : '');
  }
  // parse returns [selection, names of the parts that do not apply]. The page
  // names those instead of showing numbers for something else.
  function parse(reports, base, text, home = standard) {
    const at = (text + '?').indexOf('?'), id = text.slice(0, at).replaceAll('-', '_');
    const r = reports.find((x) => x.id === id), values = new URLSearchParams(text.slice(at + 1)), ignored = [];
    if (!r) throw new Error('This link names no report');
    const asked = values.get('compare') || '', compare = Object.hasOwn(sided, asked) ? asked : '';
    const s = blank(r, compare, home);
    for (const key of new Set(values.keys())) {
      const v = values.get(key);
      const take = (name, x, valid) => { if (valid) s[name] = x; return valid; };
      const own = () => {
        const x = choice(r.filters, key, v);
        if (x != null) setValue(s, key, x);
        return x != null;
      };
      const label = () => choice(base, 'label', v);
      const ok = key === 'compare' ? v === compare
        : ['stake', 'speed', 'dealt'].includes(key) ? take(key, choice(base, key, v), choice(base, key, v) != null)
          : key === 'left' ? take(key, label(), label() != null && !['types', 'field'].includes(compare))
            : key === 'right' ? take(key, label(), label() != null && compare === 'own')
              : key === 'player' ? take(key, v, true)
                : key === 'period' ? take(key, v, periodForm.test(v))
                  : key === 'period2' ? take(key, v, periodForm.test(v) && !!s.period2)
                    : own();
      if (!ok) ignored.push(key);
    }
    if (s.player && !named(s)) { s.player = ''; ignored.push('player'); }
    const bad = unmet(r, (key) => valueOf(s, key));
    if (bad) { setValue(s, bad, r.filters.find((f) => f.key === bad).default); ignored.push(bad); }
    return [s, ignored.sort()];
  }
  // key names the result of a request to /api/report, like "key" in its answer.
  function key(reports, q) {
    const r = reports.find((x) => x.id === q.get('report')), s = blank(r);
    for (const k of ['stake', 'speed', 'dealt', 'player']) s[k] = q.get(k) || s[k];
    s.left = q.get('label') || 'all';
    if (q.get('from') || q.get('to')) s.period = (q.get('from') || '') + '..' + (q.get('to') || '');
    for (const f of r.filters) setValue(s, f.key, q.get(f.key) || f.default);
    return hash(reports, s);
  }
  return { shared, blank, hash, parse, key, possible, unmet, valueOf, setValue };
})();
if (typeof module !== 'undefined') module.exports = Filters;
