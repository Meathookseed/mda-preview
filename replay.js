'use strict';
// Hand review (RPT-11): the table, the streets below it and the buttons that play a
// hand. Everything is drawn from the replay the server sent (S.hand). In stream mode
// that one holds no real name, so nothing here has to hide anything, and nothing
// here may read the original text.

/* ---------- cards and amounts ---------- */
const suit = { c: '♣', d: '♦', h: '♥', s: '♠' };
const card = (c, more = '') => el('span', { class: 'pc ' + c[1] + more }, el('b', {}, c[0]), el('i', {}, suit[c[1]]));
const cards = (list) => (Array.isArray(list) ? list : list ? list.split(' ') : []).map((c) => card(c));
const backs = (why = t('cards unknown')) => el('span', { class: 'backs', role: 'img', title: why, 'aria-label': why }, el('i'), el('i'));
const signs = { USD: '$', EUR: '€', GBP: '£' };
const money = (c, currency) => (signs[currency] ? signs[currency] + cash(c) : cash(c) + ' ' + currency);
// amount follows the money / big blinds switch of the hand on screen.
const amount = (c, places = 2) => (S.bb ? t('{0} bb', digits((c / S.hand.bb).toLocaleString('en-US', { maximumFractionDigits: places }))) : money(c, S.hand.currency));
function setUnit(bb) {
  S.bb = bb;
  localStorage.setItem('amounts', bb ? 'bb' : 'money');
  drawUnit();
  if (S.hand) drawHand();
}
function drawUnit() {
  const [cur, bb] = $('unit').children;
  cur.textContent = signs[S.hand?.currency || 'USD'] || S.hand.currency;
  cur.setAttribute('aria-pressed', String(!S.bb));
  bb.setAttribute('aria-pressed', String(S.bb));
}

/* ---------- what a step says ---------- */
const placeNames = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' }; // translated when drawn
const seatOf = (name) => S.hand.seats.findIndex((p) => p.name === name);
const placeOf = (i) => S.hand.seats[i]?.position.replace('_', '/') || '';
// inWords puts the room's name of a shown hand into the language of the page. English
// keeps the room's own words, and so does a name that is not known.
function inWords(x) {
  const m = lang !== 'en' && x.match(HOLE);
  return m ? m[1] + m[2].replace(/\(([^()]+)\)/, (all, name) => { const say = Showdown.room(name, m[1].trim().split(' ')); return say ? `(${say})` : all; }) : x;
}
// said is a step as a sentence. It leaves the first part alone where it is a name.
const said = (s) => s.text.map((x) => (typeof x === 'number' ? amount(x) : seatOf(x) >= 0 ? x : t(inWords(x)))).join('');
const extra = (s) => (s.pct != null && s.street !== 'preflop' ? t(' ({0}% pot)', Math.round(s.pct)) : '') + (s.forced ? t(' (automatic: {0})', t(s.forced.replaceAll('_', ' '))) : '');
// moves are the steps that are shown. Who left, sat out or lost the connection is no
// part of the play; it stays in the hand history text. In a blind review everything
// from the first shown card on is one step that says nothing.
function moves() {
  const all = S.hand.steps.map((_, i) => i).filter((i) => S.hand.steps[i].kind !== 'notice');
  if (!Blind.on()) return all;
  const end = all.find(Blind.result);
  return all.filter((i) => i === end || !Blind.result(i));
}
// fresh are the cards that a step put on the table: of a second board only those
// that the first one does not have.
function fresh(i) {
  const now = S.hand.steps[i], before = S.hand.steps[i - 1]?.boards || [];
  return now.kind === 'deal' ? now.boards.flatMap((b, r) => b.slice(before[r]?.length || 0)).filter((c) => !before.flat().includes(c)) : [];
}
const tag = (i, text) => el('span', { class: 'who' }, text || placeOf(i));
const HOLE = /^((?:[2-9TJQKA][cdhs] ?)+)(.*)$/;
// phrase is the parts of a step without the name in front. A name further on becomes
// a position, cards get their colours.
function phrase(s) {
  return s.text.slice(seatOf(s.text[0]) >= 0 ? 1 : 0).map((x) => {
    if (typeof x === 'number') return el('b', {}, amount(x));
    if (seatOf(x) >= 0) return placeOf(seatOf(x)) || x;
    const m = inWords(x).match(HOLE);
    return m ? [el('span', { class: 'cg' }, cards(m[1].trim())), m[2] && ' ' + m[2]] : t(x).replace(/^\s*— /, ' ');
  }).flat();
}
const POSTS = { ' small blind ': 'SB', ' big blind ': 'BB', ' straddle ': 'straddle', ' ante ': 'ante', ' dead blind ': 'dead blind' };
// posts reads the first step: [{seat, what, cents}].
function posts(s) {
  const out = [];
  s.text.forEach((x, i) => { if (POSTS[x] && typeof s.text[i + 1] === 'number') out.push({ seat: seatOf(s.text[i - 1]), what: POSTS[x], cents: s.text[i + 1] }); });
  return out;
}
function postWords(s) {
  const all = posts(s), antes = all.filter((p) => p.what === 'ante');
  const rest = all.filter((p) => p.what !== 'ante').map((p) => el('span', { class: 'post' }, tag(p.seat, /^(SB|BB)$/.test(p.what) && [p.what, 'BTN/' + p.what].includes(placeOf(p.seat)) ? p.what : placeOf(p.seat)),
    [p.what, 'BTN/' + p.what].includes(placeOf(p.seat)) ? '' : ' ' + t(p.what), ' ', el('b', {}, amount(p.cents))));
  if (antes.length) rest.push(el('span', { class: 'post' }, t('ante'), ' ', el('b', {}, amount(antes[0].cents)), antes.length > 1 && ' ×' + antes.length));
  return rest;
}

