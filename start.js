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
  const ask = (tab, label, over, opt) => get('/api/report?' + new URLSearchParams({ report: tab, label, ...(pair.field.includes(label) && { player: S.player }), ...defaults(S.meta.base), ...defaults(filtersOf(tab)), ...over }), opt);
  const askBoth = (tab, [left, right], over, opt) => ask(tab, left, { ...over, ...(pair.field.includes(right) && { player: S.player }), versus: right }, opt);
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
  const spots = (groups) => t('Spots: {0}', groups.map(([n, c]) => `${n} ${num(c.total)}`).join(' · '));
  const go = (text, f) => el('button', { class: 'link', onclick: guard(f) }, text + ' →');
  const card = (title, text, ...body) => el('article', {}, el('h2', {}, title), el('p', {}, text), body.flat());
  const links = (...list) => el('div', { class: 'links' }, list);
  const few = (list) => list.some((c) => c.low);
  // say is the line above the links: the numbers of the card in words. It is made
  // from these numbers and claims a difference only if it is certain (BR-22).
  const say = (text) => el('p', { class: 'say' }, text);
  const pct = (c) => c.pct.toFixed(1) + '%';
  const higher = (a, b) => a.pct > b.pct && Findings.certain(a, b);

  /* ---------- regs and fish ---------- */
  // missing says why a group cannot be described yet, or is ''.
  function missing(known, who, numbers) {
    const name = { reg: t('Regs'), fish: t('Fish') };
    for (const w of who) if (known[w] < known.min) return t('Not enough known players yet. {0}: {1} of at least {2}. A player is known after {3} hands.', name[w], known[w], known.min, S.meta.players.min_hands);
    return few(numbers) ? t('Not enough spots yet: {0} of at least {1}.', num(Math.min(...numbers.map((c) => c.total))), S.meta.min_sample) : '';
  }
  // Each card is asked for by one function and drawn by another, which also draws
  // its empty frame from made-up reports (RPT-10).
  const FLOP = { pot: 'SRP', matchup: 'ip' };
  const askFlop = () => askBoth('flop_cbet', pair.types, FLOP), askRiver = () => ask('river', 'reg', {});
  function flopCard(reps, known) {
    const title = t('Flop c-bet sizes: regs and fish'), text = t('How often the preflop raiser picks a small and a big c-bet. Single raised pots, in position.');
    const groups = ['1', '4'].map((col) => { const [a, b] = reps.map((r) => pick(r, 'cbet', 'all', col)); return [t('Bet {0} of the pot', t(a.col)), [[t('Regs'), a], [t('Fish'), b, true]]]; });
    const why = known && missing(known, pair.types, groups[0][1].map(([, c]) => c));
    if (why) return { title, why };
    return card(title, text, bars(groups), el('p', { class: 'note' }, spots(groups[0][1])), say(flopWords(...groups.flatMap(([, list]) => list.map(([, c]) => c)))), links(link(t('Open Flop table'), view('flop_cbet', 'types', FLOP), columns('cbet', ['1', '4']))));
  }
  const flopWords = (small, smallFish, big, bigFish) => (higher(small, smallFish) && higher(bigFish, big)
    ? t('Regs bet small more often ({0} against {1}), fish bet big more often ({2} against {3}): the tags separate two styles of play.', pct(small), pct(smallFish), pct(bigFish), pct(big))
    : t('These two sizes do not clearly separate regs from fish in these hands.'));
  const riverWords = (air, airDeep, strong, strongDeep) => (higher(air, airDeep) && higher(strongDeep, strong)
    ? t('Deep all-ins hold fewer bluffs: air falls from {0} to {1}, straight or better rises from {2} to {3}.', pct(air), pct(airDeep), pct(strong), pct(strongDeep))
    : t('No certain difference between an overbet and a deep all-in in these hands.'));
  function riverCard(reg, known) {
    const title = t('River: overbet and deep all-in'), keys = ['5', '100d'];
    const groups = ['air', 'straight_flush_plus'].map((col) => { const two = keys.map((row) => pick(reg, 'shown', row, col)); return [t(two[0].col), two.map((c, i) => [i ? t(c.row) : t('{0}, not all-in', t(c.row)), c, i > 0])]; }); // BR-04: a bet that covers the opponent is in the all-in rows
    const why = known && missing(known, ['reg'], groups[0][1].map(([, c]) => c));
    if (why) return { title, why };
    return card(title, t('What regs show down after a big river bet that was called: a bet over the pot against a deep all-in.'), bars(groups), el('p', { class: 'note' }, spots(groups[0][1])), say(riverWords(...groups.flatMap(([, list]) => list.map(([, c]) => c)))),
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

  /* ---------- a hand behind the river card ---------- */
  // The newest called deep all-in of a reg with a straight or better, from the list
  // that a click on this number opens. In stream mode the server has already taken
  // the names out of it.
  const DEEP = { table: 'shown', row: '100d', col: 'straight_flush_plus' };
  const sameSpot = (a) => (b) => b.hand_id === a.hand_id && b.seq === a.seq;
  async function askHand(opt) {
    const q = new URLSearchParams({ report: 'river', label: 'reg', ...defaults(S.meta.base), ...defaults(filtersOf('river')), ...DEEP, offset: 0 });
    return (await get('/api/spots?' + q, opt)).spots.find((s) => s.hole && s.board);
  }
  const teaser = (s) => el('article', { class: 'teaser' },
    el('p', {}, el('b', {}, t('Sample hand from the River report')), el('span', { class: 'size' }, t('Deep all-in, {0}% of the pot', Math.round(s.size_pct)))),
    el('span', { class: 'cg' }, cards(s.board)),
    el('p', {}, el('span', { class: 'by' }, `${s.position.replace('_', '/')} ${s.player}`), el('span', { class: 'held' }, el('span', { class: 'cg' }, cards(s.hole)), ' ', el('span', {}, t(s.strength)))),
    el('p', { class: 'total' }, t('Final pot {0}', t('{0} bb', digits((s.total_pot / s.bb).toLocaleString('en-US', { maximumFractionDigits: 1 })))),
      el('span', { class: 'size' }, t('{0} at {1}', money(s.total_pot, s.currency), `${money(s.sb, s.currency)}/${money(s.bb, s.currency)}`))),
    go(t('Open in Hand review'), () => openHand(s)));
  function openHand(s) {
    const tb = S.meta.reports.find((r) => r.id === 'river').tables.find((x) => x.id === DEEP.table), at = (list, key) => list.find((x) => x.key === key);
    return openAt(view('river', 'types', {}), tb, at(tb.rows, DEEP.row), at(tb.cols, DEEP.col), 0, sameSpot(s));
  }
  const teaserFrame = () => {
    const box = teaser({ position: 'BTN', player: 'x'.repeat(10), size_pct: 150, board: 'Ah Kd 9c 6s 2h', hole: 'Ac Ad', strength: 'Straight or better', total_pot: 1400, sb: 5, bb: 10, currency: 'USD' });
    box.inert = true;
    return Loading.frame(box, 'p:first-child .size, .pc, .by, .held > span:last-child, .total');
  };

  /* ---------- the first visit ---------- */
  // What needs no explanation but decides whether somebody goes on. The time is
  // from docs/benchmarks.md.
  const local = () => el('p', { class: 'local', title: t('3,555,005 hands on the computer this was developed on. The time depends on processor and disk.') }, t('100% local · No PostgreSQL · No cloud or telemetry · 3.5M hands imported in about a minute'));
  const steps = () => el('ol', { class: 'steps', 'aria-label': t('How it works') },
    [t('Import your hand history folder'), t('Compare regs, fish or one player with the field'), t('Open the hands behind a number and export them as .txt')].map((x) => el('li', {}, x)));
  const welcome = () => el('div', { class: 'welcome' },
    el('h1', {}, t('Start with your hand histories')),
    el('p', { class: 'lead' }, t('SpotCheck shows how regs, fish and single players really play, counted from your own hands. Everything stays on this computer.')),
    local(),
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
  // gaps ranks cells by the part of the difference that is certain. One per report
  // and no decision twice, so that they are about different situations; rather two
  // than a repeated third.
  async function gaps(opt) {
    const found = await Promise.all(S.meta.reports.filter((r) => !r.stats).map(async (r) => {
      const [own, field] = await askBoth(r.id, ['player', 'field'], {}, opt);
      const list = [];
      own.tables.forEach((tb, i) => {
        if (tb.id === 'evidence') return; // says where cards come from, not how somebody plays
        tb.data.forEach((d, j) => d.cells.forEach((a, k) => {
          const b = field.tables[i].data[j].cells[k];
          if (tb.cols[k].derived || a.low || b.low) return;
          const p = (a.hits + b.hits) / (a.total + b.total);
          if (a.total * Math.min(p, 1 - p) < 5) return; // too rare here for the test to hold
          const margin = SURE * 100 * Findings.chance(a, b);
          const sure = Math.abs(a.pct - b.pct) - margin;
          if (sure > 0) list.push({ sure, tab: r.id, table: tb, row: d, col: tb.cols[k], own: a, field: b });
        }));
      });
      return list;
    }));
    return Findings.distinct(found.flat().sort((a, b) => b.sure - a.sure), SHOWN, SURE);
  }
  // IN_WORDS is where a table happens. Its rows are parts of that, apart from those
  // that have words of their own here.
  const IN_WORDS = {
    cbet: () => t('on the flop as the preflop raiser'), vs_cbet: () => t('against a c-bet'),
    barrel: () => t('on the turn after a c-bet'), delayed: () => t('on the turn after checking the flop'), vs_barrel: () => t('against a turn barrel'), vs_delayed: () => t('against a delayed c-bet'),
    shown: () => t('when a river bet is called'), vs_river: () => t('against a river bet'),
    xr: () => t('out of position against a c-bet'), ip_raise: () => t('in position against a c-bet'), follow: () => t('on the turn after a flop raise'),
    spots: () => t('before the flop'), 'spots/vs_open': () => t('against an open'), 'spots/opener_vs_3bet': () => t('against a 3-bet after opening'),
    vs_open: () => t('against an open'), vs_open_callers: () => t('against an open'), vs_3bet: () => t('against a 3-bet after opening'),
  };
  // The tables about raising a c-bet are named after the raise. Above another action
  // that would read like the answer to a raise, so here they say what is faced.
  const HEADS = { xr: () => t('Facing a c-bet, out of position'), ip_raise: () => t('Facing a c-bet, in position') };
  const headOf = ({ table, row, col }) => `${HEADS[table.id] ? HEADS[table.id]() : t(table.title)} · ${t(row.label)}, ${t(col.label)}`;
  // inWords says what the player does more or less often than the field.
  function inWords({ table, row, col, own, field }) {
    const whole = IN_WORDS[table.id + '/' + row.key], more = own.pct > field.pct, size = t(col.label);
    const where = (whole || IN_WORDS[table.id])() + (whole || row.key === 'all' ? '' : ', ' + t(row.label));
    if (table.id === 'shown') return t(more ? 'shows more of "{0}" {1}' : 'shows less of "{0}" {1}', size, where);
    switch (col.key) {
      case 'check': return t(more ? 'checks more often {0}' : 'checks less often {0}', where);
      case 'fold': return t(more ? 'folds more often {0}' : 'folds less often {0}', where);
      case 'call': return t(more ? 'calls more often {0}' : 'calls less often {0}', where);
      case 'raise': return t(more ? 'raises more often {0}' : 'raises less often {0}', where);
      case '100': return t(more ? 'goes all-in more often {0}' : 'goes all-in less often {0}', where);
    }
    return t(more ? 'bets {0} more often {1}' : 'bets {0} less often {1}', size, where);
  }
  // playerCard draws the third card: list are the differences, null before a
  // nickname is chosen.
  function playerCard(list) {
    const nick = el('label', { class: 'nick' }, t('Nickname') + ' ', nickBox(draw));
    if (!list) return card(t('One player against the field'), t('Enter a nickname to see where this player differs most from everybody else.'), nick);
    const title = t('{0} against the field', playerName(S.player));
    if (!list.length) return card(title, t('No difference yet that chance would not explain. It takes more hands of this player.'), nick);
    const at = (g) => () => { const td = trs(g.table.id)[g.table.data.indexOf(g.row)].querySelectorAll('td'), k = g.table.cols.indexOf(g.col); return [2, 3, 4].map((x) => td[x + 3 * k]); };
    const shown = list.map((g) => {
      const sides = [[t('Field'), g.field], [playerName(S.player), g.own, true]]; // order and colours of the reports
      const [box] = bars([[headOf(g), sides]]);
      box.append(el('div', { class: 'under' }, el('p', { class: 'note' }, spots(sides)), link(t('Open the table'), view(g.tab, 'field', {}), at(g), g.table.id)));
      return box;
    });
    return card(title, t('The largest differences that chance does not explain, one per report, without repeats. A difference is not yet a mistake.'), nick, shown,
      say(list.map((g) => t('{0} ({1} against {2})', inWords(g), pct(g.own), pct(g.field))).join('; ').replace(/^./, (c) => c.toUpperCase()) + '.'),
      links(go(t('Open sample hand'), () => sampleHand(list[0]))));
  }
  // sampleHand opens a hand behind a difference, with known cards if there is one.
  const sampleHand = (g) => openAt(view(g.tab, 'field', {}), g.table, g.row, g.own.hits ? g.col : null, 1, (s) => s.hole);
  // openAt opens the hands behind a cell, at the first one that is wanted.
  async function openAt(v, table, row, col, side, wanted) {
    apply(v);
    S.sub[S.tab] = table.id;
    S.loaded = false; // the table behind "Back to the report" is loaded there
    await openSpots({ table: table.id, row: row.key, col: col ? col.key : '' }, [table.title, row.label, col && col.label].filter(Boolean), side);
    const at = S.spots ? S.spots.spots.findIndex(wanted) : 0;
    if (at > 0) await select(at);
  }

  /* ---------- the empty frames ---------- */
  const NUMBERS = '.bar b, .bars .note, article > .note, .say';
  // empty turns a card with made-up numbers into its frame. why is a note, if there
  // will be no numbers.
  function empty(box, why) {
    if (why) box.querySelectorAll('.under, article > .note, .say').forEach((x) => x.remove());
    Loading.frame(box, NUMBERS, why);
    for (const x of box.querySelectorAll('.bars, .links')) x.inert = true;
    if (why) box.querySelector('.bars').before(Loading.note(why));
    return box;
  }
  const fake = (id) => { const r = DEFS.reports.find((x) => x.id === id); return [0, 1].map((side) => ({ tables: r.tables.map((tb) => Loading.table(tb, side)) })); };
  const flopFrame = (why) => empty(flopCard(fake('flop_cbet')), why), riverFrame = (why) => empty(riverCard(fake('river')[0]), why);
  function playerFrame(why) {
    if (!S.player) return playerCard(null);
    const list = [['flop_cbet', 'cbet', 'all', 'check'], ['preflop', 'spots', 'opener_vs_3bet', 'fold'], ['turn', 'delayed', 'all', '2']].map(([tab, id, row, col]) => {
      const [own, field] = fake(tab).map((r) => r.tables.find((x) => x.id === id)), at = own.data.findIndex((x) => x.key === row), k = own.cols.findIndex((x) => x.key === col);
      return { tab, table: own, row: own.data[at], col: own.cols[k], own: own.data[at].cells[k], field: field.data[at].cells[k] };
    });
    const box = playerCard(list);
    if (why) [...box.querySelectorAll('.bars')].slice(1).forEach((x) => x.remove());
    Loading.blank(...box.querySelectorAll('h3'), ...(S.draft ? [box.querySelector('h2')] : []));
    return empty(box, why);
  }

  /* ---------- the screen ---------- */
  let drawnFor = '', playerFor = '', run = 0, quick = null;
  // page is the whole screen without the numbers, which can be drawn at once.
  function page(n) {
    const f = S.meta.base.find((x) => x.key === 'speed'), kind = f.default !== 'all' ? f.default : { 0: 'regular', [n]: 'zoom' }[S.meta.zoom_hands] || 'all'; // the kinds of tables that are really there
    const pill = (text, href, more = '') => el('a', { href: S.draft ? '#start' : href, class: 'pill' + more }, text), slots = [flopFrame(), riverFrame(), playerFrame()];
    const title = el('h1', {}, [t('{0} hands', n >= 1e6 ? t('{0}M', (n / 1e6).toFixed(2)) : num(n)), t(f.options.find((o) => o.value === kind).label), t('{0} players', '3–6')].join(' · '));
    if (S.draft) Loading.blank(title);
    $('screen-start').replaceChildren(el('div', { class: 'top' }, title,
      el('p', { class: 'lead' }, t('Examples from the tables under Reports. Everything is computed on this computer, from your own hands.')),
      local(),
      el('div', { class: 'pills' }, [homeCompare === 'types' && pill(t('Compare regs and fish'), linkOf(view('flop_cbet', 'types', {}))), S.player && pill(t('Inspect {0}', playerName(S.player)), linkOf(view('flop_cbet', 'field', {})), ' inspect'), pill(t('Open full tables'), '#reports')])),
      el('div', { class: 'cards' }, slots),
      Loading.seen.teaser ? teaserFrame() : '',
      el('p', { class: 'note' }, t('These are only examples.') + ' ', el('a', { href: '#reports' }, t('See the full breakdown under Reports')), '.'),
      steps());
    return slots;
  }
  // putTeaser shows a hand below the cards. Without the river card, or without such
  // a hand, there is none: the card has the link to the table anyway.
  async function putTeaser(wanted) {
    const box = $('screen-start'), cards = box.querySelector('.cards'), frame = box.querySelector('.teaser'), job = Loading.begin('teaser', frame || cards);
    const s = wanted && await askHand({ signal: job.signal }).catch(() => null);
    if (!job.now() || !cards.isConnected) return;
    if (s && frame) frame.replaceWith(teaser(s));
    else if (s) box.querySelector(':scope > .note').before(teaser(s));
    else frame?.remove();
    Loading.remember({ teaser: !!s });
    job.end();
  }
  async function draw() {
    const box = $('screen-start'), n = S.meta.hands;
    if (S.draft) {
      if (Loading.seen.hands) page(Loading.seen.hands);
      Loading.begin('start', box);
      return;
    }
    if (drawnFor !== n + lang) {
      drawnFor = n + lang;
      playerFor = '';
      if (!n) {
        box.replaceChildren(welcome());
        return;
      }
      const slots = page(n), known = get('/api/labels');
      known.catch(() => {}); // the cards say it
      const again = () => { drawnFor = ''; guard(draw)(); };
      // made is a card, or {why} if it needs more hands, or null: other bet sizes in the settings.
      const make = async (ask, draw, frame) => {
        let rep, who;
        try {
          [rep, who] = await Promise.all([ask(), known]);
        } catch (e) {
          return frame(Loading.failure(e, again));
        }
        try { return draw(rep, who); } catch { return null; }
      };
      // The player card takes the most work: it waits, or all three would be late.
      const job = Loading.begin('examples', box.querySelector('.cards'));
      quick = Promise.all([make(askFlop, flopCard, flopFrame), make(askRiver, riverCard, riverFrame)]).then(async (made) => {
        const waiting = made.filter((x) => x && x.why), ready = made.filter((x) => x && !x.why);
        if (waiting.length) ready.push(await soFar(waiting).catch((e) => flopFrame(Loading.failure(e, again))));
        slots[1].remove();
        slots[0].replaceWith(...ready);
        job.end();
        return made[1] && !made[1].why;
      });
      quick.then(putTeaser);
    } else if (playerFor !== S.player + '|') { // another player
      const pill = box.querySelector('.inspect'), href = S.player && linkOf(view('flop_cbet', 'field', {}));
      if (pill && S.player) pill.replaceWith(el('a', { href, class: 'pill inspect' }, t('Inspect {0}', playerName(S.player))));
      else if (pill) pill.remove();
      else if (S.player) box.querySelector('.pills').lastChild.before(el('a', { href, class: 'pill inspect' }, t('Inspect {0}', playerName(S.player))));
    }
    if (!n || playerFor === S.player + '|') return;
    playerFor = S.player + '|';
    const mine = ++run, last = () => box.querySelector('.cards').lastElementChild, job = Loading.begin('start', last());
    // The card before stays until the new one is there.
    const put = (made) => {
      const typing = last().contains(document.activeElement);
      last().replaceWith(made);
      if (typing) made.querySelector('.nick :is(input, select)')?.focus({ preventScroll: true });
    };
    let made;
    try {
      if (S.player) await quick;
      made = playerCard(S.player ? await gaps({ signal: job.signal }) : null);
    } catch (e) {
      made = playerFrame(Loading.failure(e, () => { playerFor = ''; guard(draw)(); }));
    }
    if (mine !== run) return;
    put(made);
    job.end();
  }
  return { draw, arrived };
})();
