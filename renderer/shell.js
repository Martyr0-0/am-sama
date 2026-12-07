// The app shell: the sidebar, the Home screen, and moving between modules.
// To add a module: add a nav button and a tile with data-go="<id>", a <section class="view" data-view="<id>">,
// and its title below.
'use strict';
window.shell = (function () {
  const TITLES = { home: 'Home', am: 'A.M Control', memorial: 'Memorial', nocturne: 'Nocturne' };
  const listeners = [];
  let current = '';

  const read = (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  const write = (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  };

  function go(id) {
    if (!TITLES[id]) id = 'home';
    if (id === current) return;
    current = id;
    write('samaView', id);
    document.querySelectorAll('.view').forEach((v) => (v.hidden = v.dataset.view !== id));
    document.querySelectorAll('.nav-item').forEach((b) => b.setAttribute('aria-current', b.dataset.go === id ? 'page' : 'false'));
    document.getElementById('crumb').textContent = TITLES[id];
    document.querySelector('.stage').scrollTop = 0;
    listeners.forEach((fn) => fn(id));
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-go]');
    if (t) go(t.dataset.go);
  });
  // Ctrl+1, Ctrl+2... jump between sections
  document.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey) return;
    const ids = Object.keys(TITLES);
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= ids.length) {
      e.preventDefault();
      go(ids[n - 1]);
    }
  });

  const h = new Date().getHours();
  document.getElementById('greeting').textContent = h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';

  return {
    go,
    current: () => current,
    onChange: (fn) => listeners.push(fn),
    start: () => go(read('samaView') || 'home'),
  };
})();
