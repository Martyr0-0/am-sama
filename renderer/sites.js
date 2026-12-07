// The small-website modules (Memorial, Nocturne). Each one: a big switch that opens it to the internet on its own
// Tailscale address, a card for its server on this PC, a card of its own, and the server's log.
'use strict';
(function () {
  const api = window.sama;
  const BUSY = { starting: 'Starting...', stopping: 'Stopping...', opening: 'Opening...', closing: 'Closing...' };
  // fixed markup only
  const SERVER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/></svg>';
  const LOCK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><path d="M12 15v2"/></svg>';
  const INBOX_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l3-8h12l3 8"/><path d="M3 13v6h18v-6h-5l-1.5 2.5h-5L8 13z"/></svg>';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function btn(label, cls, fn) {
    const b = el('button', cls || 'btn ghost', label);
    b.type = 'button';
    if (fn) b.addEventListener('click', fn);
    return b;
  }
  function switchBtn(big, label) {
    const b = el('button', 'switch' + (big ? ' big' : ''));
    b.type = 'button';
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-checked', 'false');
    b.setAttribute('aria-label', label);
    b.append(el('span', 'knob'));
    return b;
  }
  function chip(text, cls, action) {
    const c = el('span', 'chip ' + (cls || ''));
    c.append(document.createTextNode(text));
    if (action) c.append(btn(action[0], '', action[1]));
    return c;
  }
  function paintSwitch(b, on, busy, disabled) {
    b.setAttribute('aria-checked', String(!!on));
    b.classList.toggle('busy', !!busy);
    b.disabled = !!busy || !!disabled;
  }

  // --------------------------------------------------------------- the two sites
  const SITES = [
    {
      key: 'memorial',
      ids: 'Mem',
      title: 'In Loving Memory of George Barnaby',
      label: 'Memorial',
      serverText: 'Serves the memorial, the archive and the hidden 404. Nothing outside this PC can reach it until the big switch opens the door.',
      liveText: 'Anyone with this address can visit the memorial. Their progress (fires, the name they give) stays in their own browser.',
      foot: 'The memorial has its own address, on port 8443, so it can be online at the same time as the A.M website and Nocturne. Turning the server off closes its door too.',
      extra(ctx) {
        const msg = el('p', 'muted small');
        const reseal = btn('Reseal', 'btn ghost', async () => {
          reseal.disabled = true;
          msg.textContent = 'Sealing...';
          const r = await api.memorial.reseal();
          msg.textContent = r.ok ? 'Sealed. Visitors get the new ending on their next visit.' : 'Reseal failed: ' + r.out;
          reseal.disabled = false;
        });
        const desc = el('p', 'desc');
        desc.append('The hidden ending is sealed with the seven embers\' word. After editing ', el('code', '', 'source/deep-layer.html'), ', reseal it so the live site gets the new version.');
        return card(LOCK_ICON, 'Deep layer', 'Encrypted puzzle ending', [desc, msg], [reseal, btn('Solution & notes', 'btn ghost', () => api.memorial.readme())]);
      },
    },
    {
      key: 'nocturne',
      ids: 'Noc',
      title: 'Nocturne',
      label: 'Nocturne',
      serverText: 'Serves your site, and its owner page on 127.0.0.1:8821 (never on the internet). Sign-in goes through the hub, so keep the hub on for people to log in.',
      liveText: 'Anyone with this address sees your projects, their status and history, and can sign in and send you requests.',
      foot: 'Nocturne has its own address, on port 10000. Accounts are the hub\'s: one login for Nocturne and A.M. Turning the server off closes its door too.',
      extra(ctx) {
        const count = el('b', 'big-count', '–');
        const line = el('p', 'desc', 'Requests people sent from Nocturne. Answer them, write change notes and edit your About on the owner page.');
        const owner = btn('Owner page', 'btn', () => api.nocturne.owner());
        const c = card(INBOX_ICON, 'Requests', 'Waiting for your answer', [el('div', 'count-row'), line], [owner]);
        c.querySelector('.count-row').append(count, el('span', 'muted', ' open'));
        ctx.paintExtra = (s) => {
          const n = s.nocturne.openRequests;
          count.textContent = s.nocturne.up && n != null ? String(n) : '–';
          c.dataset.state = n ? 'busy' : s.nocturne.up ? 'on' : 'off';
          owner.disabled = !s.nocturne.up;
        };
        return c;
      },
    },
  ];

  function card(icon, title, small, body, actions) {
    const c = el('article', 'card');
    c.dataset.state = 'off';
    const top = el('div', 'card-top');
    const ic = el('div', 'icon');
    ic.innerHTML = icon;
    const t = el('div', 'card-title');
    t.append(el('b', '', title), el('small', '', small));
    top.append(ic, t);
    const act = el('div', 'card-actions');
    act.append(...actions);
    c.append(top, ...body, act);
    return c;
  }

  // --------------------------------------------------------------- build one module
  function build(site) {
    const root = document.querySelector(`.view[data-view="${site.key}"]`);
    const ctx = { lastLog: null };
    const wrap = el('div', 'wrap');

    // hero: on the internet
    const hero = el('section', 'hero warm');
    hero.dataset.state = 'off';
    const glow = el('div', 'hero-glow');
    glow.setAttribute('aria-hidden', 'true');
    const main = el('div', 'hero-main');
    const eyebrow = el('div', 'eyebrow');
    const eyeText = el('span', '', site.label + ' · offline');
    eyebrow.append(el('span', 'dot'), eyeText);
    const text = el('p', 'hero-text', 'Checking...');
    const urlRow = el('div', 'urlrow');
    urlRow.hidden = true;
    const url = el('code');
    const copy = btn('Copy', 'btn', () => {
      api.site.copy(site.key);
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy'), 1400);
    });
    urlRow.append(url, copy, btn('Open', 'btn', () => api.site.open(site.key)));
    const chips = el('div', 'chips');
    const webErr = el('p', 'errline');
    webErr.hidden = true;
    main.append(eyebrow, el('h1', '', site.title), text, urlRow, chips, webErr);
    const side = el('div', 'hero-side');
    const bigSw = switchBtn(true, site.label + ' on the internet');
    const bigLbl = el('span', 'swlabel', 'Off');
    side.append(bigSw, bigLbl);
    hero.append(glow, main, side);

    // server card
    const srv = el('article', 'card');
    srv.dataset.state = 'off';
    const top = el('div', 'card-top');
    const ic = el('div', 'icon');
    ic.innerHTML = SERVER_ICON;
    const title = el('div', 'card-title');
    const role = el('small', '', '');
    title.append(el('b', '', 'Site server'), role);
    const sw = switchBtn(false, 'Site server');
    top.append(ic, title, sw);
    const status = el('div', 'status');
    const statusText = el('span', '', 'Checking...');
    status.append(el('span', 'dot'), statusText);
    const srvErr = el('p', 'errline');
    srvErr.hidden = true;
    const preview = btn('Preview', 'btn ghost', () => api.site.preview(site.key));
    const acts = el('div', 'card-actions');
    acts.append(preview, btn('Folder', 'btn ghost', () => api.openFolder(site.key)));
    srv.append(top, el('p', 'desc', site.serverText), status, srvErr, acts);

    const grid = el('section', 'grid');
    grid.append(srv, site.extra(ctx));

    // log
    const con = el('section', 'console');
    const head = el('div', 'console-head');
    const tools = el('div', 'console-tools');
    tools.append(btn('Logs folder', 'btn ghost', () => api.logsFolder()));
    head.append(el('span', 'console-title', 'Server log'), tools);
    const box = el('div', 'logbox');
    box.setAttribute('role', 'log');
    con.append(head, box);

    wrap.append(hero, grid, con, el('p', 'foot', site.foot));
    root.append(wrap);

    const toggle = (key) => {
      const s = ctx.state && ctx.state[key];
      if (!s || s.busy) return;
      api.set(key, key.endsWith('Web') ? !s.on : !s.up).then(paint);
    };
    bigSw.addEventListener('click', () => toggle(site.key + 'Web'));
    sw.addEventListener('click', () => toggle(site.key));

    function paint(s) {
      if (!s || !s.ready || !s[site.key]) return;
      ctx.state = s;
      const m = s[site.key];
      const w = s[site.key + 'Web'];
      const t = s.tailscale;
      const missing = s.found[site.key] === false;
      const live = !!w.on && m.up;

      hero.dataset.state = w.busy ? 'busy' : live ? 'on' : w.error ? 'error' : 'off';
      eyeText.textContent = site.label + ' · ' + (w.busy ? BUSY[w.busy] : live ? 'live' : m.up ? 'this PC only' : 'offline');
      paintSwitch(bigSw, w.busy ? w.busy === 'opening' : !!w.on, w.busy || m.busy, missing);
      bigLbl.textContent = w.busy ? (w.busy === 'opening' ? 'Opening' : 'Closing') : w.on ? 'On' : 'Off';
      let txt;
      if (missing) txt = `The site isn't where A.M Sama expects it: ${s.paths[site.key]}`;
      else if (w.busy === 'opening') txt = 'Starting the site and opening its door. Tailscale can take a few seconds.';
      else if (w.busy === 'closing') txt = 'Closing the door to the internet.';
      else if (live) txt = site.liveText;
      else if (w.on && !m.up) txt = 'The door is open but the server is off, so visitors get an error. Turn the server on, or the switch off.';
      else if (m.up) txt = 'Running on this PC only. Use Preview to look around, or turn the switch on to put it on the internet.';
      else txt = 'Turn it on to start the site and open it to the internet through Tailscale Funnel, on its own address.';
      text.textContent = txt;
      urlRow.hidden = !(w.on && w.url);
      url.textContent = w.url ? w.url + '/' : '';

      chips.textContent = '';
      if (!t.installed) chips.append(chip("Tailscale isn't installed", 'warn'));
      else if (t.state === 'Running') chips.append(chip('Tailscale connected', 'good'));
      else chips.append(chip(`Tailscale is ${String(t.state).toLowerCase()} · `, 'warn', ['Open Tailscale', () => api.openTailscale()]));
      chips.append(chip(`Port ${w.port}`));
      if (site.key === 'nocturne') {
        if (s.hub.up) chips.append(chip('Sign-in ready (hub on)', 'good'));
        else chips.append(chip("Sign-in is off: the hub isn't running · ", 'warn', s.hub.busy ? null : ['Start the hub', () => api.set('hub', true)]));
      }
      webErr.hidden = !w.error;
      webErr.textContent = w.error || '';

      srv.dataset.state = missing ? 'missing' : m.busy ? 'busy' : m.up ? 'on' : m.error ? 'error' : 'off';
      paintSwitch(sw, m.busy ? m.busy === 'starting' : m.up, m.busy || w.busy, missing);
      statusText.textContent = missing ? 'Not found' : m.busy ? BUSY[m.busy] : m.up ? `Running · http://127.0.0.1:${m.port}` : 'Off';
      role.textContent = `node · port ${m.port}`;
      srvErr.hidden = !m.error;
      srvErr.textContent = m.error || '';
      preview.disabled = !m.up;
      if (ctx.paintExtra) ctx.paintExtra(s);

      // Home tile and sidebar
      const any = w.busy || m.busy ? 'busy' : live ? 'on' : m.up ? 'running' : 'off';
      const extra = site.key === 'nocturne' && m.up && m.openRequests ? ` · ${m.openRequests} open request${m.openRequests === 1 ? '' : 's'}` : '';
      document.getElementById(`tile${site.ids}Status`).textContent = (live ? 'Live on the internet' : m.up ? 'Running on this PC only' : 'Offline') + extra;
      document.getElementById(`tile${site.ids}Dot`).parentElement.dataset.state = any === 'running' ? 'on' : any;
      document.getElementById(`nav${site.ids}Dot`).parentElement.dataset.state = any === 'running' ? 'on' : any;
      const badge = document.getElementById(`tile${site.ids}Badge`);
      badge.textContent = any === 'busy' ? 'working' : live ? 'live' : m.up ? 'running' : 'offline';
      badge.dataset.state = any;
    }

    async function loadLog() {
      if (document.hidden || window.shell.current() !== site.key) return;
      const textLog = await api.logs(site.key);
      if (textLog === ctx.lastLog) return;
      const first = ctx.lastLog === null;
      ctx.lastLog = textLog;
      const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
      box.textContent = '';
      const lines = textLog.trim() ? textLog.replace(/\n$/, '').split('\n') : [];
      if (!lines.length) box.append(el('div', 'empty', 'Nothing yet. When A.M Sama starts the site, what its server prints shows up here.'));
      for (const line of lines) box.append(el('div', /^\[A\.M Sama/.test(line) ? 'l-sama' : /\b(error|failed|EADDRINUSE)\b/i.test(line) ? 'l-err' : '', line || ' '));
      if (atEnd || first) box.scrollTop = box.scrollHeight;
    }

    window.shell.onChange((id) => {
      if (id === site.key) {
        ctx.lastLog = null;
        loadLog();
      }
    });
    api.onState(paint);
    api.getState().then(paint);
    setInterval(loadLog, 2000);
    loadLog();
  }

  SITES.forEach(build);
})();
