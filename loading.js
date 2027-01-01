'use strict';
// What the page shows while it waits (RPT-10). Two cases:
//   nothing is there yet   the frame of the screen at once, drawn by the functions
//                          that draw the real one, with blanks for the numbers
//   something is there     it stays, a little paler, until the new numbers replace it
// Nothing moves or changes colour before WAIT is over, so a fast answer never
// flickers. It uses the functions of app.js, which is loaded after it.
const Loading = (() => {
  const WAIT = 130; // ms

  /* ---------- requests ---------- */
  const jobs = new Map(); // the running request of each part of the page
  let since = 0, timer = 0;
  // begin starts a request of one part and cancels the one before it, so that an
  // older answer never replaces a newer one. box is marked as busy.
  function begin(part, box) {
    const before = jobs.get(part);
    if (before) {
      before.stop.abort();
      if (before.box !== box) before.box.removeAttribute('aria-busy');
    }
    if (!jobs.size) {
      since = performance.now();
      timer = setTimeout(() => { $('loadsaid').textContent = t('Loading…'); }, WAIT); // for screen readers
    }
    const stop = new AbortController();
    const job = { stop, box, draft: S.draft, signal: stop.signal, now: () => jobs.get(part) === job, end: () => { if (job.now()) finish(part, box); } };
    jobs.set(part, job);
    box.setAttribute('aria-busy', 'true');
    document.body.classList.add('loading');
    return job;
  }
  function finish(part, box) {
    jobs.delete(part);
    box.removeAttribute('aria-busy');
    if (jobs.size) return;
    clearTimeout(timer);
    $('loadsaid').textContent = '';
    document.body.classList.remove('loading');
  }
  // settle ends what began before the first answer and was not asked for since.
  const settle = () => { for (const job of [...jobs.values()]) if (job.draft) job.end(); };
  const busy = (box) => box.getAttribute('aria-busy') === 'true';

  /* ---------- blanks ---------- */
  // blank puts a space as wide as a digit where each letter was, or one as wide as
  // a full stop if it was narrow. Lines break where they would, and no invented number is left in
  // the page, not even for a screen reader.
  const hidden = (s) => s.replace(/[.,:;/|()’'–\-fijlrtI]/g, '\u2008').replace(/[^\s\u2008]/g, '\u2007');
  function blank(...nodes) {
    for (const n of nodes) {
      const texts = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), found = [];
      while (texts.nextNode()) if (texts.currentNode.data.trim()) found.push(texts.currentNode);
      for (const x of found) x.replaceWith(el('span', { class: 'sk' }, hidden(x.data)));
      for (const x of [n, ...n.querySelectorAll('*')]) for (const a of ['title', 'aria-label']) x.removeAttribute(a);
    }
  }
  // frame turns a drawing with made-up numbers into an empty one. data names the
  // elements that hold numbers. With a note there is nothing to wait for: the frame
  // stays, with a dash for every number.
  function frame(node, data, note) {
    for (const n of node.querySelectorAll(data)) {
      if (!note) blank(n);
      else (n.querySelector(':scope > button') || n).replaceChildren('–');
    }
    for (const n of node.querySelectorAll('[style*="--w"]')) n.style.removeProperty('--w');
    for (const n of node.querySelectorAll('[role=img]')) { n.removeAttribute('title'); n.removeAttribute('aria-label'); }
    node.classList.add('skel');
    node.classList.toggle('noted', !!note);
    node.style.setProperty('--sk-wait', Math.round(WAIT - (performance.now() - since)) + 'ms'); // drawn again, it goes on where it was
    return node;
  }
  // note says inside a frame why there are no numbers, and what to do.
  const note = ({ text, bad, act, label }) => el('div', { class: 'notice state', role: bad ? 'alert' : 'status' }, el('p', {}, text), act && el('button', { onclick: act }, label || t('Try again')));
  const failure = (e, act) => ({ bad: true, text: t('This could not be loaded: {0}', t(e.message || String(e))), act });

  /* ---------- made-up results ---------- */
  // They have the shape and about the length of real ones; frame hides them.
  // seen is what the last visit showed: with it the first frame fits better.
  const seen = { hands: 3000000, compare: 'types', months: 2, runs: 1, errors: 8, teaser: true, ...DEFS.seen, ...JSON.parse(localStorage.getItem('seen') || '{}') };
  function remember(x) {
    Object.assign(seen, x);
    localStorage.setItem('seen', JSON.stringify(seen));
  }
  const size = () => (S.draft ? seen.hands : S.meta.hands) || 1000;
  function row(def, i, tb, side) {
    const total = Math.max(1200, Math.round(size() * (def.key === 'all' || def.adds ? 0.03 : 0.002 * (1 + i * 7 % 5)) * (side ? 0.4 : 1)));
    let rest = 100;
    const cells = tb.cols.map((c, k) => {
      const last = k === tb.cols.length - 1, share = last ? rest : Math.max(0, rest * [0.42, 0.55, 0.45][k % 3] + (side ? [-7, 9, -5][k % 3] : 0) + (i * 5 + k * 3) % 4);
      if (!c.derived) rest -= share;
      const n = tb.raise_note && c.key === 'raise' ? total - 1 : total, hits = Math.round(n * share / 100);
      return { hits, total: n, pct: 100 * hits / n, low: false };
    });
    return { ...def, total, per_1k: 12.3, low: false, cells, ...(tb.break_even && { break_even: 33.3, edge_margin: 0.9 }) };
  }
  const table = (tb, side) => ({ ...tb, data: tb.rows.map((x, i) => row(x, i, tb, side)), sums: tb.sums && tb.sums.map((x, i) => row(x, i, tb, side)) });
  function overview(side) {
    const label = S.sides[side].label, n = size(), part = { all: 1, field: 1, reg: 0.65, fish: 0.2, player: 0.0008 }[label] || 0.15, all = n * 5.4 * part;
    const rate = { vpip: [0.24, 1], pfr: [0.19, 1], three_bet: [0.034, 0.38], fold_3bet: [0.018, 0.032], wtsd: [0.047, 0.154], wsd: [0.026, 0.047], wwsf: [0.073, 0.154], af: [0.113, 0.051] };
    const stat = (s, of = 1) => {
      const [h, m] = (rate[s.key] || [1, 1]).map((x) => Math.max(1, Math.round(x * all * of)));
      const x = { ...s, label: s.label, hits: h, total: m, low: false, value: { bb: 14.5, gap: side ? 23.1 : 10.4, bb100: side ? -29.5 : 12.8, paid: 14.9, rake: 11.1, ratio: 1.79 }[s.kind] ?? 100 * h / m };
      if (s.kind === 'bb100') x.margin = 1.6;
      if (s.kind === 'count') Object.assign(x, { hits: Math.min(n, h), value: Math.min(n, h) }, !S.stream.enabled && of === 1 && seen.months && { first: '2026-06-15', last: seen.months > 1 ? '2026-07-15' : '2026-06-20' });
      if (s.kind === 'who') Object.assign(x, { hits: label === 'player' ? 1 : 3252, value: label === 'player' ? 1 : 3252 }, label === 'all' && { labels: { reg: 1651, fish: 3252, other: 377, unknown: 19863 } });
      return x;
    };
    const dealt = S.base.dealt, places = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], few = Number(dealt);
    const seats = few === 2 ? ['BTN_SB', 'BB'] : few ? places.slice(-few) : dealt === 'all' ? [...places, 'BTN_SB'] : places;
    const options = S.meta.reports.find((r) => r.stats).filters[0], one = S.filters.overview?.seat;
    return { stats: DEFS.stats.map((s) => stat(s)), hands: n,
      seats: options.options.filter((o) => (one && one !== 'all' ? o.value === one : seats.includes(o.value))).map((o) => ({ key: o.value, label: o.label, stats: DEFS.stats.filter((s) => DEFS.seats.includes(s.key)).map((s) => stat(s, 0.16)) })) };
  }

  /* ---------- the frame of a report ---------- */
  const NUMBERS = 'tbody td, .takeaway, .size, .pbar b, .chart .groups small, .chart > .note:not(.size, .mixed) span, .finding';
  let drawn = '';
  // report puts the frame of the open report on the screen, unless it is there.
  function report_(why) {
    const def = report(), who = S.sides.map(sideName);
    const key = JSON.stringify([S.tab, S.sub[S.tab], Summary.full(), S.compare, who, S.base.dealt, S.filters[S.tab], why && why.text]);
    if (key === drawn && $('tables').querySelector(':scope > .skel')) return;
    drawn = key;
    const two = !!S.compare, result = (side) => (def.stats ? overview(side) : { tables: def.tables.map((tb) => table(tb, side)) });
    const a = result(0), b = two ? result(1) : undefined;
    const node = def.stats ? drawStats({ ...a, stats: a.stats }, b, two && who) : Summary.draw({ r: a, right: b, names: who, have: [1, 1] });
    const months = def.stats && a.stats[0].first && node.querySelector('tbody th small');
    if (months) { if (why) months.remove(); else blank(months); }
    if (why) node.querySelectorAll('.takeaway, .size, .finding, .chart > .note').forEach((x) => x.remove());
    frame(node, NUMBERS, why);
    // Tabs and buttons stay in use, only the empty part does not.
    const parts = def.stats ? [...node.children] : [node.querySelector('[role=tabpanel]').lastElementChild];
    for (const x of parts) x.inert = true;
    if (why) parts[0].before(note(why));
    put(node);
  }
  // put replaces what is below the filters. The focus stays on the same button.
  function put(node) {
    const id = $('tables').contains(document.activeElement) && document.activeElement.id;
    $('tables').replaceChildren(node);
    if (id && id !== 'tables') $(id)?.focus({ preventScroll: true });
  }

  /* ---------- the hand list, the replay, the import ---------- */
  const line = (n) => 'x'.repeat(n);
  // list fills the box of the hand list with rows, or with a note.
  function list(why) {
    const fake = (i) => ({ position: 'BTN', player: line(8 + i * 5 % 6), action: 'bet', size_pct: 33, hole: null, dealt: 6, currency: 'USD', sb: 10, bb: 25, played_at: '2026-06-15T12:00:00', strength: i % 3 ? '' : 'Two pair / trips' });
    const box = el('div', {}, why ? note(why) : Array.from({ length: 14 }, (_, i) => spotRow(fake(i))));
    if (!why) { frame(box, 'button', null); box.inert = true; }
    $('spots').replaceChildren(box);
    $('pinfo').replaceChildren(why ? '–' : el('span', { class: 'sk' }, hidden('1–50 of 9,999')));
    for (const id of ['export', 'pprev', 'pnext']) $(id).disabled = true;
  }
  // hand draws an empty table with six seats. A note stands above it.
  function hand(why) {
    const seats = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].map((position, i) => ({ num: i + 1, name: line(9), dealt: true, position, hole: [] }));
    const all = (v) => seats.map(() => v), at = { stacks: all(2500), bets: all(0), folded: all(false), all_in: all(false), boards: [], pots: [], pot: 175 };
    const steps = ['preflop', 'preflop', 'preflop', 'preflop', 'preflop', 'preflop', 'flop', 'flop', 'flop', 'turn', 'turn', 'river'].map((street, i) => ({ ...at, street, kind: '', seat: i % 6, text: [line(9), ': ', line(5 + i * 3 % 8)] }));
    S.hand = { seats, steps, hand_id: 'x:' + line(12), bb: 25, sb: 10, currency: 'USD', table: line(10), played_at: '2026-06-15T12:00:00', total_pot: 175, rake: 8, button_seat: 4, raw: line(22), anon: { text: Array.from({ length: 16 }, (_, i) => line(22 + i * 13 % 30)).join('\n') } };
    S.key = S.step = S.far = 3;
    S.prior = null;
    drawHand();
    S.hand = null;
    Blind.drawButtons();
    const box = $('replay');
    frame(box, '#handhead > *, .seat .nm, .seat .stk, .pot span' + (why ? '' : ', .mv, #raw'), why);
    for (const x of box.querySelectorAll('.key, .act, .on')) x.classList.remove('key', 'act', 'on');
    for (const x of box.querySelectorAll('[style*="--done"]')) x.style.removeProperty('--done');
    $('strip').inert = true;
    if (why) {
      for (const x of box.querySelectorAll('.street ol')) x.replaceChildren();
      $('raw').replaceChildren();
      $('handhead').replaceChildren(note(why));
    }
    $('log').inert = $('raw').inert = true;
    for (const id of ['first', 'back', 'tokey', 'fwd', 'last', 'copy', 'download']) $(id).disabled = true;
  }
  // rows is a table of the import screen: its head and some empty lines.
  function rows(box, make, widths, n, why) {
    const node = make(Array.from({ length: why ? 0 : n }, () => el('tr', {}, widths.map((w) => el('td', { class: w < 0 ? 'num' : '' }, line(Math.abs(w)))))));
    const out = el('div', {}, node);
    frame(out, 'tbody td', why);
    if (!why) out.inert = true;
    else out.append(note(why));
    box.replaceChildren(out);
  }
  return { begin, settle, busy, blank, hidden, frame, note, failure, seen, remember, report: report_, put, list, hand, rows, table };
})();
