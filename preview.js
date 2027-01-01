'use strict';
// The static preview: answers the app's requests from files that were computed
// beforehand, and switches off what those files do not cover. It is loaded before
// app.js, which stays exactly as it is in the desktop app.
(() => {
  const P = window.PREVIEW; // written by export.py
  const ready = new Promise((r) => document.addEventListener('DOMContentLoaded', r));
  const load = {};
  const realFetch = window.fetch.bind(window);
  // A file that could not be loaded is asked for again by "Try again".
  const file = (name) => (load[name] = load[name] || realFetch('./data/' + name + '.json').then((r) => { if (!r.ok) throw new Error(r.statusText || 'Not found'); return r.json(); })
    .catch((e) => { delete load[name]; throw e; }));
  const answer = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
  const no = () => answer({ error: 'This selection is not part of the preview' }, 404);

  // offered: there are files for this combination of filters.
  const has = (id, vals) => (P.slices[id] || []).some((x) => Object.entries(x).every(([k, v]) => vals[k] === v));
  // Stream mode (RPT-09). In the app the server leaves the names out before anything
  // is sent. There is no server here, so this part does it to the sample names, to
  // show what it looks like. The switch and its box are the app's own.
  const TOKEN = 'p_0001-00000000'; // what the page calls the sample player while hidden
  const stream = JSON.parse(localStorage.getItem('previewStream') || 'null') || { enabled: false, keep: false, player: '', rev: '0' };
  const visible = () => (stream.enabled && stream.keep ? stream.player : '');
  const shownPlayer = () => (stream.enabled && visible() !== P.player ? TOKEN : P.player);
  const streamState = () => ({ enabled: stream.enabled, visible: visible(), chosen: stream.enabled && !stream.keep && !!stream.player, rev: stream.rev, active: shownPlayer() });
  async function switchStream(b) {
    const name = b.player || stream.player;
    if (b.enabled && b.keep && !name) return answer({ error: 'enter the exact nickname of the player who stays visible' }, 400);
    if (b.enabled && b.keep && !Object.hasOwn(await file('names'), name)) return answer({ error: 'there is no player with this nickname' }, 400);
    Object.assign(stream, { enabled: b.enabled, keep: b.enabled && !!b.keep, player: !b.enabled ? '' : b.keep ? name : stream.player, rev: Date.now().toString(36) });
    localStorage.setItem('previewStream', JSON.stringify(stream));
    return answer(streamState());
  }
  // The time in the first line of a hand text; the anonymous one is always FIRST.
  const FIRST = / - 2020\/01\/01 0:00:00 ET$/;
  const stamp = (at) => ` - ${at.slice(0, 10).replaceAll('-', '/')} ${Number(at.slice(11, 13))}${at.slice(13, 19)} ET`;
  // seatNames says who is who in the anonymous text of a hand.
  const anonNames = (h) => Object.fromEntries([...h.anon.text.split('*** SUMMARY')[0].matchAll(/^Seat (\d): (\S+) \(/gm)].map((m) => [m[1], m[2]]));
  const seatNames = (h) => {
    const at = anonNames(h);
    return Object.fromEntries(h.seats.map((s) => [s.name, s.name === visible() ? s.name : at[s.num]]));
  };
  // The anonymous text of a hand: in stream mode without notices, and with the name
  // of the visible player if keep is set.
  function textOf(h, keep) {
    if (!stream.enabled) return h.anon;
    const gone = new Set(h.steps.filter((s) => s.kind === 'notice').map((s) => s.line));
    const lines = h.anon.text.split('\n').map((l, i) => [l, h.anon.from[i]]).filter(([, from]) => !gone.has(from));
    let text = lines.map(([l]) => l).join('\n');
    const seat = keep && h.seats.find((s) => s.name === visible());
    if (seat) text = text.replaceAll(new RegExp(`\\b${h.anon.text.match(new RegExp(`^Seat ${seat.num}: (\\S+) \\(`, 'm'))[1]}\\b`, 'g'), seat.name);
    return { text, from: lines.map(([, from]) => from) };
  }
  // original is the text the sample hand was imported from: the anonymous one with
  // the sample names, number, table and time put back. No line differs otherwise.
  function original(h) {
    const at = Object.fromEntries(Object.entries(anonNames(h)).map(([num, name]) => [name, h.seats.find((s) => s.num === Number(num)).name]));
    const [top, table, ...rest] = h.anon.text.replace(/\bPlayer\d\b/g, (p) => at[p] || p).split('\n');
    return [top.replace(/#\d+:/, `#${h.hand_id.split(':')[1]}:`).replace(FIRST, stamp(h.played_at)), table.replace("'Table 1'", () => `'${h.table}'`), ...rest].join('\n');
  }
  const moved = (at) => at.replace(/^2026/, '2020'); // the samples begin on 2026-01-01
  function veil(h) {
    if (!stream.enabled) return { ...h, raw: original(h) };
    const names = seatNames(h);
    return { ...h, hand_id: 'pokerstars:900000000001', table: 'Table 1', played_at: moved(h.played_at), anon: textOf(h, true),
      seats: h.seats.map((s) => ({ ...s, name: names[s.name] })),
      steps: h.steps.filter((s) => s.kind !== 'notice').map((s) => ({ ...s, forced: undefined, text: s.text.map((x) => names[x] || x) })) };
  }
  const veilSpots = async (spots) => (stream.enabled ? Promise.all(spots.map(async (s) => ({ ...s, played_at: moved(s.played_at), player: seatNames(await handFile(s.hand_id))[s.player] }))) : spots);

  // reportKey names the file of a report, or is '' if there is none. The rule is
  // file_name in export.py.
  async function reportKey(q) {
    const id = q.get('report'), who = q.get('label') || 'all', meta = await file('meta');
    if (!P.who.includes(who) || q.get('from') || q.get('to') || !has(id, Object.fromEntries(q))) return '';
    if ((who === 'player' || who === 'field') && ![P.player, TOKEN].includes(q.get('player'))) return '';
    for (const [k, vs] of Object.entries(P.base)) if (!vs.includes(q.get(k))) return '';
    const [path, query] = Filters.key(meta.reports, q).split('?');
    return [path, ...(query || '').split('&').filter((p) => p && !p.startsWith('player=') && p !== 'speed=regular')].join('_');
  }
  // samples lists the hands behind a cell, or is null if there are none.
  async function samples(q) {
    const k = await reportKey(q);
    if (!k) return null;
    const f = await file('spots/' + k), at = f.cells[[q.get('table'), q.get('row'), q.get('col') || 'spots'].join('/')];
    return at ? at.map((i) => f.spots[i]) : null;
  }
  // whole repeats in every step what did not change since the one before.
  function whole(h) {
    let last = {};
    const steps = h.steps.map((s) => (last = { ...P.state.reduce((o, k) => ({ ...o, [k]: last[k] }), {}), ...s }));
    return { ...h, steps };
  }

  // Export: every hand has its text from the app's own anonymizer, as the first
  // hand of a file. In a longer file the first two lines get their place in it,
  // and "Table 1" becomes the number of the table.
  const textFile = (text, name) => new Response(new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' }), { headers: { 'Content-Disposition': `attachment; filename="${name}"` } });
  const handFile = (id) => file('hands/' + id.split(':')[1]);
  const inList = (spots) => [...new Set(spots.map((s) => s.hand_id))].sort().reverse();
  async function exportFile(q) {
    const real = q.get('mode') === 'original';
    if (real && stream.enabled) return answer({ error: 'original texts are hidden in stream mode' }, 403);
    if (real && q.get('id')) return textFile(original(await handFile(q.get('id'))), `spotcheck-hand-${q.get('id').split(':')[1]}.txt`);
    if (q.get('id')) return textFile(textOf(await handFile(q.get('id')), q.get('keep') === '1').text, 'spotcheck-hand-900000000001-anon.txt');
    const spots = await samples(q);
    if (!spots) return no();
    const hands = await Promise.all(inList(spots).slice(0, Math.min(Number(q.get('limit')) || 500, 500)).map(handFile));
    const tables = [...new Set(hands.map((h) => h.table))];
    const first = Math.min(...hands.map((h) => Date.parse(h.played_at)));
    const texts = hands.map((h, i) => {
      if (real) return original(h);
      const d = new Date(Date.UTC(2020, 0, 1) + Date.parse(h.played_at) - first).toISOString();
      const [top, table, ...rest] = textOf(h, q.get('keep') === '1').text.split('\n');
      return [top.replace(/#\d+:/, `#${900000000001 + i}:`).replace(FIRST, stamp(d)),
        table.replace(/^Table 'Table 1'/, `Table 'Table ${tables.indexOf(h.table) + 1}'`), ...rest].join('\n');
    });
    return textFile(texts.join('\n\n'), `spotcheck-export-${texts.length}-hand${texts.length === 1 ? '' : 's'}-${real ? 'original' : 'anon'}.txt`);
  }

  window.fetch = async (url, opt) => {
    const s = String(url);
    if (!s.startsWith('/api/')) return realFetch(url, opt);
    const r = await reply(s, opt);
    opt?.signal?.throwIfAborted(); // the files stay for the next time
    return r;
  };
  async function reply(s, opt) {
    await ready;
    const u = new URL(s, location.origin), q = u.searchParams;
    switch (u.pathname) {
      case '/api/meta': return answer(await file('meta'));
      case '/api/labels': return answer(await file('labels'));
      case '/api/stream': return opt?.method === 'POST' ? switchStream(JSON.parse(opt.body)) : answer(streamState());
      case '/api/players': {
        const hands = (await file('reports/overview_left=player')).stats.find((s) => s.key === 'hands').hits; // "hands" itself is everybody's
        if (stream.enabled) return answer([{ id: shownPlayer(), hands }]);
        const text = (q.get('text') || '').toLowerCase(), found = Object.entries(await file('names')).filter(([n]) => n.toLowerCase().includes(text));
        return answer(found.slice(0, 20).map(([name, n]) => ({ name, hands: name === P.player ? hands : n })));
      }
      case '/api/hand': return answer(veil(whole(await handFile(q.get('id')))));
      case '/api/export': return exportFile(q);
      case '/api/export/size': {
        const spots = await samples(q), n = spots && inList(spots).length;
        return spots ? answer({ page: n, all: n, max: 500 }) : no();
      }
      case '/api/report': {
        const sides = [q];
        if (q.get('versus')) { sides.push(new URLSearchParams(q)); sides[1].set('label', q.get('versus')); }
        const keys = await Promise.all(sides.map(reportKey));
        if (keys.includes('')) return no();
        const got = await Promise.all(keys.map((k) => file('reports/' + k)));
        return answer(got.length > 1 ? got : got[0]);
      }
      case '/api/spots': {
        const spots = await samples(q);
        return spots ? answer({ total: spots.length, offset: 0, limit: 50, title: '', spots: await veilSpots(spots) }) : no();
      }
    }
    return no();
  }

  // First visit: English, big blinds, and regs against fish.
  localStorage.setItem('player', shownPlayer());
  location.hash = location.hash.replace(/([?&]player=)[^&]*/, '$1' + shownPlayer()); // a link from the other mode
  if (!localStorage.getItem('lang')) localStorage.setItem('lang', 'en');
  const fresh = !sessionStorage.getItem('state');
  if (fresh) {
    sessionStorage.setItem('state', JSON.stringify({ form: P.stateForm, stream: stream.rev, base: {}, tab: 'overview', filters: {}, compare: 'types', scroll: 0, raw: false, path: '',
      sides: [{ label: 'reg', period: 'all' }, { label: 'fish', period: 'all' }], errors: ['', '', ''], hand: null }));
  }
  if (location.hash === '#ingest' || fresh && location.hash === '#hands') location.hash = '#start';

  document.addEventListener('DOMContentLoaded', () => {
    if (lang === 'en') words = P.words; // texts that only the preview words differently
    offered = has;
    // The originals here are sample hands. app.js translates these texts later.
    document.querySelector('#rawmode [data-mode=original]').title = 'With the made-up nicknames of this preview';
    document.querySelector('#exportmode [value=original]').parentNode.querySelector('small').textContent = 'With the made-up nicknames, hand numbers and dates of this preview.';
    $('drawer').append(el('p', { class: 'note', id: 'fixednote' }));
    const imp = document.querySelector('#nav a[href="#ingest"]');
    imp.removeAttribute('href');
    imp.setAttribute('aria-disabled', 'true');
    const banner = document.getElementById('preview');
    const fit = () => document.documentElement.style.setProperty('--banner', banner.offsetHeight + 'px');
    new ResizeObserver(fit).observe(banner);
    fit();

    // Controls without data are switched off, with the reason as a hint.
    const lock = (e, on, hint) => { e.disabled = on; const l = e.closest('label') || e; l.classList.toggle('fixed', on); l.title = e.title = on ? t(hint) : ''; };
    const limit = (s, allowed) => {
      for (const o of s.options) { o.disabled = !allowed.includes(o.value); if (o.disabled) o.title = t('Desktop app only'); }
      lock(s, allowed.length < 2, 'Fixed in preview');
    };
    function limits() {
      imp.title = t('Desktop app only');
      if (!S.meta) return;
      [...document.querySelectorAll('#base select')].forEach((s) => limit(s, P.base[s.dataset.key]));
      [...document.querySelectorAll('#filters select')].forEach((s) => {
        // The app has switched off what the other filters do not allow here.
        const off = [...s.options].filter((o) => o.disabled);
        limit(s, [...new Set(P.slices[S.tab].map((x) => x[s.dataset.key]))]);
        for (const o of off) if (!o.disabled) { o.disabled = true; o.title = t('Not combined with the other filters in this preview'); }
      });
      const compare = document.querySelector('#who > label select'); // only on the Overview
      if (compare) limit(compare, ['', 'field', 'types']);
      for (const pair of document.querySelectorAll('.pair')) {
        const [who, when] = pair.querySelectorAll('select');
        limit(who, S.compare ? [who.value] : P.who);
        limit(when, ['all']);
      }
      $('fixednote').textContent = t('Filters with a dashed border are fixed in this preview.');
      const nick = document.querySelector('#nick input, #nick select');
      if (nick) lock(nick, true, 'Fixed in preview');
    }
    for (const id of ['base', 'who', 'filters', 'nick']) new MutationObserver(limits).observe(document.getElementById(id), { childList: true, subtree: true }); // options change in place

    // After "Try it" the names it has changed are marked once: the one of the third
    // card and the one of the hand below the cards.
    const markNames = () => {
      if (!stream.enabled || !sessionStorage.getItem('tried')) return;
      sessionStorage.removeItem('tried');
      const left = ['.cards article:nth-child(3):not(.skel) h2', '.teaser:not(.skel) .by'];
      const seen = new MutationObserver(() => {
        for (const x of [...left]) {
          const e = S.draft ? null : start.querySelector(x);
          if (!e) continue;
          left.splice(left.indexOf(x), 1);
          e.classList.add('flash');
          setTimeout(() => e.classList.remove('flash'), 3200);
        }
        if (!left.length) seen.disconnect();
      });
      seen.observe(start, { childList: true, subtree: true });
    };

    // Below the cards: stream mode, to try with one click.
    const tryStream = () => {
      const on = stream.enabled, cards = start.querySelector('.cards');
      if (!cards || start.querySelector('.trystream')) return;
      const text = !on ? t('hides nicknames, hand numbers, tables and dates while you share your screen.')
        : visible() ? t('everybody except {0} is hidden.', visible()) : t('the sample player is now {0}, and hands show only Player1 to Player6.', Stream.label(TOKEN));
      const act = on ? el('button', { popovertarget: 'streambox' }, t('Change')) : el('button', { class: 'primary', onclick: guard(() => { sessionStorage.setItem('tried', '1'); start.querySelector('.cards article:last-child h2').scrollIntoView({ block: 'nearest' }); return Stream.set({ enabled: true, keep: false, player: '' }); }) }, t('Try it'));
      cards.after(el('div', { class: 'trystream' + (on ? ' on' : ''), role: 'note' }, el('p', {}, el('b', {}, on ? t('Stream mode is on:') : t('Stream mode')), ' ', text), act));
    };

    // Below the cards: what the program covers, and how to reach its author.
    const start = document.getElementById('screen-start');
    // The player of the examples is nobody a visitor could know.
    const samplePlayer = () => {
      const pill = start.querySelector('.inspect');
      if (!pill || pill.querySelector('small')) return;
      pill.title = t('A made-up nickname: one player of the sample hands, compared with everybody else.');
      pill.append(' ', el('small', {}, t('sample player')));
    };
    markNames();
    new MutationObserver(() => {
      tryStream();
      samplePlayer();
      if (!start.querySelector('.cards') || start.querySelector('.offer')) return;
      const links = P.contact.flatMap((c, i) => [i ? ', ' : '', c.url ? el('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.name) : el('b', {}, c.name)]).filter(Boolean);
      start.append(el('div', { class: 'offer' },
        el('p', {}, t('Want this run on your own hands, or for another poker room? Write to me:') + ' ', links, '.'),
        el('p', { class: 'note' }, t('Covers PokerStars 6-max No-Limit Hold’em cash games. Runs on Windows, macOS and Linux. Not supported yet: GGPoker, ACR, Winamax and team rosters. Tell me which one you need.'))));
    }).observe(start, { childList: true });

    // Every cell has sample hands. If one is ever missing, it says so below its row.
    let clicked = null;
    document.addEventListener('click', (e) => { clicked = e.target.closest('tr, .finding'); document.querySelectorAll('.no-hands').forEach((x) => x.remove()); }, true);
    const open = openSpots;
    openSpots = async (cell, title, side) => {
      const row = clicked;
      const job = Loading.begin('sample', $('tables'));
      let there;
      try { there = await samples(params(cell, side)); } finally { job.end(); }
      if (!job.signal.aborted && there) return open(cell, title, side);
      if (job.signal.aborted) return;
      const text = t("Sample hands for this cell aren't included in the static preview — the desktop app opens every matching hand.");
      if (row?.matches('.finding')) row.append(el('p', { class: 'no-hands', role: 'status' }, text));
      else if (row) row.after(el('tr', { class: 'no-hands' }, el('td', { colspan: 40, role: 'status' }, el('span', {}, text))));
    };
  });
})();
