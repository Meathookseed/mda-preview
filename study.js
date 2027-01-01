'use strict';
// Two helps for studying a hand (RPT-11): Blind review, which hides how it ended,
// and what the players had done before it. replay.js and app.js ask here what they
// may draw. Hidden things are left out of the page, not only covered.

/* ---------- Blind review ---------- */
const Blind = (() => {
  // S.blind is the switch and is kept. The rest belongs to the open hand:
  // S.revealed, S.peeked (seats) and S.far, the last step that was on screen.
  const RESULT = /^(show|muck|collect|cashout)$/;
  const on = () => S.blind && !S.revealed;
  const result = (i) => RESULT.test(S.hand.steps[i].kind);
  const row = (s) => S.blind && !(S.revealed && S.spots?.spots[S.sel]?.hand_id === s.hand_id);
  const shut = (i) => on() && i !== S.hand.steps[S.key].seat && !S.peeked.has(i);

  function drawButtons() {
    $('blind').setAttribute('aria-pressed', String(S.blind));
    $('reveal').hidden = !S.blind;
    $('reveal').disabled = S.revealed || !S.hand;
  }
  // drawRows writes the list again. The buttons stay: one of them may have the focus.
  const drawRows = () => S.spots?.spots.forEach((s, i) => $('spots').children[i]?.replaceChildren(...spotRow(s, i).childNodes));
  function draw() {
    drawRows();
    drawButtons();
    if (S.hand) drawHand();
  }
  // close hides the hand that is opened next.
  function close() {
    const open = S.revealed;
    S.revealed = false;
    S.peeked = new Set();
    if (open) drawRows();
  }
  function toggle() {
    S.blind = !S.blind;
    localStorage.setItem('blind', S.blind ? 'on' : 'off');
    close();
    S.far = S.step;
    drawListHead();
    draw();
  }
  function reveal() {
    if (!S.hand || !on()) return;
    S.revealed = true;
    draw();
  }
  function peek(i) {
    S.peeked.add(i);
    drawFelt();
  }
  return { on, result, row, shut, toggle, reveal, peek, close, drawButtons };
})();