/* ---------- the streets ---------- */
// row is one step; the whole line jumps to it.
function row(i) {
  if (Blind.on() && Blind.result(i)) return el('li', {}, el('button', { 'data-i': i, class: 'mv shut', title: t('Reveal (R)'), onclick: Blind.reveal }, el('span', { class: 'tx' }, t('Result hidden')), el('kbd', {}, 'R')));
  const s = S.hand.steps[i], isKey = i === S.key, full = said(s) + extra(s);
  const text = s.kind === 'posts' ? postWords(s) : s.kind === 'deal' ? [s.text[1] && t(s.text[1]).replace(/[()]/g, ''), ' ', el('span', { class: 'cg' }, fresh(i).map((c) => card(c)))] : phrase(s);
  return el('li', {}, el('button', { 'data-i': i, class: 'mv ' + s.kind + (isKey ? ' key' : ''), title: full, 'aria-label': full + (isKey ? ', ' + t('Key action') : ''), onclick: () => go(i) },
    s.seat >= 0 && s.kind !== 'uncalled' && s.kind !== 'deal' && [tag(s.seat), el('span', { class: 'nm' }, S.hand.seats[s.seat].name)],
    el('span', { class: 'tx' }, text, s.pct != null && s.street !== 'preflop' && el('small', {}, ` ${Math.round(s.pct)}%`), s.forced && el('small', {}, ' · ' + t(s.forced.replaceAll('_', ' ')))),
    isKey && el('span', { class: 'keytag' }, t('KEY'))));
}
function drawStreets() {
  // A blind review goes only as far as the hand was played on screen: neither what
  // comes later nor how much of it there is.
  const all = moves(), shown = Blind.on() ? all.filter((i) => i <= S.far) : all, more = shown.length < all.length, last = S.hand.steps[shown.at(-1)].street;
  const later = () => el('li', { class: 'later' }, t('Later actions hidden'));
  $('log').firstElementChild.replaceChildren(...Object.entries(placeNames).map(([street, name]) => {
    const own = shown.filter((i) => S.hand.steps[i].street === street), first = own[0], dealt = S.hand.steps[first]?.kind === 'deal';
    const open = street !== 'preflop' && Showdown.opening(S.hand, street), ratio = open?.spr != null && 'SPR ' + open.spr.toFixed(2);
    const say = open && [t('Pot at the start of the street: {0}', amount(open.pot)), ratio && ratio + ': ' + (open.players > 2 ? t('the second largest stack of {0} players over this pot, the most that two of them can play for', open.players) : t('the smaller stack over this pot'))].filter(Boolean).join('. ');
    const head = el('button', { class: 'st', disabled: !own.length, ...(dealt && { 'data-i': first, title: said(S.hand.steps[first]), 'aria-label': said(S.hand.steps[first]) + (say ? '. ' + say : '') }), onclick: () => go(first) },
      el('span', {}, t(name)), open && el('span', { class: 'ps', title: say }, el('span', {}, amount(open.pot)), ratio && ' · ' + ratio), dealt && el('span', { class: 'cg' }, fresh(first).map((c) => card(c))));
    const rest = dealt ? own.slice(1) : own, cut = more && street === last;
    // Cards came, but nobody could or did act: say so, an empty column looks broken.
    const idle = !cut && dealt && rest.every((i) => S.hand.steps[i].kind === 'deal'), at = S.hand.steps[first];
    return el('section', { class: 'street' + (own.length ? '' : ' none') }, head, own.length ? (cut || rest.length > 0) && el('ol', {}, rest.map(row), cut && later()) : el('p', {}, Blind.on() ? '…' : '–'),
      idle && el('p', {}, at.all_in.some((x, i) => x && !at.folded[i]) ? t('No action (all-in)') : t('No action')));
  }));
  $('strip').replaceChildren(...Object.entries(placeNames).map(([street, name]) => {
    const first = shown.find((i) => S.hand.steps[i].street === street);
    return el('button', { 'data-street': street, disabled: first == null, title: first == null ? (Blind.on() ? t('Not reached yet') : t('The hand ended before')) : null, onclick: () => go(first) }, t(name), el('i'));
  }));
}

