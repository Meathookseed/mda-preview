'use strict';
// Stream mode (RPT-09): the switch in the header, and what the page does when it
// is used. The server hides everything itself; this file never gets a real name to
// hide. The preview answers like the server, for its sample names.
const Stream = (() => {
  const token = /^p_(\d{4,})-[0-9a-f]{8}$/;
  let confirming = false;

  // leave throws away all this page knows and starts it again. What was on the
  // screen is covered first, because loading takes a moment.
  const cover = (on) => document.body.classList.toggle('covered', on);
  function restart() {
    if (S.leaving) return;
    S.leaving = true;
    cover(true);
    sessionStorage.removeItem('state');
    location.reload();
  }
  // Another tab has used the switch, or a page comes back from the history.
  window.addEventListener('storage', (e) => { if (e.key === 'stream' && e.newValue !== S.stream.rev) restart(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) { cover(true); location.reload(); } });

  const known = (name) => token.test(name) || !!S.stream.visible && name === S.stream.visible;
  // scrub takes real nicknames and dates out of the address, e.g. of an old link.
  function scrub() {
    if (!S.stream.enabled) return;
    const [path, query] = location.hash.split('?');
    if (!query) return;
    const kept = query.split('&').filter((part) => {
      const [k, v] = [part.slice(0, part.indexOf('=')), new URLSearchParams(part).values().next().value];
      return k === 'player' ? known(v) : !/^period2?$/.test(k) || /^(all|month|quarter)$/.test(v);
    });
    if (kept.length < query.split('&').length) history.replaceState(null, '', path + (kept.length ? '?' + kept.join('&') : ''));
  }

  // clean drops a nickname and dates that the state does not allow. It has to run
  // after the frame has given back what it had put aside, and before anything real
  // is drawn or asked for.
  function clean() {
    if (S.stream.enabled ? S.player && !known(S.player) : token.test(S.player)) {
      S.player = S.stream.visible;
      if (S.player) localStorage.setItem('player', S.player); else localStorage.removeItem('player');
    }
    scrub();
  }
  // load asks for the state before anything but an empty frame is drawn.
  async function load() {
    S.stream = await get('/api/stream');
    localStorage.setItem('stream', S.stream.rev);
    localStorage.setItem('veiled', S.stream.enabled ? '1' : ''); // which import screen is drawn first next time
    const b = $('stream'), on = S.stream.enabled;
    b.classList.toggle('live', on);
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? t('Stream mode ON') : t('Stream mode');
    b.title = on ? mode() : t('Hides nicknames, hand numbers, tables, dates and file paths while you share your screen');
    $('streambox').addEventListener('toggle', (e) => {
      const open = e.newState === 'open';
      b.setAttribute('aria-expanded', String(open));
      confirming = false;
      if (open) draw(); else $('streambox').replaceChildren(); // a nickname typed there is gone too
    });
  }
  const mode = () => (S.stream.visible ? t('Visible: {0}', S.stream.visible) : t('All players hidden'));

  /* ---------- the box below the button ---------- */
  function draw() {
    const on = S.stream.enabled, keep = !!S.stream.visible;
    const place = $('stream').getBoundingClientRect();
    $('streambox').style.setProperty('--top', place.bottom + 6 + 'px');
    $('streambox').style.setProperty('--right', Math.max(12, Math.min(innerWidth - place.right, innerWidth - 352)) + 'px'); // 340 wide, 12 from the edge
    const radio = (value, text, checked) => el('label', {}, el('input', { type: 'radio', name: 'streamkeep', value, checked, onchange: () => fit() }), ' ' + text);
    // While it is on nobody is suggested: the list would show who is hidden.
    const name = el('input', { type: 'text', id: 'streamname', autocomplete: 'off', spellcheck: 'false', list: on ? null : 'nicks', 'aria-label': t('Exact nickname'), placeholder: t('Exact nickname'), value: on ? S.stream.visible : S.player });
    if (!on) suggest(name);
    const hint = el('p', { class: 'note' }, S.stream.chosen ? t('Leave it empty for the player chosen before.') : on ? t('There are no suggestions, because they would show hidden nicknames.') : t('For example you, or the student.'));
    const go = el('button', { class: 'primary' }, on ? t('Apply') : t('Turn on stream mode'));
    const said = el('p', { class: 'problem', role: 'alert' });
    const wants = () => box.querySelector('[name=streamkeep]:checked').value === 'keep';
    const fit = () => {
      name.hidden = hint.hidden = !wants();
      if (on) go.hidden = wants() === keep && (!keep || name.value.trim() === S.stream.visible);
    };
    name.addEventListener('input', fit);
    const change = async (body) => {
      go.disabled = true;
      said.textContent = '';
      try { await set(body); } catch (e) { said.textContent = t(e.message); go.disabled = false; }
    };
    const box = el('form', { onsubmit: (e) => { e.preventDefault(); change({ enabled: true, keep: wants(), player: wants() ? name.value.trim() : '' }); } },
      el('h2', { id: 'streamtitle' }, t('Stream mode')),
      on ? el('p', { class: 'now' }, mode()) : el('p', { class: 'note' }, t('Hides nicknames, hand numbers, tables, dates and file paths while you share your screen')),
      el('fieldset', {}, el('legend', { class: 'offscreen' }, t('Players')), radio('hide', t('Hide all players'), !keep), radio('keep', t('Keep one player visible'), keep), name, hint),
      said, el('div', { class: 'row' }, go));
    const off = el('div', { class: 'off' });
    const drawOff = () => off.replaceChildren(...(confirming ? [
      el('p', {}, t('Real player names, dates, and file paths will be visible again.')),
      el('div', { class: 'row' }, el('button', { class: 'danger', onclick: () => change({ enabled: false }) }, t('Yes, turn off')), el('button', { onclick: () => { confirming = false; drawOff(); off.querySelector('button').focus(); } }, t('Cancel')))]
      : [el('button', { onclick: () => { confirming = true; drawOff(); off.querySelector('.row button:last-child').focus(); } }, t('Turn off stream mode'))]));
    if (on) drawOff();
    $('streambox').replaceChildren(box, on ? off : '');
    fit();
    box.querySelector('[name=streamkeep]:checked').focus();
  }

  /* ---------- switching ---------- */
  // set switches, takes along what is open, and loads the page again, so that
  // nothing from before is left in its memory.
  async function set(body) {
    S.switching = true;
    if (body.enabled) cover(true);
    let now;
    try {
      now = await post('/api/stream', { ...body, active: S.player });
    } catch (e) {
      S.switching = false;
      cover(false);
      throw e;
    }
    cover(true);
    const was = S.player;
    S.stream = now;
    S.player = now.active || '';
    if (S.player) localStorage.setItem('player', S.player); else localStorage.removeItem('player');
    if (S.meta) {
      for (const s of S.sides) if (s.period === 'own') Object.assign(s, { period: 'all', from: '', to: '' });
      carry(was);
      if (location.hash.startsWith('#reports/')) history.replaceState(null, '', here());
      $('path').value = '';
      for (const id of errorFilters) $(id).value = '';
      keepState();
    }
    S.leaving = true;
    localStorage.setItem('stream', now.rev); // tells the other tabs
    location.reload();
  }
  // carry puts the open list of hands into the words of the other mode, or closes it.
  function carry(was) {
    if (!S.spots) return;
    const { list, query } = S, who = query.get('player');
    if (list.when.period !== 'all' || who && (list.player !== was || !S.player)) { S.spots = S.hand = null; return; }
    if (who) query.set('player', S.player);
    list.player = S.player;
    list.link = list.link.replace(/([?&]player=)[^&]*/, (_, key) => key + encodeURIComponent(S.player));
  }

  /* ---------- choosing a player ---------- */
  // label is what a player is called on the screen. Like Player1 in a hand it is a
  // name and is not translated, so it needs no grammar.
  const label = (name) => { const m = S.stream.enabled && name.match(token); return m ? 'Player #' + m[1].replace(/^0(?=\d{3})/, '') : name; };
  // picker takes the place of the nickname field: a list by number, no search.
  function picker(done) {
    const s = el('select', { onchange: () => { S.player = s.value; localStorage.setItem('player', S.player); guard(done)(); } });
    const fill = (list) => s.replaceChildren(...[!S.player && el('option', { value: '' }, t('Choose a player')), S.player && !list.some((p) => p.id === S.player) && el('option', { value: S.player, selected: true }, label(S.player)),
      ...list.map((p) => el('option', { value: p.id, selected: p.id === S.player }, `${label(p.id)}, ${t('{0} hands', num(p.hands))}`))].filter(Boolean));
    fill([]);
    guard(async () => fill(await get('/api/players')))();
    return s;
  }
  return { load, clean, restart, scrub, label, picker, set };
})();