/* ---------- what the players had done before ---------- */
const Seats = (() => {
  let asked = null; // the running request
  let shown = null; // the open box: {seat, pinned}
  let soon = 0;

  // load asks for the stats of the open hand. The table is there before them, and
  // without them if they cannot be had.
  async function load() {
    asked?.abort();
    S.prior = null;
    hide();
    if (!S.stats || !S.hand || !S.spots) return draw();
    const mine = asked = new AbortController(), h = S.hand;
    let got;
    try {
      got = await get('/api/seats?id=' + encodeURIComponent(S.spots.spots[S.sel].hand_id), { signal: mine.signal });
    } catch (e) {
      if (mine.signal.aborted) return;
      got = { error: t('This could not be loaded: {0}', t(e.message || String(e))), seats: [] };
    }
    if (mine !== asked || S.hand !== h) return;
    S.prior = got;
    draw();
  }

  const low = (n) => n < S.meta.min_sample; // BR-12
  const share = ([hits, n]) => (n ? 100 * hits / n : null);
  const whole = (x) => (share(x) == null ? '–' : String(Math.round(share(x))));
  const short = (n) => (n < 1000 ? String(n) : n < 99950 ? digits((n / 1000).toFixed(1)).replace(/\.0$/, '') + 'k' : Math.round(n / 1000) + 'k');
  const kind = { reg: 'REG', fish: 'FISH' };
  const badge = (p) => kind[p.label] && el('b', { class: 'kind ' + p.label }, t(kind[p.label]));
  const of = (i) => S.prior?.seats.find((p) => p.num === S.hand.seats[i].num);

  // line is the strip on the outer edge of a seat.
  function line(i) {
    const p = of(i);
    if (!p) return S.prior.error ? el('span', { class: 'stat few', title: S.prior.error }, '–') : '';
    const say = t('Stats of {0} before this hand', placeOf(i));
    return el('button', { class: 'stat', 'aria-label': say, 'aria-expanded': String(shown?.seat === i && shown.pinned), onclick: (e) => { e.stopPropagation(); shown?.seat === i && shown.pinned ? hide() : show(i, true); },
      onmouseenter: () => { clearTimeout(soon); if (!shown?.pinned) soon = setTimeout(() => show(i, false), 120); }, onmouseleave: () => { clearTimeout(soon); if (!shown?.pinned) hide(); } },
    badge(p), p.hands ? [el('span', { class: low(p.vpip[1]) ? 'few' : '' }, `${whole(p.vpip)}/${whole(p.pfr)}`), el('i', {}, '·'), el('span', {}, `3b ${low(p.three_bet[1]) ? '–' : whole(p.three_bet)}`), el('small', {}, `(${short(p.hands)})`)] : el('span', { class: 'few' }, '–'));
  }
  // draw puts the strips on the seats that are there, so the table is not drawn
  // again when the answer comes.
  function draw() {
    const focus = document.activeElement?.closest?.('.stat')?.parentNode.dataset.i;
    for (const s of $('felt').querySelectorAll('.seat')) {
      s.querySelector('.stat')?.remove();
      if (S.prior && S.hand?.seats[s.dataset.i].dealt) s.append(line(Number(s.dataset.i)));
    }
    if (focus != null) at(focus)?.focus({ preventScroll: true });
    if (shown?.pinned && at(shown.seat)) place(); else hide();
  }
  const at = (i) => $('felt').querySelector(`.seat[data-i="${i}"] .stat`);

  /* ---------- the box with the exact numbers ---------- */
  // In stream mode the server sends no day.
  const scope = () => (S.prior.before ? t('Prior hands up to {0}', S.prior.before) : t('Prior hands only'));
  function box(i) {
    const p = of(i), s = S.hand.seats[i], any = (label, x) => [label, share(x) == null ? '–' : share(x).toFixed(1) + '%', `${num(x[0])} / ${num(x[1])}`, low(x[1])];
    const rows = [any('VPIP', p.vpip), any('PFR', p.pfr), any(t('3-bet'), p.three_bet), any(t('Fold to 3-bet'), p.fold_3bet), any('WTSD', p.wtsd),
      ['AF', p.af[1] ? (p.af[0] / p.af[1]).toFixed(1) : '–', `${num(p.af[0])} / ${num(p.af[1])}`, low(p.af[0] + p.af[1])]];
    return [el('p', { class: 'top' }, el('b', {}, s.name), badge(p)), el('p', { class: 'note' }, scope()),
      p.hands ? el('table', {}, el('tbody', {}, el('tr', {}, el('th', { scope: 'row' }, t('Hands')), el('td', {}, num(p.hands)), el('td')),
        rows.map(([name, value, counts, few]) => el('tr', { class: few ? 'few' : '' }, el('th', { scope: 'row' }, name), el('td', {}, value), el('td', {}, counts))))) : el('p', {}, t('First hand in the database')),
      p.hands > 0 && rows.some((r) => r[3]) && el('p', { class: 'note' }, t('Italic: under {0} chances', S.meta.min_sample))];
  }
  function show(i, pinned) {
    if (!of(i)) return;
    hide();
    shown = { seat: i, pinned };
    $('seatbox').replaceChildren(...box(i).filter(Boolean));
    $('seatbox').hidden = false;
    at(i).setAttribute('aria-expanded', String(pinned));
    place();
  }
  // place looks for the emptiest spot of the felt near the seat. The box never lies on
  // its own seat, and rather on the cloth than on the board or another player. It stays
  // off the buttons and the streets.
  function place() {
    const b = $('seatbox'), strip = at(shown.seat), seat = strip.parentNode, w = b.offsetWidth, h = b.offsetHeight, rect = (e) => e.getBoundingClientRect();
    const f = rect($('felt')), s = rect(seat), l = rect(strip), own = { left: Math.min(s.left, l.left) - 6, right: Math.max(s.right, l.right) + 6, top: Math.min(s.top, l.top) - 6, bottom: Math.max(s.bottom, l.bottom) + 6 };
    const all = (q, weight) => [...$('felt').querySelectorAll(q)].filter((e) => e !== seat).map((e) => [rect(e), weight]);
    const things = [[own, 100], ...all('.board', 6), ...all('.pot, .front', 4), ...all('.seat', 2)];
    const over = (a, z, from, to) => Math.max(0, Math.min(z, to) - Math.max(a, from)), away = (a, z, from, to) => Math.max(0, a - to, from - z);
    const left = Math.max(8, f.left), right = Math.max(left, Math.min(f.right, document.documentElement.clientWidth - 8) - w);
    const top = Math.max(4, Math.min(f.top, innerHeight - h - 4)), bottom = Math.max(top, Math.min(f.bottom, innerHeight - 4) - h);
    let best = [Infinity, left, top];
    for (let x = left; x <= right; x += 8) {
      for (let y = top; y <= bottom; y += 8) {
        const cost = things.reduce((sum, [r, weight]) => sum + weight * over(x, x + w, r.left, r.right) * over(y, y + h, r.top, r.bottom), 40 * (away(x, x + w, own.left, own.right) + away(y, y + h, own.top, own.bottom)));
        if (cost < best[0]) best = [cost, x, y];
      }
    }
    b.style.setProperty('left', Math.round(best[1]) + 'px');
    b.style.setProperty('top', Math.round(best[2]) + 'px');
  }
  function hide() {
    clearTimeout(soon);
    if (!shown) return;
    at(shown.seat)?.setAttribute('aria-expanded', 'false');
    shown = null;
    $('seatbox').hidden = true;
    $('seatbox').replaceChildren();
  }
  function drawButton() { $('stats').setAttribute('aria-pressed', String(S.stats)); }
  function toggle() {
    S.stats = !S.stats;
    localStorage.setItem('seatstats', S.stats ? 'on' : 'off');
    drawButton();
    load();
  }
  const open = () => !!shown;
  return { load, draw, hide, toggle, drawButton, open };
})();

$('blind').onclick = Blind.toggle;
$('reveal').onclick = Blind.reveal;
$('stats').onclick = Seats.toggle;
Blind.drawButtons();
Seats.drawButton();
document.addEventListener('click', (e) => { if (!$('seatbox').contains(e.target)) Seats.hide(); });
document.addEventListener('scroll', Seats.hide, { passive: true });
window.addEventListener('resize', Seats.hide);
