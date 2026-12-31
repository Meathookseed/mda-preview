'use strict';
// Runs before anything is drawn. The texts of another language are asked for right
// away, and until they are there the English ones are not shown (see loadLang).
const lang = localStorage.getItem('lang') || 'en';
const texts = lang === 'en' ? null : fetch(lang + '.json').then((r) => { if (!r.ok) throw new Error(r.statusText); return r.json(); });
if (texts) document.documentElement.classList.add('untranslated');
document.documentElement.classList.add('early'); // until app.js has drawn the first frame
document.documentElement.lang = lang;
// The colours (ADR-52): '' follows the system, also when that changes.
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => ['light', 'dark'].find((x) => x === localStorage.getItem('theme')) || '';
const paint = () => { document.documentElement.dataset.theme = theme() || (systemDark.matches ? 'dark' : 'light'); };
paint();
systemDark.addEventListener('change', paint);
