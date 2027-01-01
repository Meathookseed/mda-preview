'use strict';
// Hand histories as text: what "Hand history text" shows, Copy, Download .txt and
// the export of a list (RPT-08). The server makes every text and every file name;
// this file only asks for them and hands them to the user.
const Export = (() => {
  let mode = 'anonymized'; // of the open text; never kept, so a new visit starts anonymized
  let request = null;

  const count = (n) => num(n) + ' ' + (lang === 'ru' ? t(`hand|${new Intl.PluralRules('ru').select(n)}`) : n === 1 ? 'hand' : 'hands');

  const originals = () => !S.stream.enabled;
  // noOriginals shows in stream mode that there is this choice, but not now.
  function noOriginals(control, note) {
    if (originals()) return;
    const why = t('Stream mode shows only anonymous data');
    control.disabled = true;
    control.title = why;
    if (note) note.textContent = why;
  }

  // text is what is on screen: {text, from}, or {error}.
  function text() {
    const h = S.hand;
    return mode === 'original' && originals() ? { text: h.raw } : h.anon;
  }
  function draw() {
    const shut = Blind.on(); // the text says who won
    $('rawbar').hidden = $('raw').hidden = shut;
    $('rawhidden').hidden = !shut;
    if (shut) { say(''); return $('raw').replaceChildren(); }
    const x = text(), line = S.hand.steps[S.key].line;
    for (const b of $('rawmode').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    noOriginals($('rawmode').querySelector('[data-mode=original]'));
    if (S.stream.enabled && !$('rawwhy')) $('rawbar').append(el('span', { id: 'rawwhy', class: 'note' }, t('Stream mode shows only anonymous data')));
    $('copy').disabled = $('download').disabled = !!x.error;
    say('');
    $('raw').replaceChildren(...(x.error ? [t(x.error)] : x.text.split('\n').flatMap((l, i) => [(x.from ? x.from[i] : i + 1) === line ? el('mark', {}, l) : l, '\n'])));
  }
  let quiet;
  function say(s) {
    clearTimeout(quiet);
    $('rawsaid').textContent = s;
    if (s) quiet = setTimeout(() => { $('rawsaid').textContent = ''; }, 4000);
  }

  async function copy() {
    const s = text().text;
    try {
      await navigator.clipboard.writeText(s);
    } catch { // no permission, or a browser without the Clipboard API
      const box = el('textarea', { readonly: true, class: 'offscreen', 'aria-hidden': 'true' });
      box.value = s;
      document.body.append(box);
      box.select();
      const done = document.execCommand('copy');
      box.remove();
      $('copy').focus();
      if (!done) {
        getSelection().selectAllChildren($('raw'));
        return say(t('The browser did not allow it. The text is selected: press Ctrl+C.'));
      }
    }
    say(t('Copied'));
  }

  // save asks for a file and gives it to the browser. It returns the name, or '' if
  // the user cancelled the dialog of the desktop app.
  async function save(q, signal) {
    if (Desktop.on) return Desktop.save(q, signal);
    const r = await fetch('/api/export?' + q, { signal });
    if (changedMode(r)) return new Promise(() => {});
    if (!r.ok) throw new Error((await r.json()).error || r.statusText);
    const name = r.headers.get('Content-Disposition').match(/filename="([^"]+)"/)[1];
    const url = URL.createObjectURL(await r.blob());
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return name;
  }
  async function download() {
    $('download').disabled = true;
    try {
      const name = await save(new URLSearchParams({ id: S.spots.spots[S.sel].hand_id, mode: originals() ? mode : 'anonymized', ...(S.stream.visible && { keep: 1 }) }));
      say(name && t('Saved: {0}', name));
    } finally { $('download').disabled = false; }
  }

  /* ---------- a list ---------- */
  function busy(on) {
    $('exportgo').disabled = $('exportscope').disabled = on;
    for (const r of $('exportmode').querySelectorAll('input')) r.disabled = on || r.value === 'original' && !originals();
  }
  function trouble(e) {
    if (e.name !== 'AbortError') $('exportsaid').textContent = t(e.message || String(e));
  }
  async function open() {
    const mine = request = new AbortController();
    const real = $('exportmode').querySelector('[value=original]');
    noOriginals(real, real.parentNode.querySelector('small'));
    $('exportmode').querySelector('[value=anonymized]').checked = true;
    if (S.stream.visible) { // the name is hidden in a file unless asked for
      $('exportkeep')?.remove();
      $('exportmode').after(el('label', { id: 'exportkeep' }, el('input', { type: 'checkbox' }), ' ' + t('Keep {0} visible in the file', S.stream.visible)));
    }
    $('exportlist').textContent = $('spottitle').textContent + ($('spotfilters').textContent ? ' (' + $('spotfilters').textContent + ')' : '');
    $('exportsaid').textContent = '';
    $('exportscope').replaceChildren(el('option', {}, t('Counting…')));
    busy(true);
    $('export').setAttribute('aria-expanded', 'true');
    $('exportbox').showModal();
    try {
      const r = await fetch('/api/export/size?' + S.query, { signal: mine.signal });
      if (changedMode(r)) return;
      const n = await r.json();
      if (!r.ok) throw new Error(n.error);
      const some = n.page < n.all ? [el('option', { value: 'scope=page' }, t('Current page: {0}', count(n.page)))] : [];
      for (const k of [50, 100, n.max]) {
        if (n.all <= k) { some.push(el('option', { value: 'limit=' + k }, t('Whole list: {0}', count(n.all)))); break; }
        some.push(el('option', { value: 'limit=' + k }, t('First {0}', count(k))));
      }
      $('exportscope').replaceChildren(...some);
      busy(false);
      $('exportscope').focus();
    } catch (e) { trouble(e); }
  }
  async function run(e) {
    e.preventDefault();
    const mine = request, q = new URLSearchParams(S.query);
    const [k, v] = $('exportscope').value.split('=');
    q.set(k, v);
    q.set('mode', originals() ? $('exportmode').querySelector('input:checked').value : 'anonymized');
    if ($('exportkeep')?.querySelector('input').checked) q.set('keep', '1');
    busy(true);
    $('exportsaid').textContent = '';
    $('exportgo').textContent = t('Preparing…');
    try {
      const name = await save(q, mine.signal);
      if (!name) return;
      $('exportbox').close();
      $('exportdone').textContent = t('Saved: {0}', name);
      setTimeout(() => { $('exportdone').textContent = ''; }, 6000);
    } catch (x) { trouble(x); } finally {
      $('exportgo').textContent = t('Download .txt');
      if (request === mine) busy(false);
    }
  }

  function init() {
    for (const b of $('rawmode').children) b.onclick = () => { mode = b.dataset.mode; draw(); };
    $('copy').onclick = guard(copy);
    $('download').onclick = guard(download);
    $('export').onclick = guard(open);
    $('exportcancel').onclick = () => $('exportbox').close();
    $('exportbox').querySelector('form').onsubmit = run;
    // Escape closes a dialog by itself, and the browser gives the focus back.
    $('exportbox').onclose = () => { request.abort(); $('export').setAttribute('aria-expanded', 'false'); };
    $('exportbox').onclick = (e) => { if (e.target === $('exportbox')) $('exportbox').close(); };
  }
  return { init, draw };
})();
