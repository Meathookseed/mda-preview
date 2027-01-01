'use strict';
// What a hand review works out itself (RPT-11): the best five cards, who was paid
// what, and the pot and stacks a street began with. Everything comes from the steps
// of the replay; who won is always what the room printed, never what these cards
// say. Pure, and tested with node.
const Showdown = (() => {
  /* ---------- five cards ---------- */
  const order = '23456789TJQKA';
  const rank = (c) => order.indexOf(c[0]) + 2;
  const HIGH = 0, PAIR = 1, TWO_PAIR = 2, TRIPS = 3, STRAIGHT = 4, FLUSH = 5, FULL = 6, QUADS = 7, STRAIGHT_FLUSH = 8;

  // five rates exactly five cards: {cat, ranks, score}. ranks are ordered by what
  // counts first; of a straight it is only the highest. Equal hands score equal.
  function five(list) {
    const n = {};
    for (const c of list) n[rank(c)] = (n[rank(c)] || 0) + 1;
    let ranks = Object.keys(n).map(Number).sort((a, b) => n[b] - n[a] || b - a);
    const shape = ranks.map((r) => n[r]).join(''), flush = list.every((c) => c[1] === list[0][1]);
    const wheel = ranks.join() === '14,5,4,3,2', straight = ranks.length === 5 && (wheel || ranks[0] - ranks[4] === 4);
    const cat = straight ? (flush ? STRAIGHT_FLUSH : STRAIGHT) : flush ? FLUSH : { 41: QUADS, 32: FULL, 311: TRIPS, 221: TWO_PAIR, 2111: PAIR }[shape] || HIGH;
    if (straight) ranks = [wheel ? 5 : ranks[0]];
    return { cat, ranks, score: [0, 1, 2, 3, 4].reduce((s, i) => s * 15 + (ranks[i] || 0), cat) };
  }
  // best finds the best five of two hole cards and the board. Where different cards
  // make an equal hand, it takes those with fewer hole cards: a board that plays
  // owes nothing to the hand.
  function best(hole, board) {
    const all = [...board, ...hole];
    let top = null;
    for (let skip1 = 0; skip1 < all.length; skip1++) {
      for (let skip2 = skip1 + 1; skip2 < all.length; skip2++) {
        const list = all.filter((_, i) => i !== skip1 && i !== skip2), own = list.filter((c) => hole.includes(c)).length, r = five(list);
        if (!top || r.score > top.score || r.score === top.score && own < top.own) top = { ...r, cards: list, own };
      }
    }
    return { ...top, pocket: hole[0][0] === hole[1][0] && top.cat === TRIPS && rank(hole[0]) === top.ranks[0] };
  }
  // words names a hand in a few words.
  function words({ cat, ranks, pocket }) {
    const [a, b] = ranks.map((r) => order[r - 2]), run = (ranks[0] === 5 ? 'A' : order[ranks[0] - 6]) + '–' + a;
    switch (cat) {
      case PAIR: return t('Pair of {0}s', a);
      case TWO_PAIR: return t('Two pair, {0}s and {1}s', a, b);
      case TRIPS: return pocket ? t('Set of {0}s', a) : t('Trips, {0}s', a);
      case STRAIGHT: return t('Straight, {0}', run);
      case FLUSH: return t('Flush, {0} high', a);
      case FULL: return t('Full house, {0}s over {1}s', a, b);
      case QUADS: return t('Quads, {0}s', a);
      case STRAIGHT_FLUSH: return a === 'A' ? t('Royal flush') : t('Straight flush, {0}', run);
    }
    return t('High card {0}', a);
  }

  // room reads how the room names a shown hand, "a pair of Kings - Ace kicker", and
  // says it in the words of the table. It is null for anything else. hole tells a set
  // from trips, which the room does not.
  const names = ['Deuce', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
  const number = (s) => names.findIndex((n) => s === n || s === n + 's' || s === n + 'es') + 2;
  const said = [[/^high card (\w+)$/, HIGH], [/^a pair of (\w+)$/, PAIR], [/^two pair, (\w+) and (\w+)$/, TWO_PAIR], [/^three of a kind, (\w+)$/, TRIPS], [/^a straight, \w+ to (\w+)$/, STRAIGHT],
    [/^a flush, (\w+) high$/, FLUSH], [/^a full house, (\w+) full of (\w+)$/, FULL], [/^four of a kind, (\w+)$/, QUADS], [/^a straight flush, \w+ to (\w+)$/, STRAIGHT_FLUSH], [/^a (Royal) Flush$/, STRAIGHT_FLUSH]];
  function room(text, hole = []) {
    const [hand, more] = text.split(' - ');
    for (const [form, cat] of said) {
      const m = hand.match(form);
      if (!m) continue;
      const ranks = m.slice(1).map((x) => (x === 'Royal' ? 14 : number(x)));
      if (ranks.includes(1)) return null;
      const out = words({ cat, ranks, pocket: hole.length === 2 && hole.every((c) => rank(c) === ranks[0]) });
      if (!more) return out;
      const [, which, what] = more.match(/^([\w+]+) (kicker|higher|cards)$/) || [], cards = which?.split('+').map(number);
      if (which === 'lower') return out + ', ' + (what === 'kicker' ? t('lower kicker') : t('lower cards'));
      return cards && !cards.includes(1) ? out + ', ' + t('kicker {0}', cards.map((n) => order[n - 2]).join('+')) : null;
    }
    return null;
  }

  /* ---------- a street begins ---------- */
  // opening is the pot a street began with and the stack-to-pot ratio: the most that
  // two players can still put in, over the pot. That is the second largest stack of
  // those still in, with two players the smaller one. Without chips behind there is
  // no ratio. null: the street was not dealt.
  function opening(h, street) {
    const st = h.steps.find((s) => s.street === street && s.kind === 'deal');
    if (!st) return null;
    const stacks = h.seats.map((s, i) => (s.dealt && !st.folded[i] ? st.stacks[i] : -1)).filter((x) => x >= 0).sort((a, b) => b - a);
    return { pot: st.pot, spr: st.pot > 0 && stacks[1] > 0 ? stacks[1] / st.pot : null, players: stacks.length };
  }

  /* ---------- the end of the hand ---------- */
  // ending is what is known at step i and not before: {
  //   hands: {seat: [best five on each board]}    hands that were shown, if there was a showdown
  //   paid: {seat: {got, net, split, cashout, parts}}   net only when all pots are paid
  //   boards: [cards of the winners on each board, or null]    hole: {seat: their own cards among them}
  // }
  function ending(h, i) {
    const now = h.steps[i], hands = {}, paid = {}, hole = {}, boards = now.boards.map(() => null);
    const out = { hands, paid, boards, hole };
    const contested = h.seats.filter((s, k) => s.dealt && !now.folded[k]).length > 1 && now.boards.some((b) => b.length === 5);
    // Players of one pot are paid one after the other: with the first the others are known.
    let to = i;
    if (now.kind === 'collect') while (/^(collect|notice)$/.test(h.steps[to + 1]?.kind)) to++;
    let run = 0, shown = new Set();
    const wins = []; // {seat, run, pot}
    for (let k = 0; k <= to; k++) {
      const s = h.steps[k];
      if (s.kind === 'show' && h.seats[s.seat].hole.length === 2) {
        // Of a hand run twice all show again for the second board.
        if (shown.has(s.seat) && run + 1 < now.boards.length) { run++; shown = new Set(); }
        shown.add(s.seat);
        if (contested && now.boards[run].length === 5) (hands[s.seat] ||= [])[run] = best(h.seats[s.seat].hole, now.boards[run]);
      }
      if (s.kind !== 'collect' && s.kind !== 'cashout') continue;
      if (s.kind === 'collect') wins.push({ seat: s.seat, run, pot: s.text[3] });
      if (k > i) continue;
      const p = paid[s.seat] ||= { got: 0, cashout: false, parts: [] };
      p.got += s.amount;
      if (s.kind === 'cashout') p.cashout = true; else p.parts.push([s.text[3], s.amount]);
    }
    const last = h.steps.findLastIndex((s) => s.kind === 'collect'), end = h.steps.at(-1).stacks;
    for (const [seat, p] of Object.entries(paid)) {
      const mine = wins.filter((w) => w.seat === Number(seat));
      p.split = mine.some((w) => wins.some((o) => o.seat !== w.seat && o.run === w.run && o.pot === w.pot));
      // A cash-out is paid by the room and is not in the stacks.
      const extra = h.steps.slice(0, i + 1).reduce((sum, s) => sum + (s.kind === 'cashout' && s.seat === Number(seat) ? s.amount : 0), 0);
      if (i >= last) p.net = end[seat] + extra - h.seats[seat].stack;
    }
    for (const w of wins) {
      const r = hands[w.seat]?.[w.run];
      if (!r) continue;
      boards[w.run] = new Set([...(boards[w.run] || []), ...r.cards]);
      hole[w.seat] = new Set([...(hole[w.seat] || []), ...r.cards.filter((c) => h.seats[w.seat].hole.includes(c))]);
    }
    return out;
  }
  return { five, best, words, room, opening, ending };
})();
if (typeof module !== 'undefined') module.exports = Showdown;
