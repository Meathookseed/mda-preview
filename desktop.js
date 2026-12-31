'use strict';
// What the window of the desktop app does instead of a browser (ADR-51): dialogs of
// the system for files and questions, and links open outside. DESKTOP comes with
// defs.js from the desktop app only, so a browser and the preview skip all of it.
const Desktop = (() => {
  const on = window.DESKTOP === true;

  // save writes an export where the user says. It returns the name, or '' if the
  // user cancelled.
  const save = async (q, signal) => {
    const r = await get('/api/desktop/export?' + q, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal });
    return r.name || '';
  };
  // choose asks for files or a folder and starts the import. False: cancelled.
  const choose = async (folder) => !(await post('/api/desktop/import', { folder })).cancelled;
  // theme lets the window start in the colours of the page next time.
  const tellTheme = () => { if (on) guard(post)('/api/desktop/theme', { theme: theme() }); };
  const ask = async (text) => (on ? (await post('/api/desktop/confirm', { text })).yes : confirm(text));

  function outside(e) {
    const a = e.target.closest?.('a[href]');
    if (!a || !/^https?:$/.test(a.protocol) || a.origin === location.origin) return;
    e.preventDefault();
    guard(post)('/api/desktop/browse', { url: a.href });
  }
  if (on) {
    document.addEventListener('click', outside, true);
    document.addEventListener('auxclick', outside, true); // the middle button
    document.addEventListener('DOMContentLoaded', () => {
      $('importnote').hidden = true; // nothing is uploaded or copied
      guard(post)('/api/desktop/language', { lang });
      tellTheme();
    });
  }
  return { on, save, choose, ask, theme: tellTheme };
})();
