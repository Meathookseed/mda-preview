'use strict';
const $ = (id) => document.getElementById(id);
// el builds DOM nodes; text is never parsed as HTML, so nicknames are safe.
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'vars') for (const [n, x] of Object.entries(v)) e.style.setProperty(n, x);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
}

/* ---------- language ---------- */
// The code and the server speak English. For another language, the file
// <lang>.json maps each English text to its translation (ADR-21).
// boot.js has chosen the language (lang) and asked for its texts.
let words = {};
function lookup(s) {
  if (words[s] != null) return words[s];
  // Labels with numbers from the settings: "40–80 bb" is stored as "#–# bb".
  const found = [], w = words[s.replace(/\d+(\.\d+)?/g, (n) => { found.push(n); return '#'; })];
  if (found.length && w != null) return w.replaceAll('#', () => found.shift());
  const m = s.match(/^(.+) (\([^()]*\))$/); // "Top pair, good kicker (J+)"
  return m && words[m[1]] != null ? words[m[1]] + ' ' + m[2] : s;
}
// t translates a text and fills in {0}, {1}...
const t = (s, ...args) => lookup(s).replace(/\{(\d)\}/g, (_, i) => args[i]);
function loadTheme() {
  $('theme').value = theme();
  $('theme').onchange = (e) => { localStorage.setItem('theme', e.target.value); paint(); Desktop.theme(); };
  addEventListener('storage', (e) => { if (e.key === 'theme') { paint(); $('theme').value = theme(); } }); // another tab
}
async function loadLang() {
  $('lang').value = lang;
  $('lang').onchange = (e) => { localStorage.setItem('lang', e.target.value); S.stay = true; location.reload(); };
  if (lang === 'en') return;
  try {
    words = await texts;
  } finally {
    document.documentElement.classList.remove('untranslated');
  }
  document.title = t(document.title);
  const found = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (n) => (n.data.trim() && !n.parentNode.closest('script, #lang') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT));
  while (found.nextNode()) found.currentNode.data = found.currentNode.data.replace(/\S(.*\S)?/s, lookup);
  for (const a of ['title', 'aria-label']) for (const e of document.body.querySelectorAll(`[${a}]`)) e.setAttribute(a, t(e.getAttribute(a)));
}
const digits = (s) => (lang === 'ru' ? s.replaceAll(',', '\u00a0') : s); // 1 234.50 in Russian, 1,234.50 in English
const num = (n) => digits(n.toLocaleString('en-US'));
const cash = (c) => digits((c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const when = (s) => s.replace('T', ' ').slice(0, 16);

// changedMode: stream mode was switched somewhere else since this page was loaded.
// The page starts again, and nobody waits for the answer.
function changedMode(r) {
  const rev = r.headers.get('X-Stream-Mode');
  if (!rev || !S.stream.rev || rev === S.stream.rev && !S.switching) return false;
  if (!S.switching) Stream.restart();
  return true;
}
async function get(url, opt) {
  const r = await fetch(url, opt);
  if (url !== '/api/stream' && changedMode(r)) return new Promise(() => {});
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const post = (url, body) => get(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
function alertBox(e, again) {
  $('alert').hidden = !e;
  $('alert').textContent = e ? t(e.message || String(e)) : '';
  if (again) $('alert').append(' ', el('button', { onclick: again }, t('Try again')));
}
const guard = (f) => async (...a) => { try { alertBox(); return await f(...a); } catch (e) { alertBox(e); } };

const everybody = () => [{ label: 'all', period: 'all' }, { label: 'all', period: 'all' }];
// S.player is a nickname, or in stream mode a token that stands for one.
const S = { meta: null, base: {}, compare: '', player: localStorage.getItem('player') || '', sides: everybody(), tab: null, filters: {}, spots: null, sel: -1, hand: null, result: null, sub: {}, view: null, step: 0, key: -1, errOff: 0, stream: { enabled: false, visible: '' }, bb: localStorage.getItem('amounts') !== 'money',
  blind: localStorage.getItem('blind') === 'on', stats: localStorage.getItem('seatstats') !== 'off', revealed: false, peeked: new Set(), far: 0, prior: null, // see study.js
  list: null, note: null, draft: false }; // note: why a report has no numbers; draft: before the first answer

/* ---------- navigation ---------- */
// The address says what is on screen: #start, #hands, #ingest, or a report with
// its filters, see filter.js. #reports alone is the report looked at last.
function show() {
  if (S.stream.enabled) Stream.scrub(); // Back leads to addresses from before
  const [, name, link] = location.hash.match(/^#([^/]*)\/?(.*)$/) || [];
  const id = ['reports', 'hands', 'ingest'].includes(name) ? name : 'start';
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== 'screen-' + id;
  for (const a of $('nav').children) {
    a.classList.toggle('on', a.hash === '#' + id);
    if (a.hash === '#' + id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  alertBox();
  if (!S.meta) return null;
  shown = location.hash;
  if (id === 'start') guard(Start.draw)();
  if (id === 'reports') return showReport(link);
  if (id === 'ingest') guard(loadIngest)();
  if (id === 'hands') { $('nospots').hidden = !!S.list; $('review').hidden = !S.list; if (S.hand) drawStep(); } // the log scrolls only while visible
  return null;
}
let screen = '', shown = ''; // the part of the address before "/", and all of it
window.addEventListener('hashchange', () => {
  if (location.hash !== shown) show(); // a repeated event must not clear a message
  const now = location.hash.split('/')[0];
  if (now !== screen) scrollTo(0, 0); // going back to other filters stays in place
  screen = now;
});
const home = () => Object.fromEntries(S.meta.base.map((f) => [f.key, f.default]));
const tablesOf = (id) => S.meta.reports.find((r) => r.id === id).tables.map((x) => x.id);
const linkOf = (s, sub) => '#reports/' + Findings.withSub(Filters.hash(S.meta.reports, s, home()), tablesOf(s.report), sub);
const here = () => linkOf(selection(), S.sub[S.tab]);
// showReport opens what a link describes. Only a link to something else loads.
async function showReport(link) {
  if (S.draft) return loadReport();
  let problem = null;
  if (link) {
    try {
      const [filters, sub] = Findings.takeSub(S.meta.reports, link);
      const [s, ignored] = Filters.parse(S.meta.reports, [...S.meta.base, S.people], filters, home());
      S.sub[s.report] = sub || tablesOf(s.report)[0];
      if (linkOf(s) !== linkOf(selection())) { apply(s); S.loaded = false; }
      if (ignored.length) problem = t('Parts of this link do not apply here and were left out: {0}', ignored.join(', '));
    } catch (e) { problem = e; }
  }
  shown = here();
  history.replaceState(null, '', shown);
  const done = S.loaded ? again() : guard(loadReport)(); // not before it is looked at
  if (problem) alertBox(problem);
  await done;
}
// again shows what is loaded already, perhaps another table of it.
function again() {
  drawBar();
  Summary.redraw();
  if (S.result?.tab === S.tab) Start.arrived();
}
// changed is called after every choice: it is a new address, so Back undoes it.
function changed() {
  address();
  return loadReport();
}
function address() {
  shown = here();
  if (shown !== location.hash) history.pushState(null, '', shown);
}
// selection and apply are the way between the controls and filter.js.
function selection() {
  const [a, b] = S.sides, when = (s) => (s.period === 'own' ? `${s.from || ''}..${s.to || ''}` : s.period);
  const s = Filters.blank(report(), S.compare);
  Object.assign(s, S.base, { left: a.label, period: when(a), player: S.player }, S.compare === 'own' && { right: b.label }, s.period2 && { period2: when(b) });
  for (const [k, v] of Object.entries(S.filters[S.tab])) Filters.setValue(s, k, v);
  return s;
}
function apply(s) {
  const side = (label, p) => { const [from, to] = p.split('..'); return { label, ...(to == null ? { period: p } : { period: 'own', from, to }) }; };
  S.tab = s.report;
  S.compare = s.compare;
  S.base = { stake: s.stake, speed: s.speed, dealt: s.dealt };
  S.sides = [side(s.left, s.period), side(s.right || s.left, s.period2 || s.period)];
  if (s.player) { S.player = s.player; localStorage.setItem('player', s.player); }
  S.filters[S.tab] = Object.fromEntries(report().filters.map((f) => [f.key, Filters.valueOf(s, f.key)]));
  share(Filters.shared);
  drawBars();
}
// share gives the other reports the same opponent, matchup and pot, where they
// have such a choice.
let offered = () => true; // the preview has files for some combinations only
function share(keys) {
  for (const r of S.meta.reports) {
    if (r.id === S.tab) continue;
    const next = { ...S.filters[r.id] };
    for (const f of r.filters) if (keys.includes(f.key) && f.options.some((o) => o.value === S.filters[S.tab][f.key])) next[f.key] = S.filters[S.tab][f.key];
    fix(r, next);
    if (offered(r.id, next)) S.filters[r.id] = next;
  }
}
// fix takes back a choice that is not possible with the others.
function fix(r, vals) {
  const key = Filters.unmet(r, (k) => vals[k]);
  if (key) vals[key] = r.filters.find((f) => f.key === key).default;
}

/* ---------- reports ---------- */
// fillFilters gives every filter without a valid choice its default.
function fillFilters() {
  for (const f of S.meta.base) if (!f.options.some((o) => o.value === S.base[f.key])) S.base[f.key] = f.default;
  for (const r of S.meta.reports) {
    const old = S.filters[r.id] || {};
    S.filters[r.id] = Object.fromEntries(r.filters.map((f) => [f.key, f.options.some((o) => o.value === old[f.key]) ? old[f.key] : f.default]));
  }
}
// untouched: all filters of all tabs are at their defaults.
let homeCompare = ''; // what Reports opens with: regs and fish, once enough of them are known
const untouched = () => S.compare === homeCompare && (S.compare || S.sides[0].label === 'all') && S.sides[0].period === 'all' && S.meta.base.every((f) => S.base[f.key] === f.default)
  && S.meta.reports.every((r) => r.filters.every((f) => S.filters[r.id][f.key] === f.default));
// filtered: a filter that counts here differs from its default. Whom to compare is
// chosen beside the filters and is none.
const filtered = () => S.compare === 'own' || S.meta.base.some((f) => S.base[f.key] !== f.default) || report().filters.some((f) => S.filters[S.tab][f.key] !== f.default)
  || S.compare !== 'time' && S.sides[0].period !== 'all' || ['', 'time'].includes(S.compare) && S.sides[0].label !== 'all';
function resetFilters(kind = homeCompare) {
  Object.assign(S, { base: {}, filters: {}, compare: '', sides: everybody() });
  fillFilters();
  drawBars();
  setCompare(kind);
}
async function loadMeta(first) {
  const fresh = S.meta ? untouched() : !S.tab, [meta, known] = first || await Promise.all([get('/api/meta'), get('/api/labels')]);
  S.known = known;
  homeCompare = Math.min(known.reg, known.fish) < known.min ? '' : 'types';
  if (fresh) Object.assign(S, { compare: homeCompare, sides: homeCompare ? ['reg', 'fish'].map((label) => ({ label, period: 'all' })) : everybody() });
  adopt(meta);
  $('dbinfo').textContent = t('{0} hands stored', num(S.meta.hands));
  if (S.meta.trial_end) $('dbinfo').textContent += ' · ' + t('Trial version, days left: {0}', Math.max(0, Math.ceil((new Date(S.meta.trial_end) - Date.now()) / 864e5)));
  Loading.remember({ hands: S.meta.hands, compare: homeCompare });
}
// adopt takes over the definitions of the filters and reports.
function adopt(meta) {
  S.meta = meta;
  S.people = S.meta.base.find((f) => f.key === 'label');
  S.meta.base = S.meta.base.filter((f) => f !== S.people); // chosen per side
  fillFilters();
  if (!S.meta.reports.some((r) => r.id === S.tab)) S.tab = S.meta.reports[0].id;
  for (const s of S.sides) if (!S.people.options.some((o) => o.value === s.label)) s.label = 'all';
  drawBars();
}
// optionName: a word like "Any" can need another form beside another filter.
const optionName = (f, o) => words[`${f.label}: ${o.label}`] ?? t(o.label);
const groupName = (text) => el('span', { class: 'gname' }, text);
// filterBar draws the filters of a box. If they are there already only their options
// change, so the one in use keeps the focus. r is the report they belong to.
function filterBar(box, defs, r) {
  const values = () => (r ? S.filters[r.id] : S.base), vals = values();
  const options = (f) => f.options.filter((o) => !o.hidden || o.value === vals[f.key]).map((o) => {
    const possible = Filters.possible(o, (k) => vals[k]);
    return el('option', { value: o.value, selected: o.value === vals[f.key], disabled: !possible || !!r && !offered(r.id, { ...vals, [f.key]: o.value }), title: possible ? null : t('Only for single raised pots') }, optionName(f, o));
  });
  const name = (f) => r && f.key === 'opp' && Summary.opponent() || t(f.label);
  const same = [r && r.id, !!report().stats, ...defs.map((f) => f.key)].join();
  if (box.dataset.of === same) {
    box.querySelectorAll('label').forEach((l) => {
      const f = defs.find((x) => x.key === l.lastChild.dataset.key);
      l.firstChild.data = name(f);
      l.lastChild.replaceChildren(...options(f));
    });
    return;
  }
  const at = [...box.querySelectorAll('select')].indexOf(document.activeElement);
  const fields = defs.map((f) => el('label', {}, name(f), el('select', { 'data-key': f.key, onchange: (e) => {
    const v = values();
    v[f.key] = e.target.value;
    if (r) { fix(r, v); share([f.key]); filterBar(box, defs, r); }
    guard(changed)();
  } }, options(f))));
  // Every report but the Overview groups them; the order inside a group stays.
  const who = ['matchup', 'pos', 'raiser', 'opp'], some = (title, mine) => el('div', { class: 'group' }, groupName(title), fields.filter((_, i) => who.includes(defs[i].key) === mine));
  if (report().stats) box.replaceChildren(...fields);
  else if (r) box.replaceChildren(some(t('Matchup & opponent'), true), some(defs.some((f) => f.key === 'pot') ? t('Pot & board') : t('Stacks'), false));
  else box.replaceChildren(groupName(t('Stakes & tables')), ...fields);
  box.dataset.of = same;
  if (at >= 0) box.querySelectorAll('select')[at]?.focus();
}
function drawBars() {
  filterBar($('base'), S.meta.base);
  drawSides();
  const tabs = Summary.tabs();
  if (!$('tabs').firstChild) {
    $('tabs').append(...Object.keys(tabs).map((id) => el('button', {
      role: 'tab', 'data-id': id, title: tabs[id][1] ? t(S.meta.reports.find((r) => r.id === id).title) : null, onclick: () => { S.tab = id; S.view = null; drawBars(); guard(changed)(); },
    }, tabs[id][0])));
  }
  for (const b of $('tabs').children) b.setAttribute('aria-selected', String(b.dataset.id === S.tab));
  $('scope').textContent = tabs[S.tab][1];
  filterBar($('filters'), report().filters, report());
}
const report = () => S.meta.reports.find((r) => r.id === S.tab);
const params = (extra, side = 0) => new URLSearchParams({ report: S.tab, ...S.base, ...sideQuery(S.sides[side]), ...S.filters[S.tab], ...extra });

/* ---------- who and when, and comparing two of them ---------- */
// S.sides[0] is what a report shows. In a comparison it is the left column, the
// one to measure against, and S.sides[1] the right one.
const named = (s) => s.label === 'player' || s.label === 'field';
// periods counts back from the newest hand, so that old databases work too.
function periods() {
  const [y, m] = (S.meta.last_day || '2000-01-01').split('-').map(Number);
  const day = (yy, mm, dd) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10); // day 0 = the last one of the month before
  const q = Math.floor((m - 1) / 3), qy = q ? y : y - 1, pq = q || 4; // the quarter before that of the newest hand
  return {
    month: { name: day(y, m, 1).slice(0, 7), from: day(y, m, 1), to: day(y, m + 1, 0) },
    quarter: { name: `${qy} Q${pq}`, from: day(qy, pq * 3 - 2, 1), to: day(qy, pq * 3 + 1, 0) },
  };
}
function sideQuery(s) {
  if (S.stream.enabled) return { label: s.label, ...(named(s) && { player: S.player }), ...(s.period !== 'all' && { period: s.period }) }; // the server knows the dates
  const p = s.period === 'own' ? s : periods()[s.period] || {};
  return { label: s.label, ...(named(s) && { player: S.player }), ...(p.from && { from: p.from }), ...(p.to && { to: p.to }) };
}
const playerName = (name) => (S.stream.enabled ? Stream.label(name) : name);
const whoName = (s) => (s.label === 'player' ? playerName(S.player) : s.label === 'field' ? t('Field') : t(S.people.options.find((o) => o.value === s.label).label));
const whenName = (s) => (s.period === 'own' ? `${s.from || '…'} – ${s.to || '…'}` : s.period === 'all' ? t('All time') : S.stream.enabled || S.draft ? t(s.period === 'month' ? 'Latest month' : 'Quarter before') : periods()[s.period].name);
// sideName says only what differs between the two sides.
function sideName(s) {
  const [a, b] = S.sides, when = whenName(a) !== whenName(b);
  if (!when) return whoName(s);
  return whoName(a) === whoName(b) ? whenName(s) : whoName(s) + ', ' + whenName(s);
}
function setCompare(kind) {
  const last = { ...S.sides[S.compare ? 1 : 0] }; // the player or group under study
  if (S.compare === 'time') last.period = 'all'; // that choice set the month, not the user
  if (S.compare === 'types') last.label = 'all'; // regs and fish are not one group under study
  if (named(last) && !S.player) last.label = 'all'; // no nickname was entered
  S.compare = kind;
  if (kind === 'field') S.sides = [{ ...last, label: 'field' }, { ...last, label: 'player' }];
  if (kind === 'types') S.sides = [{ ...last, label: 'reg' }, { ...last, label: 'fish' }];
  if (kind === 'time') S.sides = [{ ...last, period: 'quarter' }, { ...last, period: 'month' }];
  if (kind === 'own') S.sides = [{ ...S.sides[0] }, { ...last }];
  if (!kind) S.sides = [{ ...last }, { ...last }];
  drawSides();
  guard(changed)();
}
function drawSides() {
  const change = () => { if (S.compare) S.compare = 'own'; drawSides(); guard(changed)(); };
  const p = periods(), sides = S.compare ? S.sides : S.sides.slice(0, 1);
  // What each list offers: [value, options, what a choice does]. S.sides is read
  // when something is chosen, because a comparison puts new ones there.
  const lists = sides.flatMap((s, i) => [
    [s.label, S.people.options.map((o) => [o.value, t(o.label)]), (v) => { S.sides[i].label = v; change(); }],
    [s.period, S.stream.enabled ? ['all', 'month', 'quarter'].map((period) => [period, whenName({ period })])
      : [['all', t('All time')], ['month', `${S.draft ? '….…' : p.month.name}, ${t('Latest month').toLowerCase()}`], ['quarter', `${S.draft ? '….…' : p.quarter.name}, ${t('Quarter before').toLowerCase()}`], ['own', t('Own dates')]],
    (v) => { if (v === 'own') Object.assign(S.sides[i], { from: '', to: '' }, periods()[S.sides[i].period]); S.sides[i].period = v; change(); }]]);
  // The buttons above say the same; beside tables they are enough. An own choice
  // begins with changing a column.
  if (report().stats) lists.unshift([S.compare, [['', t('No comparison')], ['types', t('Regs vs fish')], ['field', t('Player vs field')], ['time', t('Month vs quarter')], ['own', t('Own choice')]], setCompare]);
  const options = ([value, list]) => list.map(([v, l]) => el('option', { value: v, selected: v === value }, l));
  const box = $('who'), old = [...box.querySelectorAll('select')], same = [!!S.compare, !!report().stats, S.stream.enabled, ...sides.map((s) => s.period === 'own')].join();
  if (box.dataset.of === same) { // only the choices change, so the list in use keeps the focus
    old.forEach((x, i) => x.replaceChildren(...options(lists[i])));
    box.querySelectorAll('input').forEach((x) => { x.value = S.sides[x.dataset.side][x.dataset.end] || ''; });
  } else {
    const at = old.indexOf(document.activeElement);
    const selects = lists.map((x) => el('select', { onchange: (e) => x[2](e.target.value) }, options(x)));
    const compare = report().stats && el('label', {}, t('Compare'), selects.shift());
    const side = (s, i) => [
      el('label', {}, S.compare ? t(i ? 'Right column' : 'Left column') : t('Player acting'), selects[2 * i]),
      el('label', {}, t('Period'), selects[2 * i + 1]),
      ...(s.period === 'own' ? ['from', 'to'].map((k) => el('label', {}, t(k === 'from' ? 'From' : 'To'), el('input', { type: 'date', value: s[k], 'data-side': i, 'data-end': k,
        onchange: (e) => { S.sides[i][k] = e.target.value; if (S.compare && S.compare !== 'own') change(); else guard(changed)(); } }))) : [])];
    box.replaceChildren(...[!report().stats && groupName(t('Players & period')), compare,
      el('div', { class: 'pairs' }, sides.map((s, i) => el('div', { class: 'pair' + (S.compare ? ' boxed' : '') }, side(s, i))))].filter(Boolean));
    box.dataset.of = same;
    if (at >= 0) box.querySelectorAll('select')[at]?.focus();
  }
  // What a choice adds comes last, so everything before it stays in place.
  if (!$('nick').contains(document.activeElement) || !sides.some(named)) $('nick').replaceChildren(...(sides.some(named) ? [el('label', {}, t('Nickname') + ' ', nickBox(changed))] : []));
}
// nickBox suggests nicknames while typing. Only a complete one counts.
let nickTimer = 0;
function nickBox(done) {
  if (S.stream.enabled) return Stream.picker(done);
  const i = el('input', { type: 'text', list: 'nicks', value: S.player, autocomplete: 'off', spellcheck: 'false' });
  const use = () => {
    if (i.value.trim() === S.player) return;
    S.player = i.value.trim();
    localStorage.setItem('player', S.player);
    guard(done)();
  };
  i.addEventListener('change', use);
  suggest(i, use);
  return i;
}
// suggest fills the list of nicknames below a field. use gets one that was picked.
function suggest(i, use = () => {}) {
  i.addEventListener('input', () => {
    if ([...$('nicks').children].some((o) => o.value === i.value)) { use(); return; }
    clearTimeout(nickTimer);
    nickTimer = setTimeout(guard(async () => {
      const text = i.value.trim();
      const found = text.length > 1 ? await get('/api/players?' + new URLSearchParams({ text })) : [];
      if (text === i.value.trim()) $('nicks').replaceChildren(...found.map((n) => el('option', { value: n.name }, t('{0} hands', num(n.hands)))));
    }), 250);
  });
}

// drawBar shows the comparison, and what the filters in the drawer are set to.
const compares = () => [['types', t('Regs vs fish')], ['', t('All players')], ['field', t('Player vs field')], ['time', t('Month vs quarter')]];
function drawBar() {
  const chip = (text, changed) => el('span', { class: changed ? 'chip changed' : 'chip' }, text);
  const of = (list, v) => list.filter((f) => v[f.key] !== 'all' || f.key === 'matchup') // "all" says nothing
    .map((f) => chip(t(f.options.find((o) => o.value === v[f.key]).label), v[f.key] !== f.default));
  const [a, b] = S.sides, chips = [];
  if (!S.compare && a.label !== 'all' && whoName(a)) chips.push(chip(whoName(a), true));
  if (!S.compare && a.period !== 'all') chips.push(chip(whenName(a), true));
  // The buttons name the first two comparisons in full, the others need a word.
  if (S.compare === 'time' || S.compare === 'own') chips.push(chip((a.label !== 'all' && whoName(a) === whoName(b) ? whoName(a) + ': ' : '') + S.sides.map(sideName).join(' / '), true));
  const active = [...chips, ...of(report().filters, S.filters[S.tab]), ...of(S.meta.base, S.base)];
  $('active').replaceChildren(...(!report().stats ? [el('span', { class: 'calm' }, active.flatMap((c, i) => [i > 0 && ' · ', el('span', { class: c.classList.contains('changed') ? 'changed' : '' }, c.textContent)]))] : active));
  if (!$('switch').firstChild) $('switch').append(...compares().map(([k, l]) => el('button', { 'data-kind': k || 'none', onclick: () => (k ? setCompare(k) : resetFilters('')) }, l)));
  compares().forEach(([k], i) => $('switch').children[i].setAttribute('aria-pressed', String(S.compare === k && (!!k || a.label === 'all'))));
  $('drawer').hidden = localStorage.getItem('filters') !== 'open';
  $('toggle').textContent = t('Filters') + ($('drawer').hidden ? ' ▾' : ' ▴');
  $('toggle').setAttribute('aria-expanded', String(!$('drawer').hidden));
  $('reset').disabled = !filtered();
  $('rules').replaceChildren(...(report().about || []).map((x) => el('li', {}, t(x))));
  $('legend').textContent = report().stats ? t('Totals over all hands. To see hands behind a number, open one of the other tables.') + (S.compare ? ' ' + t('A coloured Δ has the colour of the group with the higher number. Grey: not significant.') : '') : !Summary.full() ? ''
    : S.compare ? t('Click any number to open its hands. Δ has the colour of the group with the higher number: a badge from {0} pp, coloured text if smaller. Grey: not significant.', Findings.STRONG_DELTA_PP) : t('Click any number to open its hands.');
}
$('toggle').onclick = () => { localStorage.setItem('filters', $('drawer').hidden ? 'open' : ''); drawBar(); };
$('reset').onclick = () => resetFilters();

// getSides loads what is on screen. Two groups over the same period come from one
// request, because the app counts them together in about the time of one.
async function getSides(opt) {
  if (!S.compare) return [await get('/api/report?' + params(), opt)];
  const [a, b] = S.sides.map(sideQuery);
  if (a.from === b.from && a.to === b.to && a.period === b.period) return get('/api/report?' + params({ ...(a.player || b.player ? { player: S.player } : {}), versus: b.label }), opt);
  return Promise.all([get('/api/report?' + params(), opt), get('/api/report?' + params({}, 1), opt)]);
}
// handsOf is 0 if a side has no hands. The hands of a report are counted without
// regard to who plays, so a group nobody belongs to is known from its players.
const handsOf = (r, side) => (r.stats ? r.stats.find((s) => s.key === 'hands').hits : S.known[S.sides[side].label] === 0 ? 0 : r.hands);
// drawResult shows the numbers of S.result, or why there are none: S.note.
function drawResult() {
  const x = S.result;
  if (x?.tab !== S.tab) { Loading.report(S.note); return; }
  Loading.put(x.r.stats ? drawStats(x.r, x.right, x.right && x.names) : Summary.draw(x));
}
// loadReport asks for the numbers of the open report (RPT-10). Numbers of the same
// report stay on the screen until then, otherwise its empty frame is there at once.
async function loadReport() {
  S.loaded = true;
  drawBar();
  const job = Loading.begin('report', $('tables'));
  // none: there is nothing to show, and why.
  const none = (note) => {
    $('context').textContent = ''; // the old numbers belong to other filters
    Object.assign(S, { result: null, note });
    drawResult();
    job.end();
  };
  if (!S.draft && !S.meta.hands) {
    none({ text: t('No hands yet.') });
    $('tables').replaceChildren(el('div', { class: 'empty' }, el('p', {}, t('No hands yet.')), el('a', { href: '#ingest' }, t('Import hands'))));
    return;
  }
  if (!S.player && (S.compare ? S.sides : S.sides.slice(0, 1)).some(named)) { none({ text: t('Enter the nickname of the player.') }); return; }
  S.note = null;
  Loading.blank($('context'));
  if (S.result?.tab !== S.tab || $('tables').querySelector(':scope > .skel')) drawResult();
  if (S.draft) return; // the first answers are on their way, then this runs again
  let r, right;
  try {
    [r, right] = await getSides({ signal: job.signal });
  } catch (e) {
    if (job.now()) none(Loading.failure(e, () => { $('tables').focus(); loadReport(); }));
    return;
  }
  if (!job.now()) return; // a newer request replaced this one
  const have = [r, right].map((x, i) => (x ? handsOf(x, i) : 0)), names = S.sides.map(sideName);
  if (!have[0] && !have[1]) {
    none({ text: S.compare === 'types' ? Summary.unknown(names.join(' / ')) : t('No hands match these filters.'), ...(!untouched() && { act: () => { $('tables').focus(); resetFilters(); }, label: t('Reset') }) });
    Start.arrived();
    return;
  }
  S.result = { tab: S.tab, r, right, names, have };
  const [a, b] = names, shown = have[0] ? r : right, out = shown.excluded.map((x) => t(x)).join(', ');
  $('context').textContent = have[0] && have[1]
    ? t('Numbers are percentages. Δ is {0} minus {1}: its colour is that of the group with the higher number, which does not mean better. A bold, coloured Δ is larger than chance alone would explain (95%); only cells with {2}+ spots on both sides are tested, the others stay grey and italic. Among this many cells about one in twenty is marked by chance; key findings pass a stricter test. Left out: {3}. {4} ms', b, a, S.meta.min_sample, out, Math.round(Math.max(r.ms, right.ms)))
    : t('{0} hands match. Left out: {1}. Italic "low" cells have under {2} spots. {3} ms', num(shown.hands), out, S.meta.min_sample, Math.round(shown.ms));
  drawResult();
  if (r.stats) Loading.remember({ months: new Set([shown.stats[0].first, shown.stats[0].last].filter(Boolean).map((d) => d.slice(0, 7))).size });
  job.end();
  if (have[0] && have[1]) Start.arrived();
}

// openCell lists the hands of a cell, titled in the page's language.
const openCell = (tb, row, col, side) => !Loading.busy($('tables')) && guard(() => openSpots({ table: tb.id, row: row.key, col: col ? col.key : '' }, [tb.title, row.label, col && col.label].filter(Boolean), side))();
const tableBox = (tb, head, rows, cls) => el('div', { 'data-table': tb.id }, el('h2', {}, t(tb.title)), el('p', { class: 'note' }, [tb.note, tb.raise_note].filter(Boolean).map((x) => t(x)).join(' ')),
  el('div', { class: 'scroll' }, el('table', { class: cls || '' }, el('thead', {}, head), el('tbody', {}, rows))));
const signed = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(1);
// narrow is a name for the small columns of a full table.
const narrow = (name) => (name === t('Regs') && words['Regs|narrow']) || name;
const noDelta = () => el('td', { class: 'delta' }, '–');
const { certain, apart } = Findings;
// minus says what a Δ subtracts from what.
const minus = (who) => `${who[1]} − ${who[0]}`;
// delta shows a difference in the colour of the group with the higher number
// (RPT-07): a badge if it is strong, text if it is certain but small. One that is
// 0.0 on screen has no direction and so no colour.
function delta(a, b, x, sure = certain(a, b)) {
  if (!a.total || !b.total) return noDelta();
  const tier = Findings.tier(x, sure, a.low || b.low), cls = { strong: 'more', mild: 'mild' }[tier];
  return el('td', { class: tier === 'weak' ? 'delta weak' : 'delta' }, cls ? el('span', { class: cls + (x > 0 ? ' second' : '') }, signed(x)) : signed(x));
}

// drawStats is the Overview (BR-20): one group, or two with their difference.
const statGroups = () => [[t('Result'), ['hands', 'players', 'bb100', 'rake', 'rake_equal', 'pot']], [t('Preflop'), ['vpip', 'pfr', 'gap', 'three_bet', 'fold_3bet']], [t('Postflop'), ['wtsd', 'wsd', 'wwsf', 'af']]];
// short writes large counts as 1.40M or 566.8k; the exact ones are in the hint.
const short = (n) => (n >= 1e6 ? t('{0}M', (n / 1e6).toFixed(2)) : n >= 1e5 ? t('{0}k', (n / 1e3).toFixed(0)) : num(n));
function drawStats(a, b, names) {
  // A group without hands has no numbers. The other one is shown alone.
  if (b && !(handsOf(a, 0) && handsOf(b, 1))) {
    const side = handsOf(a, 0) ? 0 : 1;
    return el('div', {}, el('p', { class: 'notice', role: 'status' }, Summary.lonely(names, side)), drawStats(side ? b : a));
  }
  const brief = (n) => (b && n >= 1e4 && n < 1e6 ? t('{0}k', (n / 1e3).toFixed(0)) : short(n)); // two groups have less room
  const left = a.stats, right = b && b.stats, find = (list, key) => list.find((s) => s.key === key);
  const digitsOf = (s) => (s.kind === 'ratio' ? 2 : 1);
  const value = (s) => (s.value == null ? '–' : s.kind === 'count' || s.kind === 'who' ? num(s.value) : s.kind === 'pct' ? s.value.toFixed(1) + '%' : s.kind === 'bb100' ? signed(s.value) : s.value.toFixed(digitsOf(s)));
  const size = (s, n) => (s.value == null ? '' : s.kind === 'bb100' ? (s.margin ? '± ' + s.margin.toFixed(1) : '') : s.kind === 'pct' || s.kind === 'ratio' ? `${n(s.hits)} / ${n(s.total)}` : s.kind === 'count' && s.hits !== s.total ? t('{0} player-hands', n(s.total)) : '');
  const hint = (s) => [s.low && t('Small sample'), right && s.kind === 'count' && s.hits !== s.total && t('{0} hands', num(s.hits)), size(s, num)].filter(Boolean).join(': ') || null;
  // The months of the hands: once under the name, or per group if they differ.
  const month = (d) => new Date(d).toLocaleDateString(lang, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const span = (s) => (s.first ? [...new Set([month(s.first), month(s.last)])].join(' – ') : '');
  const spans = [...new Set([a, b].filter(Boolean).map((x) => span(find(x.stats, 'hands'))).filter(Boolean))];
  const kinds = (s) => s.labels && el('small', { class: 'wrap kinds' }, S.people.options.filter((o) => s.labels[o.value]).map((o) => el('span', {}, `${t(o.label)}: ${num(s.labels[o.value])}`)));
  const cell = (s) => el('td', { class: s.low ? 'low' : '', title: hint(s) }, el('b', {}, right && s.kind === 'count' ? short(s.value) : value(s)), !(right && s.kind === 'count') && size(s, brief) && el('small', { class: { bb100: 'margin', count: 'wrap' }[s.kind] }, size(s, brief)),
    s.kind === 'count' && spans.length > 1 && el('small', { class: 'wrap' }, span(s)), !right && kinds(s));
  const gap = (x, y) => {
    if (['count', 'who'].includes(x.kind) || x.value == null || y.value == null) return '';
    const d = +y.value.toFixed(digitsOf(x)) - +x.value.toFixed(digitsOf(x)), weak = x.low || y.low;
    // AF is compared as the share of bets and raises: a / (a + calls).
    const share = (s) => ({ hits: s.hits, total: s.hits + s.total, deff: s.deff });
    const sure = x.kind === 'pct' ? certain(x, y) : x.kind === 'bb100' ? x.margin && y.margin && Math.abs(d) > Math.hypot(x.margin, y.margin) : x.kind === 'ratio' && certain(share(x), share(y));
    // The badge of the findings (RPT-07): the colour of the group with the higher number.
    return el('span', { class: weak ? 'delta weak' : sure && d ? 'more' + (d > 0 ? ' second' : '') : 'delta', title: minus(names) }, x.kind === 'ratio' ? (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d).toFixed(2) : signed(d));
  };
  // "WTSD (went to showdown)" becomes a name with an explanation below.
  const split = (s) => { const [, x, y, z] = t(s.label).match(/^(.+?)(?: \((.+)\)|, (.+))?$/); return [x, y || z]; };
  const name = (s) => { const [x, y] = split(s), more = s.kind === 'count' && spans.length === 1 ? spans[0] : y; return el('th', { scope: 'row' }, x, more && el('small', {}, more)); };
  const heads = (as = (n) => n) => names.map((n, i) => el('th', { class: i ? 'name group second' : 'name group', title: n, 'aria-label': n }, as(n)));
  const card = ([title, keys]) => el('article', {}, el('h2', {}, title), el('table', { class: names ? 'cmp stats two' : 'cmp stats' },
    names && el('thead', {}, el('tr', {}, el('th', {}), heads(), el('th', {}, 'Δ'))),
    el('tbody', {}, keys.map((k) => [find(left, k), right && find(right, k)]).filter(([x]) => x.key !== 'players' || right || x.hits > 1)
      .map(([x, y]) => el('tr', {}, name(x), cell(x), y && cell(y), y && el('td', {}, gap(x, y)))))));
  return el('div', { class: 'cards overview' }, statGroups().map(card), bySeat());

  // bySeat repeats the main numbers for every position. A filter can leave one.
  function bySeat() {
    const rows = S.meta.reports[0].filters[0].options.map((o) => [a, b].map((x) => x && (x.seats || []).find((s) => s.key === o.value))).filter(([x, y]) => x || y);
    if (rows.length < 2) return null;
    const keys = (rows[0][0] || rows[0][1]).stats.map((s) => s.key), wide = (k) => (names ? (k === 'hands' ? 2 : 3) : 1);
    // Who acts first can only re-raise after a limp, which is no 3-bet (BR-20).
    const why = (s) => (s && s.key === 'three_bet' && !s.total ? t('Who acts first has no 3-bet: a re-raise there follows a limp.') : s && hint(s));
    const one = (s, first) => el('td', { class: (first ? 'first' : '') + (s && s.low ? ' low' : ''), title: why(s) }, !s ? '–' : s.kind === 'count' && names ? short(s.value) : value(s));
    return el('article', { class: names ? 'seats two' : 'seats' }, el('h2', {}, t('By position')), el('div', { class: 'scroll' }, el('table', { class: 'cmp' }, el('thead', {},
      el('tr', {}, el('th', { rowspan: names ? 2 : 1 }), keys.map((k) => el('th', { colspan: wide(k), class: names ? 'first' : '' }, split(find(left, k))[0]))),
      names && el('tr', {}, keys.map((k) => { const [x, y] = heads(narrow); x.classList.add('first'); return [x, y, k !== 'hands' && el('th', {}, 'Δ')]; }).flat())),
    el('tbody', {}, rows.map(([x, y]) => el('tr', {}, el('th', { scope: 'row' }, t((x || y).label)), keys.map((k) => {
      const [p, q] = [x, y].map((r) => r && find(r.stats, k));
      return names ? [one(p, true), one(q), k !== 'hands' && el('td', {}, p && q && gap(p, q))] : one(p);
    }).flat()))))));
  }
}
// drawCompare puts two results of one table side by side. Δ is the difference of
// the numbers on screen, so it can be checked by eye. Only strong ones are filled.
function drawCompare(ta, tb, names) {
  const fold = ta.cols.findIndex((c) => c.key === 'fold');
  const cell = (c, row, col, side) => el('td', { class: 'cell' + (side ? '' : ' first') + (c.low ? ' low' : '') },
    el('button', { disabled: !c.hits, vars: { '--w': c.low ? 0 : (c.pct / 100 * 0.4).toFixed(3) }, title: t('{0} of {1}', num(c.hits), num(c.total)), 'aria-label': t('{0}, {1}: {2}%, {3} of {4}', names[side] + ', ' + t(row.label), t(col.label), c.pct.toFixed(1), c.hits, c.total),
      onclick: () => openCell(ta, row, col, side) }, c.total ? c.pct.toFixed(1) : '–', c.total !== row.total && el('small', {}, '/ ' + num(c.total))));
  const diff = (x, y) => +y.toFixed(1) - +x.toFixed(1);
  const both = () => names.map((n, i) => el('th', { class: i ? 'name group second' : 'name group first', title: n, 'aria-label': n }, narrow(n)));
  const sign = (c) => el('th', { class: c?.derived ? 'sumend' : '', title: minus(names) }, 'Δ'); // sumend: a sum of the next columns ends here
  const head = [
    el('tr', {}, el('th', { rowspan: 2 }, ''), el('th', { colspan: 2 }, t('Spots')), ta.cols.map((c) => el('th', { colspan: 3, class: c.derived ? 'first sumend' : 'first' }, t(c.label))), ta.break_even && el('th', { colspan: 3, class: 'first' }, t('Fold − BE'))),
    el('tr', {}, both(), ta.cols.map((c) => [...both(), sign(c)]).flat(), ta.break_even && [...both(), sign()])];
  const rows = ta.data.map((a, i) => {
    const b = tb.data[i], be = [a, b].map((r) => (r.break_even == null || !r.cells[fold].total ? null : r.cells[fold].pct - r.break_even));
    const spots = (r, side) => el('td', { class: 'cell' + (side ? '' : ' first') + (r.low ? ' low' : '') }, el('button', { disabled: !r.total, onclick: () => openCell(ta, r, null, side) }, num(r.total)));
    return el('tr', { class: a.key === 'all' ? 'total' : '' }, el('th', { scope: 'row' }, t(a.label)), spots(a, 0), spots(b, 1),
      a.cells.map((c, k) => {
        const d = delta(c, b.cells[k], diff(c.pct, b.cells[k].pct));
        if (ta.cols[k].derived) d.classList.add('sumend');
        return [cell(c, a, ta.cols[k], 0), cell(b.cells[k], b, ta.cols[k], 1), d];
      }).flat(),
      ta.break_even && [...be.map((x, side) => el('td', { class: side ? '' : 'first' }, x == null ? '–' : signed(x))),
        be.includes(null) ? el('td', { class: 'delta' }, '–') : delta(a.cells[fold], b.cells[fold], diff(...be), apart(...be, a.edge_margin, b.edge_margin))]);
  });
  return tableBox(ta, head, rows, 'cmp');
}
function drawTable(tb, side = 0) {
  const open = (row, col) => openCell(tb, row, col, side);
  const head = el('tr', {}, el('th', {}, ''), el('th', {}, t('Spots')), el('th', { class: 'long', title: t('Spots per 1,000 matching hands, whoever played them') }, t('Per 1,000 hands of all players')),
    tb.cols.map((c) => el('th', { class: c.derived ? 'derived' : '' }, t(c.label))),
    tb.break_even && el('th', { title: t('b / (pot − rake + b), averaged over the exact sizes faced') }, t('Break-even fold')),
    tb.break_even && el('th', { title: t('Fold minus break-even, in percentage points. ± is the 95% margin of error. Above zero by more than that, a pure bluff profits.') }, t('Fold − BE')));
  const edge = (r) => {
    const f = r.cells[tb.cols.findIndex((c) => c.key === 'fold')];
    if (r.break_even == null || !f?.total) return '–';
    const x = f.pct - r.break_even;
    const sure = Findings.beyond(x, r.edge_margin) && !r.low;
    return [el('b', { class: sure ? 'sure' : '' }, signed(x)), r.edge_margin > 0 && el('small', {}, '± ' + r.edge_margin.toFixed(1)),
      r.key === 'all' && el('small', { class: 'mixed', title: t('All sizes are mixed here and every spot counts the same, so near zero the profit in money can have the other sign. Check the sizes one by one.') }, t('mixed sizes'))]; // BR-14
  };
  const rows = tb.data.map((r) => el('tr', { class: (r.low ? 'low ' : '') + (r.key === 'all' ? 'total' : '') },
    el('th', { scope: 'row' }, t(r.label)),
    el('td', { class: 'cell' }, el('button', { disabled: !r.total, onclick: () => open(r) }, num(r.total))),
    el('td', {}, r.per_1k.toFixed(r.per_1k < 10 ? 2 : 1)),
    r.cells.map((c, i) => el('td', { class: 'cell' + (tb.cols[i].derived ? ' derived' : '') + (c.low && c.total && !r.low ? ' low' : '') },
      el('button', { disabled: !c.hits, vars: { '--w': c.low ? 0 : (c.pct / 100 * 0.45).toFixed(3) }, title: c.low ? t('Small sample: {0} spots', c.total) : null,
        'aria-label': t('{0}, {1}: {2}%, {3} of {4}', t(r.label), t(tb.cols[i].label), c.pct.toFixed(1), c.hits, c.total), onclick: () => open(r, tb.cols[i]) },
      el('b', {}, c.total ? c.pct.toFixed(1) + '%' : '–'), el('small', {}, `${num(c.hits)} / ${num(c.total)}`)))),
    tb.break_even && el('td', {}, el('span', { class: 'be' }, r.break_even == null ? '–' : r.break_even.toFixed(1) + '%')),
    tb.break_even && el('td', {}, el('span', { class: 'be' }, edge(r)))));
  return tableBox(tb, head, rows);
}

/* ---------- hand list ---------- */
// filterParts are the arguments of t for each filter in use. @player and @when
// are filled in when the list is drawn, because stream mode has other words for them.
function filterParts(side) {
  const s = S.sides[side], parts = [[report().title]];
  for (const [defs, vals] of [[S.meta.base, S.base], [report().filters, S.filters[S.tab]]]) {
    for (const f of defs) if (vals[f.key] !== 'all') parts.push([f.options.find((o) => o.value === vals[f.key]).label]);
  }
  if (s.label === 'player') parts.push(['{0}', '@player']);
  else if (s.label === 'field') parts.push(['all but {0}', '@player']);
  else if (s.label !== 'all') parts.push([S.people.options.find((o) => o.value === s.label).label]);
  if (s.period !== 'all') parts.push(['{0}', '@when']);
  return parts;
}
function drawListHead() {
  // A blind review must not name the hands that the list was opened for. The address
  // of the report names them too.
  const veil = (i) => S.blind && i === S.list.outcome;
  $('backlink').href = S.list.title.some((_, i) => veil(i)) ? '#reports' : S.list.link;
  $('spottitle').replaceChildren(...S.list.title.flatMap((x, i) => [i ? ' · ' : '', veil(i) ? el('span', { class: 'veil' }, t('Filter hidden')) : t(x)]));
  $('spotfilters').textContent = S.list.filters.map(([s, x]) => t(s, x === '@player' ? playerName(S.list.player) : x === '@when' ? whenName(S.list.when) : x)).join(', ');
}
async function openSpots(cell, title, side) {
  // Freeze the filters: changing a report later must not change this list.
  S.query = params(cell, side);
  const tb = report().tables.find((x) => x.id === cell.table);
  S.list = { title, outcome: tb?.outcome && cell.col ? title.length - 1 : -1, filters: filterParts(side), link: here(), player: S.player, when: { ...S.sides[side] } };
  S.spots = S.hand = null; // another list: its frame is shown until the hands are there
  drawListHead();
  location.hash = '#hands';
  show(); // scrolling to the selected hand only works on a visible screen
  await page(0);
}
// spotRow is one decision in the list.
const spotRow = (s, i) => el('button', { onclick: () => guard(select)(i) },
  el('span', {}, `${s.position.replace('_', '/')} ${s.player}`),
  el('span', {}, t(s.action) + (s.size_pct != null ? ` ${Math.round(s.size_pct)}%` : '') + (s.action !== 'bet' && s.size_pct == null && s.facing_pct != null ? ' ' + t('vs {0}%', Math.round(s.facing_pct)) : '')),
  el('span', { class: 'sub' }, Blind.row(s) ? backs(t('Hidden in Blind review')) : s.hole_source === 'summary' ? el('span', { class: 'hole found', title: t('from SUMMARY') }, cards(s.hole)) : s.hole ? cards(s.hole) : backs(), ' ', s.dealt === 2 && el('span', { class: 'badge' }, t('heads-up')), s.hole_source === 'summary' && !Blind.row(s) && el('span', { class: 'badge src', title: t('from SUMMARY') }, 'SUMMARY')),
  el('span', { class: 'sub' }, `${money(s.sb, s.currency)}/${money(s.bb, s.currency)}, ${when(s.played_at)}`),
  s.strength && !Blind.row(s) && el('span', { class: 'sub last' }, t('Final hand: {0}', t(s.strength))));
async function page(offset, pick) {
  const job = Loading.begin('spots', $('spots'));
  Loading.begin('hand', $('replay')).end(); // a hand of the list before is not wanted any more
  $('nospots').hidden = true;
  $('review').hidden = false;
  if (!S.spots) Loading.list();
  if (!S.hand) Loading.hand();
  // none: the list has no hands to show, and why.
  const none = (note) => {
    S.spots = S.hand = null;
    Loading.list(note);
    Loading.hand({ text: t('No hand is open.') });
    job.end();
  };
  const q = new URLSearchParams(S.query);
  q.set('offset', offset);
  let p;
  try {
    p = await get('/api/spots?' + q, { signal: job.signal });
  } catch (e) {
    if (job.now()) none(Loading.failure(e, () => guard(page)(offset, pick)));
    return;
  }
  if (!job.now()) return; // a newer list replaced this one
  S.query = q;
  if (!p.spots.length) { none({ text: t('No hands') }); return; }
  S.spots = p;
  $('spots').replaceChildren(...p.spots.map(spotRow));
  $('spots').scrollTop = 0;
  $('pinfo').textContent = t('{0}–{1} of {2}', num(p.offset + 1), num(p.offset + p.spots.length), num(p.total));
  $('export').disabled = false;
  $('pprev').disabled = !p.offset;
  $('pnext').disabled = p.offset + p.spots.length >= p.total;
  job.end();
  await select(pick === 'last' ? p.spots.length - 1 : Math.min(pick || 0, p.spots.length - 1));
}
async function select(i) {
  const s = S.spots.spots[i], job = Loading.begin('hand', $('replay'));
  Blind.close();
  S.sel = i;
  [...$('spots').children].forEach((b, k) => { b.classList.toggle('on', k === i); if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  $('spots').children[i].scrollIntoView({ block: 'nearest' });
  if (!S.hand) Loading.hand();
  let h;
  try {
    h = await get('/api/hand?id=' + encodeURIComponent(s.hand_id), { signal: job.signal });
  } catch (e) {
    if (!job.now()) return;
    S.hand = null; // not the hand before it
    Loading.hand(Loading.failure(e, () => guard(select)(i)));
    job.end();
    return;
  }
  if (!job.now()) return;
  S.hand = h;
  S.key = Math.max(0, h.steps.findIndex((x) => x.seq === s.seq));
  S.step = S.far = S.key;
  $('replay').classList.remove('skel', 'noted');
  $('log').inert = $('raw').inert = $('strip').inert = false;
  Blind.drawButtons();
  drawHand();
  job.end();
  Seats.load();
}
const moveHand = async (d) => {
  if (!S.spots) return;
  const i = S.sel + d, p = S.spots;
  if (i >= 0 && i < p.spots.length) await select(i);
  else if (d > 0 && !$('pnext').disabled) await page(p.offset + p.limit);
  else if (d < 0 && p.offset) await page(p.offset - p.limit, 'last');
};

Export.init();
$('backlink').onclick = (e) => { if ($('backlink').hash !== S.list.link && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); location.hash = S.list.link; } };
$('pprev').onclick = () => guard(page)(S.spots.offset - S.spots.limit);
$('pnext').onclick = () => guard(page)(S.spots.offset + S.spots.limit);

/* ---------- import and errors ---------- */
let timer = 0, wasRunning = false, sending = null; // sending: files on their way to the app
async function loadIngest() {
  if (S.draft ? localStorage.getItem('veiled') : S.stream.enabled) { // file names, paths and error texts; the server refuses them too
    $('importbody').hidden = true;
    for (const id of ['runs', 'errors']) $(id).replaceChildren(); // the frame of a page that did not know it yet
    $('importhidden').hidden = false;
    return;
  }
  $('importbody').hidden = false;
  $('importhidden').hidden = true;
  if (!$('runs').firstChild) {
    Loading.rows($('runs'), runsTable, [16, 24, 9, -5, -7, -7, -4, -4, -4, -5], Loading.seen.runs);
    Loading.rows($('errors'), errorsTable, [6, 20, 30, 12, 24, -4, 4], Loading.seen.errors);
    for (const id of ['erun', 'ereason']) if (!$(id).firstChild) $(id).append(el('option', { value: '' }, t('Loading…')));
  }
  if (S.draft) return;
  await Promise.all([poll(), loadRuns(), loadErrors(0)]);
}
function busy(on) {
  for (const id of ['go', 'pickfiles', 'pickfolder', 'clear']) $(id).disabled = on;
  $('cancel').hidden = !on;
}
async function poll() {
  clearTimeout(timer);
  if (sending) return; // the progress bar shows the copying
  const s = await get('/api/ingest');
  busy(s.running);
  $('progress').hidden = !s.run;
  if (s.run) {
    const r = s.run;
    $('pbar').max = r.files_total || 1;
    $('pbar').value = r.files_done;
    $('ptext').textContent = t('Import {0}. Files: {1} of {2}. Hands: {3} (new {4}, duplicate {5}, unsupported {6}, failed {7}), {8} per second', t(r.status),
      num(r.files_done), num(r.files_total), num(r.hands_seen), num(r.hands_ok), num(r.hands_dup), num(r.hands_unsupported), num(r.hands_err), num(Math.round(s.rate))) + (s.error ? '. ' + s.error : '');
  }
  if (s.running) timer = setTimeout(guard(poll), 700);
  else if (wasRunning) {
    await loadMeta();
    await Promise.all([loadRuns(), loadErrors(0), loadReport()]);
  }
  wasRunning = s.running;
}
async function startImport(what) {
  await post('/api/ingest', what);
  wasRunning = true;
  await poll();
  await loadRuns();
}
$('importform').onsubmit = (e) => { e.preventDefault(); guard(startImport)({ path: $('path').value }); };

// A page gets the content of the chosen files but never their path, so they are
// sent to the app, a few at a time, and imported from there.
async function sendFiles(input) {
  const all = [...input.files], files = all.filter((f) => /\.txt$/i.test(f.name));
  input.value = ''; // choosing the same files again must work
  if (!all.length) return;
  if (!files.length) throw new Error('there are no .txt files in this selection');
  const path = (f) => f.webkitRelativePath || f.name;
  const name = files[0].webkitRelativePath ? path(files[0]).split('/')[0] : files[0].name + (files.length > 1 ? ` + ${files.length - 1}` : '');
  const stop = sending = new AbortController();
  let id = '', next = 0, done = 0;
  const show = () => {
    $('pbar').max = files.length;
    $('pbar').value = done;
    $('ptext').textContent = t('Reading the chosen files: {0} of {1}', num(done), num(files.length));
  };
  const worker = async () => {
    while (next < files.length) {
      const f = files[next++];
      await get('/api/upload?' + new URLSearchParams({ id, path: path(f) }), { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: f, signal: stop.signal });
      done++;
      show();
    }
  };
  busy(true);
  $('lang').disabled = true; // changing it reloads the page
  $('progress').hidden = false;
  show();
  try {
    id = (await post('/api/upload')).id;
    await Promise.all([1, 2, 3, 4].map(worker));
    sending = null;
    await startImport({ upload: id, name });
  } catch (e) {
    const cancelled = stop.signal.aborted;
    stop.abort(); // the other workers
    sending = null;
    if (id) await get('/api/upload?id=' + id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } }).catch(() => {});
    await poll();
    if (!cancelled) throw e;
  } finally {
    $('lang').disabled = false;
  }
}
// chooseImport is what the two buttons do in the desktop app, which knows the paths.
async function chooseImport(e) {
  busy(true);
  $('cancel').hidden = true; // nothing to cancel while the dialog is open
  try {
    wasRunning = await Desktop.choose(e.currentTarget.id === 'pickfolder');
  } finally {
    await poll();
  }
  await loadRuns();
}
for (const [button, input] of [['pickfiles', 'files'], ['pickfolder', 'folder']]) {
  $(button).onclick = Desktop.on ? guard(chooseImport) : () => $(input).click();
  $(input).onchange = () => guard(sendFiles)($(input));
}
$('cancel').onclick = guard(async () => { if (sending) { sending.abort(); return; } $('cancel').disabled = true; try { await post('/api/ingest/cancel'); } finally { $('cancel').disabled = false; } });

$('clear').onclick = guard(async () => {
  await loadMeta(); // the number in the question must be right
  if (!await Desktop.ask(t('Delete all data? Hands in the database: {0}. This cannot be undone. To see them again you have to import the files again.', num(S.meta.hands)))) return;
  busy(true);
  $('cancel').hidden = true;
  try {
    await post('/api/clear');
    Loading.begin('report', $('tables')).end(); // one still on its way shows deleted hands
    S.result = S.spots = S.hand = S.list = null;
    $('ereason').value = '';
  } finally {
    await poll(); // enables the buttons again
  }
  await loadMeta();
  await Promise.all([loadRuns(), loadErrors(0), loadReport()]);
});

const td = (v, n) => el('td', { class: n ? 'num' : '', title: n ? null : v }, v);
const runsTable = (rows) => el('table', { class: 'left' },
  el('thead', {}, el('tr', {}, [t('Started (UTC)'), t('Source'), t('Status')].map((h) => el('th', {}, h)), [t('Files'), t('Hands'), t('New'), t('Duplicate'), t('Unsupported'), t('Failed'), t('Time')].map((h) => el('th', { class: 'num' }, h)))),
  el('tbody', {}, rows));
const errorsTable = (rows) => el('table', { class: 'left' },
  el('thead', {}, el('tr', {}, [t('Type'), t('Reason'), t('Detail'), t('Hand'), t('File'), t('Line'), t('Text')].map((h) => el('th', {}, h)))),
  el('tbody', {}, rows));
async function loadRuns() {
  const job = Loading.begin('runs', $('runs'));
  let runs;
  try {
    runs = await get('/api/runs', { signal: job.signal });
  } catch (e) {
    if (job.now()) Loading.rows($('runs'), runsTable, [], 0, Loading.failure(e, guard(loadRuns)));
    if (!$('erun').value) $('erun').replaceChildren(el('option', { value: '' }, t('All imports')));
    job.end();
    return;
  }
  if (!job.now()) return;
  $('runs').replaceChildren(runs.length ? runsTable(runs.map((r) => el('tr', {}, td(when(r.started)), td(r.path), td(t(r.status) + (r.message ? ': ' + r.message : '')),
    td(`${num(r.files_done)} / ${num(r.files_total)}`, 1), [r.hands_seen, r.hands_ok, r.hands_dup, r.hands_unsupported, r.hands_err].map((x) => td(num(x), 1)),
    td(r.finished ? ((new Date(r.finished) - new Date(r.started)) / 1000).toFixed(1) + ' ' + t('s') : '–', 1)))) : el('p', { class: 'note' }, t('No imports yet.')));
  Loading.remember({ runs: Math.min(runs.length, 20) });
  const cur = $('erun').value;
  $('erun').replaceChildren(el('option', { value: '' }, t('All imports')), ...runs.map((r) => el('option', { value: r.id, selected: r.id === cur }, when(r.started) + ', ' + r.path)));
  job.end();
}
async function loadErrors(offset) {
  const job = Loading.begin('errors', $('errors'));
  const [category, reason] = ($('ereason').value || '|').split('|');
  let p;
  try {
    p = await get('/api/errors?' + new URLSearchParams({ run: $('erun').value, category, reason, text: $('etext').value.trim(), offset }), { signal: job.signal });
  } catch (e) {
    if (job.now()) Loading.rows($('errors'), errorsTable, [], 0, Loading.failure(e, () => guard(loadErrors)(offset)));
    if (!$('ereason').value) $('ereason').replaceChildren(el('option', { value: '' }, t('All reasons')));
    job.end();
    return;
  }
  if (!job.now()) return;
  S.errOff = offset;
  const cur = $('ereason').value;
  $('ereason').replaceChildren(el('option', { value: '' }, t('All reasons')), ...p.reasons.map((r) => {
    const v = r.category + '|' + r.reason;
    return el('option', { value: v, selected: v === cur }, `${t(r.reason.replaceAll('_', ' '))} (${num(r.count)})`);
  }));
  if (p.rows.length) {
    $('errors').replaceChildren(errorsTable(p.rows.map((r) => el('tr', {}, td(t(r.category)), td(t(r.reason.replaceAll('_', ' '))), td(r.detail), td(r.hand_id.split(':')[1] || '–'), td(r.file), td(r.line || '–', 1),
      el('td', {}, r.snippet ? el('details', {}, el('summary', {}, t('Show')), el('pre', {}, r.snippet)) : '–')))));
  } else Loading.rows($('errors'), errorsTable, [], 0, { text: t('Nothing skipped or failed for this selection.') });
  if (!offset) Loading.remember({ errors: Math.min(p.rows.length, 20) });
  $('einfo').textContent = p.total ? t('{0}–{1} of {2}', num(offset + 1), num(offset + p.rows.length), num(p.total)) : '';
  $('eprev').disabled = !offset;
  $('enext').disabled = offset + p.rows.length >= p.total;
  job.end();
}
$('erun').onchange = () => { $('ereason').value = ''; guard(loadErrors)(0); };
$('ereason').onchange = () => guard(loadErrors)(0);
let typing = 0;
$('etext').oninput = () => { clearTimeout(typing); typing = setTimeout(() => guard(loadErrors)(0), 300); };
$('eprev').onclick = () => guard(loadErrors)(Math.max(0, S.errOff - 100));
$('enext').onclick = () => guard(loadErrors)(S.errOff + 100);

/* ---------- state across a reload ---------- */
// Changing the language reloads the page. What was chosen and which hand is open
// is kept for this tab, in untranslated form.
const stateForm = 3; // raise it when the kept form changes: an older one is ignored
const errorFilters = ['erun', 'ereason', 'etext'];
window.addEventListener('pagehide', () => { if (S.meta && !S.draft && !S.leaving) keepState(); }); // a draft has nothing of its own
function keepState() {
  const { base, tab, filters, compare, sides } = S;
  sessionStorage.setItem('state', JSON.stringify({
    form: stateForm, stream: S.stream.rev, base, tab, filters, compare, sides, scroll: scrollY, raw: $('rawbox').open, path: $('path').value,
    errors: errorFilters.map((id) => $(id).value),
    hand: S.spots && { list: S.list, query: S.query.toString(), offset: S.spots.offset, sel: S.sel, step: S.hand && (S.stay || S.switching) ? S.step : null },
  }));
}
function takeState() {
  const old = JSON.parse(sessionStorage.getItem('state') || 'null');
  sessionStorage.removeItem('state'); // if it does any harm, then only once
  if (!old || old.form !== stateForm || old.stream !== S.stream.rev) return null; // from before stream mode was switched
  for (const k of ['base', 'tab', 'filters', 'compare', 'sides']) S[k] = old[k];
  $('rawbox').open = old.raw;
  $('path').value = old.path;
  old.errors.forEach((v, i) => {
    if (errorFilters[i] !== 'etext') $(errorFilters[i]).append(el('option', { value: v })); // the real options come later
    $(errorFilters[i]).value = v;
  });
  return old;
}
async function reopen(h) {
  S.query = new URLSearchParams(h.query);
  drawListHead();
  await page(h.offset, h.sel);
  go(h.step); // only after a switch of the language or of stream mode; else the hand opens at its key action
}

/* ---------- the first screen ---------- */
// draft shows the forms and empty tables of the screen in the address before the
// first answer. It knows the definitions (defs.js), the address, and what this tab
// had open. It does not know yet whether stream mode is on, so it shows no nickname
// and no date, asks for nothing and cannot be used. What follows starts afresh.
function draft() {
  const first = { ...S }, kept = JSON.parse(sessionStorage.getItem('state') || 'null'), old = kept?.form === stateForm ? kept : {};
  const [, name, link] = location.hash.match(/^#([^/]*)\/?(.*)$/) || [];
  const base = structuredClone(DEFS.base), stake = new URLSearchParams(link?.split('?')[1]).get('stake');
  base.find((f) => f.key === 'stake').options = [{ value: 'all', label: 'Loading…' }, ...(stake ? [{ value: stake, label: 'Loading…' }] : [])];
  homeCompare = Loading.seen.compare;
  Object.assign(S, { draft: true, tab: old.tab || null, compare: old.compare ?? homeCompare, base: {}, filters: old.filters || {}, player: (S.player || /[?&]player=/.test(link)) && Loading.hidden('x'.repeat(10)) });
  const labels = { types: ['reg', 'fish'], field: ['field', 'player'] }[S.compare] || (old.sides || everybody()).map((x) => x.label);
  S.sides = labels.map((label, i) => ({ label, period: S.compare === 'time' ? ['quarter', 'month'][i] : 'all' }));
  adopt({ ...DEFS, base, hands: 0, last_day: '', zoom_hands: 0 });
  if (name === 'reports' && link) {
    try {
      const [filters, sub] = Findings.takeSub(S.meta.reports, link), [s] = Filters.parse(S.meta.reports, [...S.meta.base, S.people], filters, home());
      if (sub) S.sub[s.report] = sub;
      const plain = (p) => (/\.\./.test(p) ? 'all' : p); // dates
      apply({ ...s, player: '', period: plain(s.period), period2: s.period2 && plain(s.period2) });
    } catch { /* said when the link is really opened */ }
  }
  $('dbinfo').replaceChildren(el('span', { class: 'sk' }, Loading.hidden(t('{0} hands stored', num(Loading.seen.hands)))));
  document.documentElement.classList.remove('early');
  if (name === 'hands' && old.hand) {
    S.list = {};
    $('spottitle').textContent = $('spotfilters').textContent = '';
    $('spottitle').append(el('span', { class: 'sk' }, Loading.hidden(old.hand.list.title.join(' · '))));
    $('spotfilters').append(el('span', { class: 'sk' }, Loading.hidden('x'.repeat(40))));
    Loading.begin('spots', $('spots'));
    Loading.begin('hand', $('replay'));
    Loading.list();
    Loading.hand();
  }
  for (const id of ['screen-start', 'screen-reports', 'screen-hands']) $(id).inert = true;
  show();
  return () => {
    for (const k of ['compare', 'player', 'sides', 'tab', 'list', 'meta']) S[k] = first[k];
    Object.assign(S, { draft: false, base: {}, filters: {}, sub: {}, loaded: false });
    for (const id of ['screen-start', 'screen-reports', 'screen-hands']) $(id).inert = false;
  };
}
async function start() {
  loadTheme();
  try {
    await loadLang();
    const begin = draft();
    await Stream.load();
    const first = await Promise.all([get('/api/meta'), get('/api/labels')]);
    begin();
    Stream.clean();
    const old = takeState();
    await loadMeta(first);
    screen = location.hash.split('/')[0];
    if (old?.hand) S.list = old.hand.list; // its frame is there already
    const shown = guard(() => Promise.all([show(), old?.hand && reopen(old.hand)]))();
    Loading.settle(); // what only the draft was waiting for
    await shown;
    if (old) scrollTo(0, old.scroll);
  } catch (e) {
    document.body.classList.add('stuck');
    alertBox(e, () => location.reload());
  }
}
// The preview prepares itself when the page is complete, and then this starts.
document.addEventListener('DOMContentLoaded', start);
