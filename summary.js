'use strict';
// A report shows one of its tables at a time, as a summary or in full (RPT-07).
// This file draws; the rules are in findings.js. It uses the functions of app.js,
// which is loaded after it.
const Summary = (() => {
  // tabs are the reports in the order of the streets: short name, and what the
  // report covers. The names in the address and in the hand list are the report's.
  const tabs = () => ({
    overview: [t('Overview'), ''],
    preflop: [t('Preflop'), t('Preflop defense: folding, calling and re-raising against a raise. Opening ranges are not covered.')],
    flop_cbet: [t('Flop'), t('Flop c-bet: how often and how big, and the response to it.')],
    turn: [t('Turn'), t('Turn barrel vs delayed c-bet, and the response to each.')],
    river: [t('River'), t('River bluffs & folds: what bettors show down, and the response to the bet.')],
    raises: [t('Postflop raises'), t('Check-raise vs IP raise against a flop c-bet, and the turn after the raise is called.')],
  });
  // tables says for each table: its short name above, who the opponent filter is
  // about, and who the numbers are about, with two named groups and with one.
  // Empty: the texts of the report say it.
  function tables(who = []) {
    const facing = [t('Opponent (the bettor)'), t('{0} and {1} are the players facing the bet, not the bettors.', ...who), t('The numbers are about the player facing the bet, not the bettor.')];
    const raised = ['', t('{0} and {1} are the players facing the raise, not the raisers.', ...who), t('The numbers are about the player facing the raise, not the raiser.')];
    const river = [t('Opponent (facing the bet)'), t('{0} and {1} are the players who bet the river.', ...who), t('The numbers are about the player who bet the river.')];
    return {
      cbet: [t('Check or c-bet'), t('Opponent (facing the bet)')],
      vs_cbet: [t('Response to c-bet'), ...facing],
      barrel: [t('Turn barrel'), t('Opponent (facing the bet)')],
      delayed: [t('Delayed c-bet'), t('Opponent (facing the bet)')],
      vs_barrel: [t('Response to turn barrel'), ...facing],
      vs_delayed: [t('Response to delayed c-bet'), ...facing],
      shown: [t('What bettors show'), ...river],
      vs_river: [t('Response to river bet'), ...facing],
      evidence: [t('Known cards'), ...river],
      xr: [t('OOP check-raise'), ...facing],
      ip_raise: [t('IP raise'), ...facing],
      follow: [t('Turn after the raise'), t('Opponent (called the raise)'), t('{0} and {1} are the players who raised the flop c-bet, not those who called the raise.', ...who), t('The numbers are about the player who raised the flop c-bet, not the one who called the raise.')],
      spots: [t('By raise faced'), ...raised],
      vs_open: [t('Facing an open'), ...raised],
      vs_open_callers: [t('With and without callers'), ...raised],
      vs_3bet: [t('Opener facing a 3-bet'), ...raised],
    };
  }
  const ids = () => report().tables.map((x) => x.id);
  const current = () => S.sub[S.tab] || ids()[0];
  const opponent = () => tables()[current()]?.[1];

  /* ---------- what is open ---------- */
  // One choice for all reports, and it is remembered. A link to certain cells
  // needs the table once and does not change the choice (S.view).
  const VIEW = 'reportview';
  const full = () => (S.view || localStorage.getItem(VIEW)) === 'full';
  function redraw(focus) {
    if (report().stats || !S.meta.hands && !S.draft) return;
    drawResult(); // while the numbers are on their way, the frame of this table
    drawBar();
    filterBar($('filters'), report().filters, report()); // names the opponent
    if (focus) document.querySelector('.sheet ' + focus).focus();
  }
  function setSub(id) {
    S.sub[S.tab] = id;
    address();
    redraw('[role=tab][aria-selected=true]');
  }
  function setView(v) {
    localStorage.setItem(VIEW, v);
    S.view = null;
    redraw('.view [aria-pressed=true]');
  }
  function keys(e) {
    const list = ids(), at = list.indexOf(current()), to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    setSub(list[(to + list.length) % list.length]);
  }

  /* ---------- drawing ---------- */
  function draw({ r, right, names: who, have }) {
    const now = current(), at = r.tables.findIndex((x) => x.id === now), about = tables(who);
    let a = r.tables[at], b = right && right.tables[at], side = 0, alone = null;
    const none = (tb) => tb.data.every((x) => !x.total);
    // A side without a single spot: the other one is shown alone.
    if (b && none(a) !== none(b)) {
      side = none(a) ? 1 : 0;
      alone = lonely(who, side, have[1 - side]);
      [a, b] = [side ? b : a, null];
    }
    const [, , two, one] = about[now] || [], extra = [b && ['types', 'field'].includes(S.compare) ? two : one];
    if (a.break_even) extra.push(t('Fold − BE is how much more often they fold than a pure bluff needs to break even after rake. ± is the 95% margin of error: only beyond it does that bluff surely profit or lose. Every spot counts the same whatever the pot, so in rows of very different sizes the profit in money can have the other sign.'));
    if (a.id === 'evidence') extra.push(t('This says how complete the data is, not how somebody plays.'));
    const mucked = a.cols.findIndex((c) => c.key === 'summary');
    if (mucked >= 0 && [a, b].every((tb) => !tb || !tb.data[0].cells[mucked].hits)) extra.push(t('No mucked cards were recovered: the SUMMARY sections of these hands do not print them.'));
    const more = extra.filter(Boolean).join(' ');
    let body;
    if (none(a)) {
      body = el('div', { class: 'summary' }, el('h2', {}, t(a.title)), el('div', { class: 'nothing' }, el('p', {}, t('None of the hands that match has such a spot.')),
        S.meta.hands < 5000 && el('p', { class: 'note' }, t('This database is still small. Later streets and raises are rare, so these tables fill last.'))));
    } else if (full()) {
      body = b ? drawCompare(a, b, who) : drawTable(a, side);
      if (more) body.querySelector('.note').append(' ' + more);
    } else {
      body = el('div', { class: 'summary' }, el('h2', {}, t(a.title)), el('p', { class: 'note' }, [a.note, a.raise_note].filter(Boolean).map((x) => t(x)).concat(more).join(' ')),
        el('div', { class: 'blocks' }, chart(a, b, who), cards(a, b, who, side)),
        el('button', { class: 'expand', onclick: () => setView('full') }, t('Expand full table') + ' →'));
    }
    return el('div', { class: 'sheet' },
      el('div', { class: 'views' },
        el('div', { class: 'seg', role: 'tablist', 'aria-label': t('Table'), onkeydown: keys }, r.tables.map(({ id, title }) => el('button', { role: 'tab', id: 'sub-' + id, 'aria-selected': String(id === now), 'aria-controls': 'subpanel', tabindex: id === now ? 0 : -1, onclick: () => setSub(id) }, about[id] ? about[id][0] : t(title)))),
        el('div', { class: 'seg view', role: 'group', 'aria-label': t('View') }, [['summary', t('Summary')], ['full', t('Full table')]].map(([v, l]) => el('button', { id: 'view-' + v, 'aria-pressed': String((v === 'full') === full()), onclick: () => setView(v) }, l)))),
      el('div', { role: 'tabpanel', id: 'subpanel', 'aria-labelledby': 'sub-' + now }, alone && el('p', { class: 'notice', role: 'status' }, alone), body));
  }

  // lonely says why there is nothing to compare: side is the one that is there, and
  // hands how many the other one has, without a single spot for this table.
  function lonely(who, side, hands) {
    if (hands) return t('{0}: no such spots with these filters, so there is nothing to compare. Shown below: {1}.', who[1 - side], who[side]);
    return S.compare === 'types' ? `${unknown(who[1 - side])} ${t('Shown below: {0}.', who[side])}` : t('{0}: no hands with these filters, so there is nothing to compare. Shown below: {1}.', who[1 - side], who[side]);
  }
  const unknown = (who) => t('{0}: no hands with these filters. A player counts as reg or fish after {1} hands.', who, S.meta.players.min_hands);
  const pct = (c) => (c.total ? c.pct.toFixed(1) + '%' : '–');
  const heads = (tb) => Findings.heads(tb);
  // The columns are bet sizes, or fold, call and raise, or kinds of hands.
  const has = (tb, key) => tb.cols.some((c) => c.key === key);
  const action = (c) => (/^\d$/.test(c.key) ? t('Bet {0} of the pot', t(c.label)) : t(c.label));
  // place names a row: a flop, a card, a position, or the size of the bet.
  function place(tb, row) {
    if (/^100/.test(row.key)) return has(tb, 'fold') ? t(`Against an ${row.label.replace('All-in', 'all-in')}`) : t(row.label);
    if (!/^\d$/.test(row.key)) return t(row.label);
    return has(tb, 'fold') ? t('Against a bet of {0} of the pot', t(row.label)) : action(row);
  }
  // The badge has the colour of the group that does it more often, as in the
  // chart. Green and red would look like good and bad.
  const badge = (d, who) => el('span', { class: 'more' + (d > 0 ? ' second' : ''), role: 'img', title: minus(who), 'aria-label': `Δ ${signed(d)}, ${minus(who)}` }, 'Δ ' + signed(d));

  // takeaway says about the headline rows what the bars below do not: how large the
  // largest gap is, or that there is none. It never repeats a number of a bar.
  function takeaway(a, b, who) {
    const x = heads(a), y = b && heads(b);
    if (b) {
      if (x.every((r, i) => r.low || y[i].low)) return t('Too few spots to compare: both sides need at least {0}.', S.meta.min_sample);
      const g = Findings.headline(a, b);
      if (!g) return t('{0}: no statistically significant gap.', x.map((r) => t(r.label)).join(' / '));
      return t('{0}, largest gap: {1}. {2}: {3} pp more.', t(x[g.row].label), action(a.cols[g.col]), who[g.d > 0 ? 1 : 0], Math.abs(g.d).toFixed(1)).replace(' pp', '\u00a0pp');
    }
    // One group: only what no bar shows, the sum of the bet sizes.
    return has(a, 'check') ? x.filter((r) => r.total).map((r) => t('{0}: bets of all sizes {1}.', t(r.label), pct({ total: r.total, pct: 100 - r.cells[0].pct }))).join(' ') : '';
  }
  function chart(a, b, who) {
    const sides = [a, b].filter(Boolean).map(heads), top = Math.max(1, ...sides.flat().flatMap((r) => r.cells.map((c) => c.pct)));
    const even = (r) => t('fold {0}, break-even {1}, Fold − BE {2}', pct(r.cells[0]), r.break_even.toFixed(1) + '%', signed(Findings.gap(r.break_even, r.cells[0].pct)) + (r.edge_margin ? ` ± ${r.edge_margin.toFixed(1)}` : ''));
    const bar = (r, s, k) => {
      const x = r.cells[k], count = t('{0} of {1}', num(x.hits), num(x.total));
      return el('div', { class: 'pbar' + (x.low ? ' low' : ''), role: 'img', title: count, 'aria-label': [b && who[s], pct(x), count].filter(Boolean).join(', ') },
        el('i', { class: s ? 'second' : '', vars: { '--p': (100 * x.pct / top).toFixed(1) + '%' } }), el('b', {}, pct(x)));
    };
    const said = takeaway(a, b, who);
    // How many spots stand behind the bars, and whether that is few.
    const size = (r) => num(r.total) + (r.low ? ` (${t('few')})` : '');
    const count = (i) => el('p', { class: 'note size' }, t('Spots: {0}', b ? sides.map((rows, s) => `${who[s]} ${size(rows[i])}`).join(', ') : size(sides[0][i])));
    // A raise was not possible in every spot, so its bar has fewer (BR-12).
    const own = (c, k, i) => (sides.some((rows) => rows[i].cells[k].total !== rows[i].total) ? t('Spots: {0}', sides.map((rows) => num(rows[i].cells[k].total)).join(' / ')) : '');
    return el('article', { class: 'chart' }, said && el('p', { class: 'takeaway' }, said),
      b && el('p', { class: 'key' }, who.map((n, k) => el('span', { class: k ? 'second' : '' }, n))),
      sides[0].map((h, i) => [(sides[0].length > 1 || !said) && el('h3', {}, t(h.label)), count(i),
        el('div', { class: 'groups', role: 'list', 'aria-label': t(h.label) }, a.cols.map((c, k) => el('div', { class: c.derived ? 'group sum' : 'group', role: 'listitem' }, el('span', {}, t(c.label), own(c, k, i) && el('small', {}, own(c, k, i))), el('div', {}, sides.map((rows, s) => bar(rows[i], s, k))))))]).flat(),
      a.break_even && el('p', { class: 'note' }, sides.map(([r], s) => r.break_even != null && el('span', {}, (b ? who[s] + ': ' : '') + even(r)))),
      a.break_even && sides[0][0].key === 'all' && el('p', { class: 'note mixed' }, t('All sizes are mixed here and every spot counts the same, so near zero the profit in money can have the other sign. Check the sizes one by one.')), // BR-14
      sides[0][0].sum && el('p', { class: 'note' }, t('The bars add up the rows of the full table.')));
  }
  function cards(a, b, who, alone) {
    const top = heads(a), list = Findings.findings(a, b, S.meta.min_sample);
    const one = (g) => {
      const row = a.data[g.row], col = a.cols[g.col], x = row.cells[g.col], y = b && b.data[g.row].cells[g.col];
      const open = (c, side, text) => el('button', { class: 'link', disabled: !c.hits, onclick: () => openCell(side ? b : a, side ? b.data[g.row] : row, col, b ? side : alone) }, text + ' →');
      const against = () => { const h = top.find((r) => r.of.includes(row.key)), v = pct(h.cells[g.col]); return top.length > 1 ? `${pct(x)} (${t(h.label)}: ${v}).` : t('{0}, against {1} in total.', pct(x), v); };
      return el('li', { class: 'finding', 'data-cell': [a.id, row.key, col.key].join('/') },
        el('p', {}, el('b', {}, `${place(a, row)}. ${action(col)}: `), b ? `${who[0]} ${pct(x)}, ${who[1]} ${pct(y)}. ` : against(), b && badge(g.d, who)),
        el('p', { class: 'note' }, t('Spots: {0}', b ? `${who[0]} ${num(x.total)}, ${who[1]} ${num(y.total)}` : num(x.total))),
        el('div', { class: 'links' }, b ? [open(x, 0, t('View hands: {0}', who[0])), open(y, 1, t('View hands: {0}', who[1]))] : open(x, 0, t('View hands'))));
    };
    const none = () => (b ? Findings.headline(a, b) ? t('Beyond the largest gap, no single row differs for certain by {0} pp or more.', Findings.MIN_FINDING_PP) : Findings.outside(a, b, S.meta.min_sample).length ? t('No statistically significant gap of {0} pp or more.', Findings.MIN_FINDING_PP) : t('No statistically significant gaps at this sample size.')
      : top.some((h) => h.of.length) ? t('No row with enough spots stands out from the total.') : t('These rows are different situations, so there is no total to measure them against.'));
    return el('article', { class: 'found' }, el('h3', {}, b ? t('Key findings') : t('Rows that stand out')), list.length ? el('ul', {}, list.map(one)) : el('p', { class: 'note' }, none()));
  }
  return { tabs, tables, opponent, redraw, draw, full, lonely, unknown };
})();
if (typeof module !== 'undefined') module.exports = Summary;