/* ---------- the hand ---------- */
function drawHand() {
  const h = S.hand;
  if (h.steps[S.key].kind === 'notice') S.key = S.step = moves().find((i) => i > S.key) ?? moves()[0];
  const shut = Blind.on(), dealt = h.seats.filter((s) => s.dealt).length;
  if (shut && Blind.result(S.step)) S.step = moves().find(Blind.result);
  S.far = Math.max(S.far, S.step);
  const tags = [dealt === 2 ? t('heads-up') : t('players: {0}', dealt), h.zoom && 'Zoom', h.rit && !shut && t('run it twice'), h.straddle && t('straddle'), h.cap && t('CAP {0}', amount(h.cap)), h.ante && t('ante {0}', amount(h.ante)), h.cashout && !shut && t('cash-out')].filter(Boolean);
  const rec = h.seats.filter((s) => s.hole_source === 'summary').map((s) => s.name);
  $('handhead').replaceChildren(el('div', { class: 'title' }, el('h2', {}, t('Hand {0}', h.hand_id.split(':')[1])),
      rec.length > 0 && !shut && el('span', { class: 'badge', title: t('Mucked: {0}. The cards come from the hand summary.', rec.join(', ')) }, t('Recovered from SUMMARY'))),
    el('p', { class: 'note' }, `${money(h.sb, h.currency)}/${money(h.bb, h.currency)}, ${h.table}, ${when(h.played_at)} ET${shut ? '' : ', ' + t('pot {0}, rake {1}', amount(h.total_pot), amount(h.rake))}${tags.length ? ', ' + tags.join(', ') : ''}`));
  drawUnit();
  drawStreets();
  Export.draw();
  drawStep();
}
function go(i) {
  if (!S.hand || i == null) return;
  S.step = i;
  if (Blind.on() && i > S.far) { S.far = i; drawStreets(); }
  drawStep();
}
// walk goes d shown steps on, or to the first or last one.
function walk(d) {
  if (!S.hand) return;
  const all = moves();
  go(all[Math.min(Math.max(all.indexOf(S.step) + d, 0), all.length - 1)]);
}
// pills are what everybody did last on this street and what it cost, as in the
// streets below: a call is what was added, a raise is what it was raised to, and the
// percentage is the one of the step. {seat: {kind, word, cents, pct, more, hint}}
function pills() {
  const out = {}, now = S.hand.steps[S.step];
  for (const i of moves()) {
    const s = S.hand.steps[i];
    if (i > S.step) break;
    if (s.street !== now.street) continue;
    if (s.kind === 'posts') {
      for (const p of posts(s)) {
        const old = out[p.seat], ante = p.what === 'ante', say = `${t(p.what)} ${amount(p.cents)}`;
        // An ante is not part of the bet: it is named only where there is no blind.
        if (!old || old.kind === 'ante' && !ante) out[p.seat] = { kind: ante ? 'ante' : 'post', word: t(ante || p.what === 'straddle' ? p.what : 'post'), cents: p.cents, hint: old ? `${old.hint}, ${say}` : say };
        else Object.assign(old, { cents: old.cents + (ante ? 0 : p.cents), hint: `${old.hint}, ${say}` });
      }
    }
    // A fold is shown while it happens; after that the seat is grey, and only chips stay.
    if (s.kind === 'fold') { if (i === S.step) out[s.seat] = { kind: 'fold', word: t('fold') }; else if (now.bets[s.seat]) out[s.seat] = { kind: 'left', cents: now.bets[s.seat], hint: t('folded') }; else delete out[s.seat]; }
    if (s.kind === 'check') out[s.seat] = { kind: 'check', word: t('check') };
    if (/^(call|bet|raise)$/.test(s.kind)) {
      const allin = s.all_in[s.seat] && !s.stacks[s.seat], call = s.kind === 'call';
      out[s.seat] = { kind: s.kind, word: t(allin && !call ? 'all-in' : s.kind), cents: s.amount, pct: s.street === 'preflop' ? null : s.pct, more: allin && call && t('all-in'),
        hint: [said(s).replace(S.hand.seats[s.seat].name, '').replace(/^\s*—?\s*/, '') + extra(s), now.bets[s.seat] !== s.amount && t('on this street {0}', amount(now.bets[s.seat]))].filter(Boolean).join(', ') };
    }
    if (s.kind === 'uncalled') out[s.seat] = { kind: 'back', word: t('returned'), cents: s.amount, hint: t('Nobody called this part. In the pot from this street: {0}', amount(now.bets[s.seat])) };
  }
  now.all_in.forEach((x, i) => { if (x && !now.stacks[i] && !now.folded[i]) out[i] ||= { kind: 'still', word: t('all-in') }; });
  return out;
}
const pill = (p) => el('span', { class: 'pill ' + p.kind, title: p.hint || null }, p.cents != null && el('i'), p.word && el('b', {}, p.word), p.cents != null && el('span', {}, amount(p.cents)), (p.pct != null || p.more) && el('small', {}, p.more || Math.round(p.pct) + '%'));
// prize is what somebody got at the end: first what the hand brought them, then the
// payout. What it brought is said once all pots are paid.
function prize(p) {
  const net = p.net == null ? null : (p.net > 0 ? '+' : p.net < 0 ? '−' : '') + amount(Math.abs(p.net)), got = t('collects {0}', amount(p.got));
  const word = p.cashout ? 'cash-out' : p.net > 0 ? 'win' : p.split ? 'split' : 'net';
  const parts = p.parts.length > 1 ? p.parts.map(([from, c]) => `${amount(c)}${t(from)}`).join(', ') : '';
  const hint = [got + (parts && ` (${parts})`), net && t('put in {0}', amount(p.got - p.net)), net && t('result {0}', net)].filter(Boolean).join(', ');
  return el('span', { class: 'prize' + (good(p) ? ' good' : ''), title: hint, 'aria-label': hint }, net ? [el('span', {}, el('b', {}, t(word)), ' ', el('span', {}, net)), el('small', {}, got)] : el('span', {}, got));
}
// good: a player who won something, and not only got a part of their own money back.
const good = (p) => p.net == null || p.net > 0 || p.split;
// marked says whether a card is one of the winning five. Before there is a winner no
// card is marked.
const marked = (five, c) => (five ? (five.has(c) ? ' best' : ' rest') : '');
function drawBoard(st, won) {
  const isNew = fresh(S.step), boards = st.boards.length ? st.boards : [[]];
  return boards.map((b, r) => el('div', { class: 'board' }, [0, 1, 2, 3, 4].map((k) => (b[k] ? card(b[k], (isNew.includes(b[k]) ? ' new' : '') + marked(won[r], b[k])) : el('span', { class: 'slot' })))));
}
function drawFelt() {
  // At the hidden end the table stays as the last action left it.
  const h = S.hand, shut = Blind.on(), over = shut && Blind.result(S.step), st = h.steps[over ? moves().filter((i) => i < S.step).at(-1) ?? S.step : S.step];
  const key = h.steps[S.key], last = pills(), end = shut ? { hands: {}, paid: {}, hole: {}, boards: [] } : Showdown.ending(h, S.step);
  // The key player sits at the bottom, the others follow clockwise. All sit on the
  // rail, evenly spread however many there are.
  const past = (kinds) => moves().some((i) => i <= S.step && kinds.test(h.steps[i].kind));
  const paid = !shut && past(/^(collect|cashout)$/), swept = paid || over || past(/^(show|muck)$/); // the winner has the chips; the betting is over and they lie in the pot
  const order = h.seats.map((_, i) => i).sort((a, b) => h.seats[a].num - h.seats[b].num), hero = Math.max(0, order.indexOf(Math.max(0, key.seat)));
  const seats = order.map((i, k) => {
    const s = h.seats[i], a = Math.PI / 2 + 2 * Math.PI * (k - hero) / order.length, x = Math.cos(a), y = Math.sin(a), out = st.folded[i] || !s.dealt, did = !swept && last[i], paid = end.paid[i], rank = end.hands[i];
    const side = (y > 0.01 ? ' near' : ' far') + (x < -0.01 ? ' left' : x > 0.01 ? ' right' : ' right centre');
    const folds = !over && st.kind === 'fold' && st.seat === i; // the cards leave the table with the step after this one
    const found = s.hole_source === 'summary' && !shut; // mucked: this player lost
    const hole = !s.dealt ? null : Blind.shut(i) ? (!out || folds) && el('button', { class: 'backs', title: t('Show only these cards'), 'aria-label': t('Show only the cards of {0}', placeOf(i)), onclick: () => Blind.peek(i) }, el('i'), el('i')) : s.hole.length ? el('span', { class: 'hole' + (found ? ' found' : ''), title: found ? t('from SUMMARY') : null }, s.hole.map((c) => card(c, marked(end.hole[i], c)))) : (!out || folds) && (S.peeked.has(i) ? el('span', { class: 'backs none', title: t('cards unknown') }, el('i', {}, '?'), el('i', {}, '?')) : backs());
    return el('div', { 'data-i': i, class: 'seat' + side + (st.seat === i && !over ? ' act' : '') + (paid && good(paid) ? ' won' : '') + (out ? ' out' : ''), vars: { left: 50 + 50 * x + '%', top: 50 + 50 * y + '%' } },
      hole, el('div', { class: 'id' }, el('span', { class: 'nm', title: s.name }, s.name), el('span', { class: 'stk' }, s.dealt ? [tag(i), ' ', amount(st.stacks[i], st.stacks[i] < 100 * h.bb ? 2 : 1)] : t('sitting out'))),
      rank && el('span', { class: 'rank' }, [...new Set(rank.filter(Boolean).map(Showdown.words))].join(' / ')),
      (did || paid || s.num === h.button_seat) && el('div', { class: 'front' }, paid ? prize(paid) : did ? pill(did) : '', s.num === h.button_seat && el('span', { class: 'dealer', title: t('Dealer button') }, 'D')));
  });
  const pots = st.pots.length > 1 && st.pot ? st.pots.map((p, i) => t(i ? 'side {0}' : 'main {0}', amount(p.amount))).join(', ') : '';
  $('felt').replaceChildren(el('div', { class: 'oval' }, seats, el('div', { class: 'mid' + (st.boards.length > 1 ? ' two' : '') },
    el('p', { class: 'pot', title: pots || (swept ? null : t('With the bets of this street')) }, el('i'), el('span', {}, paid ? t('Final pot {0}', amount(h.total_pot)) : t('Pot {0}', amount(st.pot)))),
    drawBoard(st, end.boards), pots && el('p', { class: 'pots' }, pots))));
  Seats.draw();
}
function drawStep() {
  const h = S.hand, now = h.steps[S.step], all = moves(), seen = Blind.on() ? all.filter((i) => i <= S.far) : all;
  drawFelt();
  for (const b of $('log').querySelectorAll('[data-i]')) {
    const on = Number(b.dataset.i) === S.step, box = $('log');
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    if (on && !b.matches('.st')) { // scroll the streets only, never the page
      const at = b.getBoundingClientRect(), all = box.getBoundingClientRect();
      if (at.top < all.top + b.closest('.street').firstChild.offsetHeight + 4 || at.bottom > all.bottom) box.scrollTop += at.top - all.top - box.clientHeight / 2;
    }
  }
  for (const b of $('strip').children) {
    const own = seen.filter((i) => h.steps[i].street === b.dataset.street), on = b.dataset.street === now.street;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.style.setProperty('--done', own.length ? Math.round(100 * own.filter((i) => i <= S.step).length / own.length) + '%' : '0%');
  }
  $('first').disabled = $('back').disabled = S.step === all[0];
  $('last').disabled = $('fwd').disabled = S.step === all.at(-1);
  $('tokey').disabled = false;
}

/* ---------- buttons and keys ---------- */
for (const b of $('unit').children) b.onclick = () => setUnit(b.dataset.unit === 'bb');
drawUnit();
$('first').onclick = () => walk(-Infinity);
$('back').onclick = () => walk(-1);
$('tokey').onclick = () => go(S.key);
$('fwd').onclick = () => walk(1);
$('last').onclick = () => walk(Infinity);
document.addEventListener('keydown', (e) => {
  if ($('screen-hands').hidden || !S.hand || $('exportbox').open || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  // The letter is the one on the key, also while another alphabet is on.
  const letter = /^Key[A-Z]$/.test(e.code) && !/^[a-z]$/i.test(e.key) ? e.code[3].toLowerCase() : e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const f = { ArrowLeft: () => walk(-1), ArrowRight: () => walk(1), Home: () => walk(-Infinity), End: () => walk(Infinity), k: () => go(S.key),
    h: Blind.toggle, r: Blind.reveal, Escape: Seats.open() && Seats.hide,
    ArrowUp: () => guard(moveHand)(-1), ArrowDown: () => guard(moveHand)(1) }[letter];
  if (f) { e.preventDefault(); f(); }
});
