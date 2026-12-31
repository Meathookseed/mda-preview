'use strict';
// The first screen: three short examples from the reports, before any table. It
// uses the functions of app.js, which is loaded after it.
const Start = (() => {
  /* ---------- opening a report as a card describes it ---------- */
  const pair = { types: ['reg', 'fish'], field: ['field', 'player'] };
  const defaults = (list) => Object.fromEntries(list.map((f) => [f.key, f.default]));
  const filtersOf = (tab) => S.meta.reports.find((r) => r.id === tab).filters;
  function view(tab, compare, filters) {
    const s = Filters.blank(S.meta.reports.find((r) => r.id === tab), compare, home());
    if (compare === 'field') s.player = S.player;
    for (const [k, v] of Object.entries(filters)) Filters.setValue(s, k, v);
    return s;
  }
  // The cells a link is about are marked once its table is there.
  let point = null;
  const link = (text, view, cells, sub) => el('a', { href: linkOf(view, sub), onclick: (e) => { point = e.ctrlKey || e.metaKey || e.shiftKey ? null : cells; if (point) S.view = 'full'; } }, text + ' →');
  function arrived() {
    if (point) flash(point());
    point = null;
  }
  function flash(cells) {
    if (!cells.length) return;
    cells[0].closest('table').scrollIntoView({ block: 'nearest' });
    for (const c of cells) {
      c.classList.add('flash');
      setTimeout(() => c.classList.remove('flash'), 3200);
    }
  }
  const trs = (id) => [...document.querySelectorAll(`#tables [data-table="${id}"] tbody tr`)];
  // Cells of whole column groups (left, right, Δ), or of whole rows.
  const columns = (id, keys) => () => {
    const at = report().tables.find((x) => x.id === id).cols.flatMap((c, k) => (keys.includes(c.key) ? [2 + 3 * k, 3 + 3 * k, 4 + 3 * k] : []));
    return trs(id).flatMap((tr) => [...tr.querySelectorAll('td')].filter((_, i) => at.includes(i)));
  };
  const rows = (id, keys) => () => {
    const def = report().tables.find((x) => x.id === id).rows;
    return trs(id).filter((_, i) => keys.includes(def[i].key)).flatMap((tr) => [...tr.children]);
  };

  /* ---------- numbers and bars ---------- */
  const ask = (tab, label, over) => get('/api/report?' + new URLSearchParams({ report: tab, label, ...(pair.field.includes(label) && { player: S.player }), ...defaults(S.meta.base), ...defaults(filtersOf(tab)), ...over }));
  const askBoth = (tab, [left, right], over) => ask(tab, left, { ...over, ...(pair.field.includes(right) && { player: S.player }), versus: right });
  // pick reads one number of a report, with the names it has in the table.
  function pick(rep, id, row, col) {
    const tb = rep.tables.find((x) => x.id === id), d = tb.data.find((x) => x.key === row), k = tb.cols.findIndex((c) => c.key === col);
    return { ...d.cells[k], row: d.label, col: tb.cols[k].label };
  }
  // bars draws groups on one scale: [title, [[who, number, second colour], ...]].
  function bars(groups) {
    const top = Math.max(...groups.flatMap(([, list]) => list.map(([, c]) => c.pct)), 1);
    return groups.map(([title, list]) => el('div', { class: 'bars' }, el('h3', {}, title), list.map(([who, c, second]) => el('div', { class: 'bar', title: t('{0} of {1}', num(c.hits), num(c.total)) },
      el('span', {}, who), el('i', { class: second ? 'second' : '', vars: { '--p': (100 * c.pct / top).toFixed(1) + '%' } }), el('b', {}, c.total ? c.pct.toFixed(1) + '%' : '–')))));
  }
  const spots = (groups) => t('Spots: {0}', groups.map(([n, c]) => `${n} ${num(c.total)}`).join(', '));
  const go = (text, f) => el('button', { class: 'link', onclick: guard(f) }, text + ' →');
  const card = (title, text, ...body) => el('article', {}, el('h2', {}, title), el('p', {}, text), body.flat());
  const links = (...list) => el('div', { class: 'links' }, list);
  const few = (list) => list.some((c) => c.low);

  /* ---------- regs and fish ---------- */
  // missing says why a group cannot be described yet, or is ''.
  function missing(known, who, numbers) {
    const name = { reg: t('Regs'), fish: t('Fish') };
    for (const w of who) if (known[w] < known.min) return t('Not enough known players yet. {0}: {1} of at least {2}. A player is known after {3} hands.', name[w], known[w], known.min, S.meta.players.min_hands);
    return few(numbers) ? t('Not enough spots yet: {0} of at least {1}.', num(Math.min(...numbers.map((c) => c.total))), S.meta.min_sample) : '';
  }
  async function flopCard(known) {
    const title = t('Flop c-bet sizes: regs and fish'), text = t('How often the preflop raiser picks a small and a big c-bet. Single raised pots, in position.');
    const over = { pot: 'SRP', matchup: 'ip' }, reps = await askBoth('flop_cbet', pair.types, over);
    const groups = ['1', '4'].map((col) => { const [a, b] = reps.map((r) => pick(r, 'cbet', 'all', col)); return [t('Bet {0} of the pot', t(a.col)), [[t('Regs'), a], [t('Fish'), b, true]]]; });
    const why = missing(known, pair.types, groups[0][1].map(([, c]) => c));
    if (why) return { title, why };
    return card(title, text, bars(groups), el('p', { class: 'note' }, spots(groups[0][1])), links(link(t('Open Flop table'), view('flop_cbet', 'types', over), columns('cbet', ['1', '4']))));
  }
  async function riverCard(known) {
    const title = t('River: overbet and deep all-in'), reg = await ask('river', 'reg', {}), keys = ['5', '100d'];
    const groups = ['air', 'straight_flush_plus'].map((col) => { const two = keys.map((row) => pick(reg, 'shown', row, col)); return [t(two[0].col), two.map((c, i) => [t(c.row), c, i > 0])]; });
    const why = missing(known, ['reg'], groups[0][1].map(([, c]) => c));
    if (why) return { title, why };
    return card(title, t('What regs show down after a big river bet that was called: a bet over the pot against a deep all-in.'), bars(groups), el('p', { class: 'note' }, spots(groups[0][1])),
      links(link(t('Open River table'), view('river', 'types', {}), rows('shown', keys))));
  }

  // soFar stands in for examples that need more hands: what the database can say
  // already, and what the missing examples wait for.
  async function soFar(waiting) {
    const rep = await ask('overview', 'all', {}), of = (key) => rep.stats.find((s) => s.key === key);
    const line = (key, name) => { const s = of(key); return s.value != null && el('div', { class: 'fact' }, el('span', {}, name), el('b', {}, s.value.toFixed(1) + '%'), el('small', {}, t('{0} of {1}', num(s.hits), num(s.total)))); };
    const reasons = [...new Set(waiting.map((x) => x.why))];
    return card(t('Your hands so far'), t('Averages of all {0} players in these hands.', num(of('players').value)),
      el('div', { class: 'facts' }, line('vpip', 'VPIP'), line('pfr', 'PFR'), line('three_bet', t('3-bet')), line('wtsd', 'WTSD')),
      el('div', { class: 'waits' }, el('h3', {}, t('Still waiting for hands')), reasons.map((why) => el('p', { class: 'note' }, waiting.filter((x) => x.why === why).map((x) => x.title).join('; ') + '. ' + why))),
      links(el('a', { href: linkOf(view('overview', '', {})) }, t('Open the Overview') + ' →')));
  }

  /* ---------- the first visit ---------- */
  const welcome = () => el('div', { class: 'welcome' },
    el('h1', {}, t('Start with your hand histories')),
    el('p', { class: 'lead' }, t('SpotCheck shows how regs, fish and single players really play, counted from your own hands. Everything stays on this computer.')),
    el('ol', {},
      el('li', {}, t('Check that PokerStars saves hand histories: it is an option in its settings.')),
      el('li', {}, t('Import the .txt files. They are usually here:'),
        el('dl', {}, el('dt', {}, 'Windows'), el('dd', {}, el('code', {}, '%LOCALAPPDATA%\\PokerStars\\HandHistory')), el('dt', {}, 'macOS'), el('dd', {}, el('code', {}, '~/Library/Application Support/PokerStars/HandHistory'))),
        el('p', { class: 'note' }, t('Regional versions use a similar name, for example PokerStars.EU.'))),
      el('li', {}, t('Open Reports. Totals work from the first hand. A player counts as reg or fish after {0} hands.', S.meta.players.min_hands))),
    el('div', { class: 'pills' }, el('a', { href: '#ingest' }, t('Import hands'))),
    el('p', { class: 'note' }, t('Supported: PokerStars No-Limit Hold’em cash games, 6-max.')));

  /* ---------- one player: where they differ from the field ---------- */
  // Hundreds of cells are compared, so chance alone would make some of them look
  // different. SURE is the limit for a single cell that keeps such a false alarm
  // under 5% for 1,000 cells together (z-test, two-sided, 0.05 / 1000).
  const SURE = 4.06, SHOWN = 3;
  // gaps ranks cells by the part of the difference that is certain, and takes
  // the best one of every report, so that they are about different situations.
  async function gaps() {
    const found = await Promise.all(S.meta.reports.filter((r) => !r.stats).map(async (r) => {
      const [own, field] = await askBoth(r.id, ['player', 'field'], {});
      let best = null;
      own.tables.forEach((tb, i) => {
        if (tb.id === 'evidence') return; // says where cards come from, not how somebody plays
        tb.data.forEach((d, j) => d.cells.forEach((a, k) => {
          const b = field.tables[i].data[j].cells[k];
          if (tb.cols[k].derived || a.low || b.low) return;
          const p = (a.hits + b.hits) / (a.total + b.total);
          if (a.total * Math.min(p, 1 - p) < 5) return; // too rare here for the test to hold
          const margin = SURE * 100 * Findings.chance(a, b);
          const sure = Math.abs(a.pct - b.pct) - margin;
          if (sure > 0 && (!best || sure > best.sure)) best = { sure, tab: r.id, table: tb, row: d, col: tb.cols[k], own: a, field: b };
        }));
      });
      return best;
    }));
    return found.filter(Boolean).sort((a, b) => b.sure - a.sure).slice(0, SHOWN);
  }
  async function playerCard() {
    const nick = el('label', { class: 'nick' }, t('Nickname') + ' ', nickBox(draw));
    if (!S.player) return card(t('One player against the field'), t('Enter a nickname to see where this player differs most from everybody else.'), nick);
    const title = t('{0} against the field', playerName(S.player));
    let list;
    try {
      list = await gaps();
    } catch (e) {
      return card(title, t(e.message), nick);
    }
    if (!list.length) return card(title, t('No difference yet that chance would not explain. It takes more hands of this player.'), nick);
    const at = (g) => () => { const td = trs(g.table.id)[g.table.data.indexOf(g.row)].querySelectorAll('td'), k = g.table.cols.indexOf(g.col); return [2, 3, 4].map((x) => td[x + 3 * k]); };
    const shown = list.map((g) => {
      const sides = [[t('Field'), g.field], [playerName(S.player), g.own, true]]; // order and colours of the reports
      const [box] = bars([[`${t(g.table.title)}: ${t(g.row.label)}, ${t(g.col.label)}`, sides]]);
      box.append(el('p', { class: 'note' }, spots(sides)), link(t('Open the table'), view(g.tab, 'field', {}), at(g), g.table.id));
      return box;
    });
    return card(title, t('The largest differences that chance does not explain, one per report. A difference is not yet a mistake.'), nick, shown,
      links(go(t('Open sample hand'), () => sampleHand(list[0]))));
  }
  // sampleHand opens a hand behind a difference, with known cards if there is one.
  async function sampleHand(g) {
    apply(view(g.tab, 'field', {}));
    S.sub[g.tab] = g.table.id;
    S.loaded = false; // the table behind "Back to the report" is loaded there
    const col = g.own.hits ? g.col : null;
    await openSpots({ table: g.table.id, row: g.row.key, col: col ? col.key : '' }, [g.table.title, g.row.label, col && col.label].filter(Boolean), 1);
    const known = S.spots.spots.findIndex((s) => s.hole);
    if (known > 0) await select(known);
  }

  /* ---------- the screen ---------- */
  let drawnFor = '', playerFor = '', run = 0, quick = null;
  async function draw() {
    const box = $('screen-start'), n = S.meta.hands;
    if (drawnFor !== n + lang) {
      drawnFor = n + lang;
      playerFor = '';
      if (!n) {
        box.replaceChildren(welcome());
        return;
      }
      // The kinds of tables that are really there.
      const f = S.meta.base.find((x) => x.key === 'speed'), kind = f.default !== 'all' ? f.default : { 0: 'regular', [n]: 'zoom' }[S.meta.zoom_hands] || 'all';
      const wait = () => el('article', { class: 'busy' }, el('p', {}, t('Counting…')));
      const slots = [wait(), wait(), wait()];
      box.replaceChildren(
        el('h1', {}, [t('{0} hands', n >= 1e6 ? t('{0}M', (n / 1e6).toFixed(2)) : num(n)), t(f.options.find((o) => o.value === kind).label), t('{0} players', '3–6')].join(' · ')),
        el('p', { class: 'lead' }, t('Examples from the tables under Reports. Everything is computed on this computer, from your own hands.')),
        el('div', { class: 'pills' }),
        el('div', { class: 'cards' }, slots),
        el('p', { class: 'note' }, t('These are only examples.') + ' ', el('a', { href: '#reports' }, t('See the full breakdown under Reports')), '.'));
      const known = get('/api/labels');
      // The player card takes the most work: it waits, or all three would be late.
      quick = Promise.all([flopCard, riverCard].map((f) => known.then(f).catch(() => null))).then(async (made) => { // null: other bet sizes in the settings
        const waiting = made.filter((x) => x && x.why), ready = made.filter((x) => x && !x.why);
        if (waiting.length) ready.push(await soFar(waiting));
        slots[1].remove();
        slots[0].replaceWith(...ready);
      });
    }
    if (!n || playerFor === S.player + '|') return;
    playerFor = S.player + '|';
    const mine = ++run, pill = (text, href) => el('a', { href, class: 'pill' }, text);
    box.querySelector('.pills').replaceChildren(...[homeCompare === 'types' && pill(t('Compare regs and fish'), linkOf(view('flop_cbet', 'types', {}))), S.player && pill(t('Inspect {0}', playerName(S.player)), linkOf(view('flop_cbet', 'field', {}))), pill(t('Open full tables'), '#reports')].filter(Boolean));
    const slot = box.querySelector('.cards').lastElementChild;
    slot.classList.add('busy');
    await quick;
    const made = await playerCard();
    if (mine === run) box.querySelector('.cards').lastElementChild.replaceWith(made);
  }
  return { draw, arrived };
})();
