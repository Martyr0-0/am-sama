'use strict';
const $ = (id) => document.getElementById(id);
const store = {
  get: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// fixed icon markup (never anything from outside)
const ICONS = {
  hub: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/></svg>',
  ollama: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/><path d="M10 12h4"/></svg>',
  san: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 3l14 8-6 1.5L10 19z"/><path d="M13.5 13.5L19 19"/></svg>',
};

const SERVICES = [
  { id: 'hub', name: 'A.M Hub', role: 'Server', desc: 'Runs the A.M website, phone app and the line to talk to A.M. Restarts itself whenever its code is edited.' },
  { id: 'ollama', name: 'AI brain', role: 'Ollama', desc: 'The models every A.M thinks with. Nothing can answer without it.' },
  { id: 'chan', name: 'A.M Chan', role: 'Desktop companion', desc: 'Your own A.M on this PC, with her voice, avatar and calls.' },
  { id: 'san', name: 'A.M San', role: 'Screen agent', desc: 'The A.M that can click and type in a window you allow.' },
];

let state = null;
const cards = {};

// ---------------------------------------------------------------- cards
function buildCards() {
  const grid = $('grid');
  for (const s of SERVICES) {
    const card = el('article', 'card');
    card.dataset.state = 'off';
    const top = el('div', 'card-top');
    const icon = el('div', 'icon');
    if (s.id === 'chan') {
      const img = el('img');
      img.src = 'face.png';
      img.alt = '';
      icon.append(img);
    } else icon.innerHTML = ICONS[s.id];
    const title = el('div', 'card-title');
    title.append(el('b', '', s.name), el('small', '', s.role));
    const sw = el('button', 'switch');
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', 'false');
    sw.setAttribute('aria-label', s.name);
    sw.append(el('span', 'knob'));
    sw.addEventListener('click', () => toggle(s.id));
    top.append(icon, title, sw);

    const status = el('div', 'status');
    const text = el('span', '', 'Checking...');
    status.append(el('span', 'dot'), text);
    const err = el('p', 'errline');
    err.hidden = true;
    const actions = el('div', 'card-actions');
    const btn = (label, fn) => {
      const b = el('button', 'btn ghost', label);
      b.type = 'button';
      b.addEventListener('click', fn);
      actions.append(b);
      return b;
    };
    const extra = {};
    if (s.id === 'hub') extra.dash = btn('Dashboard', () => window.sama.dashboard());
    btn('Log', () => selectTab(s.id, true));
    if (s.id !== 'ollama') btn('Folder', () => window.sama.openFolder(s.id));

    card.append(top, el('p', 'desc', s.desc), status, err, actions);
    grid.append(card);
    cards[s.id] = { card, sw, text, err, ...extra };
  }
}

function look(key) {
  const s = state[key];
  if (state.found[key] === false) return 'missing';
  if (s.busy) return 'busy';
  if (s.up) return 'on';
  if (s.error) return 'error';
  return 'off';
}
const BUSY = { starting: 'Starting...', stopping: 'Stopping...', opening: 'Opening...', closing: 'Closing...' };
function shortModel(name) {
  return String(name).split('/').pop().replace(/:latest$/, '');
}
function statusText(key) {
  const s = state[key];
  if (state.found[key] === false) return `Not found at ${state.paths[key]}`;
  if (s.busy) return BUSY[s.busy] || 'Working...';
  if (!s.up) return 'Off';
  if (key === 'hub') {
    const bits = [`${s.talking} talking`, `${s.waiting} waiting`];
    if (s.ownerBusy) bits.push('paused for you');
    return 'Running · ' + bits.join(' · ');
  }
  if (key === 'ollama') return s.models.length ? 'Running · ' + s.models.map(shortModel).join(', ') + ' loaded' : 'Running · no model loaded yet';
  return 'Running';
}

function paintSwitch(sw, on, busy, disabled) {
  sw.setAttribute('aria-checked', String(!!on));
  sw.classList.toggle('busy', !!busy);
  sw.disabled = !!busy || !!disabled;
}

function paintCards() {
  for (const s of SERVICES) {
    const c = cards[s.id];
    const st = state[s.id];
    const lk = look(s.id);
    c.card.dataset.state = lk;
    c.text.textContent = statusText(s.id);
    c.text.title = c.text.textContent;
    const want = st.busy ? st.busy === 'starting' : st.up;
    paintSwitch(c.sw, want, st.busy, lk === 'missing');
    c.err.hidden = !st.error;
    c.err.textContent = st.error || '';
    if (c.dash) c.dash.disabled = !st.up;
  }
}

// ---------------------------------------------------------------- the website
function chip(text, cls, action) {
  const c = el('span', 'chip ' + (cls || ''));
  c.append(document.createTextNode(text));
  if (action) {
    const b = el('button', '', action[0]);
    b.type = 'button';
    b.addEventListener('click', action[1]);
    c.append(b);
  }
  return c;
}
function paintWebsite() {
  const w = state.website;
  const t = state.tailscale;
  const hero = $('website');
  const lk = w.busy ? 'busy' : w.on ? 'on' : w.error ? 'error' : 'off';
  hero.dataset.state = lk;
  $('webEyebrow').textContent = 'Website · ' + (w.busy ? BUSY[w.busy] || 'working...' : w.on ? (w.url ? 'live' : 'this PC only') : 'offline');
  paintSwitch($('sw-website'), w.busy ? w.busy === 'opening' : w.on, w.busy, false);
  $('lbl-website').textContent = w.busy ? (w.busy === 'opening' ? 'Opening' : 'Closing') : w.on ? 'On' : 'Off';

  let text;
  if (w.busy === 'opening') text = 'Starting what the site needs and opening the door. Tailscale can take a few seconds.';
  else if (w.busy === 'closing') text = 'Closing the door to the internet.';
  else if (w.on && w.url) text = 'Anyone with this address sees the A.M site and can install the phone app. PC downloads are closed. New accounts and devices still wait for your OK before they can talk to A.M.';
  else if (w.on) text = 'The hub is serving the site on this PC only. Tailscale has to be connected to put it on the internet.';
  else text = 'Turn it on to open the website and phone app to the internet through Tailscale Funnel. The hub and the AI brain start too, if they are off.';
  $('webText').textContent = text;

  $('urlRow').hidden = !(w.on && w.url);
  $('webUrl').textContent = w.url;

  const chips = $('webChips');
  chips.textContent = '';
  if (!t.installed) chips.append(chip("Tailscale isn't installed", 'warn'));
  else if (t.state === 'Running') chips.append(chip('Tailscale connected', 'good'));
  else if (t.state === 'NeedsLogin') chips.append(chip('Tailscale needs you to sign in · ', 'warn', ['Open Tailscale', () => window.sama.openTailscale()]));
  else chips.append(chip(`Tailscale is ${String(t.state).toLowerCase()} · `, 'warn', ['Open Tailscale', () => window.sama.openTailscale()]));
  const h = state.hub;
  if (h.up) {
    const waitingForYou = h.pendingAccounts + h.pendingDevices;
    if (waitingForYou) chips.append(chip(`${waitingForYou} waiting for your OK · `, 'pink', ['Dashboard', () => window.sama.dashboard()]));
    if (w.on) chips.append(chip(`${h.talking} of ${h.slots} talking · ${h.waiting} in line`));
  }
  if (!state.ollama.up && w.on) chips.append(chip("AI brain is off, so she can't answer", 'warn'));
  if (w.keepOn && w.on) chips.append(chip('Stays on through hub restarts'));

  $('webNote').hidden = !(w.on && w.note);
  $('webNote').textContent = w.note || '';
  $('webError').hidden = !w.error;
  $('webError').textContent = w.error || '';
}

function paintSummary() {
  const up = SERVICES.filter((s) => state[s.id].up).length;
  const line = `${state.website.on ? 'Website live' : 'Website offline'} · ${up} of ${SERVICES.length} running`;
  const sum = $('summary');
  sum.classList.toggle('live', state.website.on);
  sum.lastChild.textContent = line;
  // the Home tile and the sidebar
  const busy = state.website.busy || SERVICES.some((s) => state[s.id].busy);
  const lk = busy ? 'busy' : state.website.on ? 'on' : up ? 'running' : 'off';
  $('tileAmStatus').textContent = line;
  $('tileAmDot').parentElement.dataset.state = lk === 'running' ? 'on' : lk;
  $('navAmDot').parentElement.dataset.state = lk === 'running' ? 'on' : lk;
  const badge = $('tileAmBadge');
  badge.textContent = busy ? 'working' : state.website.on ? 'live' : up ? 'running' : 'offline';
  badge.dataset.state = lk;
}

function render(s) {
  if (!s) return;
  state = s;
  if (!state.ready) return;
  paintWebsite();
  paintCards();
  paintSummary();
  paintTabs();
}

function toggle(key) {
  if (!state) return;
  const s = state[key];
  if (s.busy) return;
  const on = key === 'website' ? !s.on : !s.up;
  window.sama.set(key, on).then(render);
}
$('sw-website').addEventListener('click', () => toggle('website'));
$('copyUrl').addEventListener('click', () => {
  window.sama.copySite();
  $('copyUrl').textContent = 'Copied';
  setTimeout(() => ($('copyUrl').textContent = 'Copy'), 1400);
});
$('openUrl').addEventListener('click', () => window.sama.openSite());

// ---------------------------------------------------------------- the console
const LOG_EMPTY = {
  hub: 'Nothing yet. When A.M Sama starts the hub, everything it prints shows up here, including "[dev] code changed, restarting the hub" after an edit.',
  ollama: "Ollama's own server log shows up here.",
  chan: 'When A.M Sama starts A.M Chan, what she prints shows up here.',
  san: 'When A.M Sama starts A.M San, what it prints shows up here.',
};
let tab = SERVICES.some((s) => s.id === store.get('samaTab')) ? store.get('samaTab') : 'hub';
let lastLog = null;
const tabs = {};
function buildTabs() {
  for (const s of SERVICES) {
    const b = el('button', 'tab');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.append(el('span', 'dot'), document.createTextNode(s.name));
    b.addEventListener('click', () => selectTab(s.id));
    $('tabs').append(b);
    tabs[s.id] = b;
  }
  paintTabs();
}
function paintTabs() {
  for (const s of SERVICES) {
    const b = tabs[s.id];
    if (!b) continue;
    b.setAttribute('aria-selected', String(s.id === tab));
    b.dataset.state = state ? look(s.id) : 'off';
  }
}
function selectTab(id, reveal) {
  tab = id;
  store.set('samaTab', id);
  lastLog = null;
  paintTabs();
  window.shell.go('am');
  setConsole(true);
  loadLog();
  if (reveal) $('console').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function lineClass(line) {
  if (/^\[A\.M Sama/.test(line)) return 'l-sama';
  if (/^\[dev\]/.test(line)) return 'l-dev';
  if (/\b(error|failed|exception|uncaught|EADDRINUSE|ECONNREFUSED)\b/i.test(line)) return 'l-err';
  if (/\bwarn(ing)?\b/i.test(line)) return 'l-warn';
  return '';
}
async function loadLog() {
  if ($('console').classList.contains('closed') || document.hidden || window.shell.current() !== 'am') return;
  const want = tab;
  const text = await window.sama.logs(want);
  if (want !== tab || text === lastLog) return;
  lastLog = text;
  const box = $('logBox');
  const frag = document.createDocumentFragment();
  if (!text.trim()) frag.append(el('div', 'empty', LOG_EMPTY[want]));
  else {
    for (const line of text.replace(/\n$/, '').split('\n')) {
      const d = el('div', lineClass(line), line || ' ');
      frag.append(d);
    }
  }
  box.textContent = '';
  box.append(frag);
  if ($('follow').checked) box.scrollTop = box.scrollHeight;
}
function setConsole(open) {
  $('console').classList.toggle('closed', !open);
  $('consoleToggle').setAttribute('aria-expanded', String(open));
  store.set('samaConsole', open ? 'open' : 'closed');
  if (open) {
    lastLog = null;
    loadLog();
  }
}
$('consoleToggle').addEventListener('click', () => setConsole($('console').classList.contains('closed')));
$('logsFolder').addEventListener('click', () => window.sama.logsFolder());
$('follow').addEventListener('change', () => {
  if ($('follow').checked) $('logBox').scrollTop = $('logBox').scrollHeight;
});

// ---------------------------------------------------------------- start
buildCards();
buildTabs();
window.shell.onChange((id) => {
  if (id === 'am') {
    lastLog = null;
    loadLog();
  }
});
window.shell.start();
setConsole(store.get('samaConsole') !== 'closed');
window.sama.version().then((v) => ($('version').textContent = 'v' + v));
window.sama.onState(render);
window.sama.getState().then(render);
setInterval(loadLog, 1500);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) loadLog();
});
