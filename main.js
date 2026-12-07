// A.M Sama: the control room. One switch per service, a live view of what each one prints, and nothing else.
//
//   Website   the A.M Chan site and phone app, open to the internet through Tailscale Funnel (needs the hub)
//   Hub       the server behind the website; runs in dev mode, so it restarts itself when its code is edited
//   AI brain  Ollama, which every A.M needs to answer
//   A.M Chan  the desktop companion on this PC
//   A.M San   the screen agent
//   Memorial  "In Loving Memory", the ARG site: its own small server, and its own Funnel door on port 8443
//   Nocturne  the personal site (directory, status, changes, one login, requests): server + Funnel door on port 10000
//
// Closing A.M Sama leaves everything exactly as it is.
'use strict';
const { app, BrowserWindow, ipcMain, shell, clipboard } = require('electron');
const path = require('path');
const cfg = require('./config');
const S = require('./services');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
app.setPath('userData', path.join(app.getPath('appData'), 'A.M Sama'));
S.setLogDir(path.join(app.getPath('userData'), 'logs'));

// One name for Windows, so the taskbar pin, the Start menu entry and the running window are all the same "A.M Sama"
// (without it, pinning the window pins a bare "Electron" that opens nothing).
const APP_ID = 'AM.Sama';
const ICON_ICO = path.join(__dirname, 'build', 'icon.ico');
app.setAppUserModelId(APP_ID);
function startMenuShortcut() {
  if (process.platform !== 'win32') return;
  try {
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'A.M Sama.lnk');
    shell.writeShortcutLink(lnk, require('fs').existsSync(lnk) ? 'replace' : 'create', {
      target: process.execPath, args: `"${__dirname}"`, cwd: __dirname, icon: ICON_ICO, iconIndex: 0,
      appUserModelId: APP_ID, description: 'A.M Sama: switch your servers on and off',
    });
  } catch {}
}

const SITES = Object.keys(cfg.sites); // the small websites: 'memorial', 'nocturne'
const KEYS = ['website', 'hub', 'ollama', 'chan', 'san', ...SITES, ...SITES.map((k) => k + 'Web')];
const siteState = (k) => ({ up: false, busy: '', error: '', port: cfg.sites[k].port });
const doorState = (k) => ({ on: null, busy: '', error: '', url: '', port: cfg.sites[k].https });
const state = {
  website: { on: false, busy: '', error: '', url: '', note: '', keepOn: false },
  hub: { up: false, busy: '', error: '', talking: 0, waiting: 0, ownerBusy: false, pendingAccounts: 0, pendingDevices: 0, slots: 2 },
  ollama: { up: false, busy: '', error: '', models: [] },
  chan: { up: false, busy: '', error: '' },
  san: { up: false, busy: '', error: '' },
  memorial: siteState('memorial'),
  memorialWeb: doorState('memorial'),
  nocturne: { ...siteState('nocturne'), openRequests: null },
  nocturneWeb: doorState('nocturne'),
  tailscale: { installed: false, state: 'Unknown', dnsName: '' },
  found: {
    hub: S.exists(path.join(cfg.hub.dir, 'tools', 'dev.js')),
    ollama: S.exists(cfg.ollama.app),
    chan: S.exists(cfg.chan.exe),
    san: S.exists(cfg.san.exe),
  },
  paths: { hub: cfg.hub.dir, ollama: cfg.ollama.app, chan: cfg.chan.exe, san: cfg.san.exe },
  ready: false,
};
for (const k of SITES) {
  state.found[k] = S.exists(path.join(cfg.sites[k].dir, cfg.sites[k].script));
  state.paths[k] = cfg.sites[k].dir;
}

let win = null;
const push = () => {
  if (win && !win.isDestroyed()) win.webContents.send('state', state);
};

// ---------------------------------------------------------------- watching
let hubWentDown = false;
let fastRunning = false;
async function pollFast() {
  if (fastRunning) return;
  fastRunning = true;
  try {
    const [o, snap, ...ups] = await Promise.all([S.ollamaStatus(), S.hubCall('/admin/state', {}, 3000), ...SITES.map(S.siteUp)]);
    SITES.forEach((k, i) => (state[k].up = ups[i]));
    state.ollama.up = o.up;
    state.ollama.models = o.models;
    state.hub.up = !!snap;
    if (snap) {
      const q = snap.queue || {};
      state.hub.talking = (q.running || []).length;
      state.hub.waiting = (q.waiting || []).length;
      state.hub.ownerBusy = !!q.ownerBusy;
      state.hub.slots = q.slots || 2;
      state.hub.pendingAccounts = (snap.accounts || []).filter((a) => a.status === 'pending').length;
      state.hub.pendingDevices = (snap.devices || []).filter((d) => d.status === 'pending').length;
      state.website.on = !!snap.sharing;
      state.website.note = snap.note || '';
      if (snap.tailscale) state.tailscale = { installed: !!snap.tailscale.installed, state: snap.tailscale.state || 'Unknown', dnsName: snap.tailscale.dnsName || '' };
    } else {
      state.website.on = false;
      state.website.note = '';
    }
    state.website.url = state.tailscale.dnsName ? `https://${state.tailscale.dnsName}` : '';

    // Keep the website on through hub restarts: an edit to the hub's code restarts it, and the hub always comes back with
    // sharing OFF. Only a restart turns it back on; switching it off in the hub's own window is respected.
    if (state.website.keepOn && !state.website.busy && !state.hub.busy) {
      if (!snap) hubWentDown = true;
      else if (hubWentDown) {
        hubWentDown = false;
        if (!snap.sharing) {
          S.note('hub', 'the hub restarted: turning the website back on');
          setWebsite(true);
        }
      } else if (!snap.sharing) state.website.keepOn = false;
    }
    state.ready = true;
    push();
  } finally {
    fastRunning = false;
  }
}

let slowRunning = false;
let slowTick = 0;
async function pollSlow() {
  if (slowRunning) return;
  slowRunning = true;
  try {
    const procs = await S.listProcesses(['electron', path.basename(cfg.san.exe, '.exe')]);
    state.chan.up = procs.some((p) => S.samePath(p.Path, cfg.chan.exe));
    state.san.up = procs.some((p) => S.samePath(p.Path, cfg.san.exe));
    // the hub reports Tailscale itself while it runs; otherwise ask Tailscale now and then
    if (!state.hub.up && slowTick++ % 3 === 0) {
      state.tailscale = await S.tailscaleStatus();
      state.website.url = state.tailscale.dnsName ? `https://${state.tailscale.dnsName}` : '';
    }
    for (const k of SITES) {
      if (!state.found[k]) continue;
      const open = await S.funnelOpen(cfg.sites[k].https);
      if (open !== null) state[k + 'Web'].on = open;
      state[k + 'Web'].url = state.tailscale.dnsName ? `https://${state.tailscale.dnsName}:${cfg.sites[k].https}` : '';
    }
    if (state.nocturne.up) {
      const sum = await S.nocturneSummary();
      state.nocturne.openRequests = sum ? sum.open : null;
    }
    push();
  } finally {
    slowRunning = false;
  }
}
const refresh = async () => {
  await pollFast();
  await pollSlow();
};

// ---------------------------------------------------------------- switching
async function waitUntil(check, ms, every = 700) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await S.sleep(every);
  }
  return false;
}
async function busy(key, label, fn) {
  if (state[key].busy) return;
  state[key].busy = label;
  state[key].error = '';
  push();
  try {
    await fn();
  } catch (err) {
    state[key].error = (err && err.message) || 'Something went wrong.';
  } finally {
    state[key].busy = '';
    await refresh();
  }
}

// a line in the hub's log that means this start has failed
const HUB_FAILED = /App threw an error during load|\[dev\] the hub stopped/;
async function hubOn() {
  if (await S.hubCall('/admin/state')) return;
  if (!state.found.hub) throw new Error(`Can't find the hub at ${cfg.hub.dir}`);
  await S.clearStaleHub(); // a stuck copy would block this one
  const from = S.logSize('hub');
  S.startHub();
  let crash = '';
  const ok = await waitUntil(async () => {
    const out = S.logSince('hub', from);
    if (HUB_FAILED.test(out)) {
      // the first line that names the actual error, e.g. "ReferenceError: x is not defined"
      crash = (out.split('\n').find((l) => /^\s*\w*Error\b|^\s*Error:/.test(l)) || 'its code has an error').trim();
      return true;
    }
    return !!(await S.hubCall('/admin/state', {}, 1500));
  }, 60000, 1000);
  if (crash) throw new Error(`The hub crashed while starting: ${crash.slice(0, 200)}. It starts again by itself once the code is fixed.`);
  if (!ok) throw new Error("The hub didn't start within a minute. Its log in the console below says why.");
}
async function ollamaOn() {
  if ((await S.ollamaStatus()).up) return;
  if (!state.found.ollama) throw new Error(`Can't find Ollama at ${cfg.ollama.app}`);
  S.startOllama();
  if (!(await waitUntil(async () => (await S.ollamaStatus()).up, 40000))) throw new Error("Ollama didn't start.");
}

function setWebsite(on) {
  return busy('website', on ? 'opening' : 'closing', async () => {
    if (!on) {
      state.website.keepOn = false;
      if (state.hub.up && !(await S.hubCall('/admin/sharing', { on: false }, 30000))) throw new Error("The hub didn't answer.");
      return;
    }
    // the website needs the hub, and she can't answer anyone without the AI
    const ai = state.ollama.up ? Promise.resolve() : busy('ollama', 'starting', ollamaOn);
    if (!(await S.hubCall('/admin/state'))) {
      state.hub.busy = 'starting';
      push();
      try {
        await hubOn();
      } finally {
        state.hub.busy = '';
      }
    }
    const snap = await S.hubCall('/admin/sharing', { on: true }, 60000);
    if (!snap) throw new Error("The hub didn't answer. Turn it off and on again.");
    state.website.keepOn = !!snap.sharing;
    hubWentDown = false;
    await ai;
  });
}

// ----- the small websites: the server switch, and the internet switch (which starts the server first) -----
async function siteOn(k) {
  if (await S.siteUp(k)) return;
  if (!state.found[k]) throw new Error(`Can't find the site at ${cfg.sites[k].dir}`);
  S.startSite(k);
  if (!(await waitUntil(() => S.siteUp(k), 15000, 600))) throw new Error("The site's server didn't start. Its log below says why.");
}
function setSiteWeb(k, on) {
  return busy(k + 'Web', on ? 'opening' : 'closing', async () => {
    if (!on) return S.siteDoor(k, false);
    if (!(await S.siteUp(k))) {
      state[k].busy = 'starting';
      push();
      try {
        await siteOn(k);
      } finally {
        state[k].busy = '';
      }
    }
    const ts = await S.tailscaleStatus();
    state.tailscale = ts;
    if (!ts.installed) throw new Error("Tailscale isn't installed.");
    if (ts.state !== 'Running') throw new Error('Tailscale is not connected. Open Tailscale and sign in, then try again.');
    await S.siteDoor(k, true);
  });
}
function setSite(k, on) {
  return on
    ? busy(k, 'starting', () => siteOn(k))
    : busy(k, 'stopping', async () => {
        // a door to a server that is off just shows an error page, so it closes too
        if (await S.funnelOpen(cfg.sites[k].https)) await S.siteDoor(k, false);
        await S.stopSite(k);
        await waitUntil(async () => !(await S.siteUp(k)), 8000, 500);
      });
}

function setService(key, on) {
  if (SITES.includes(key)) return setSite(key, on);
  if (key.endsWith('Web') && SITES.includes(key.slice(0, -3))) return setSiteWeb(key.slice(0, -3), on);
  switch (key) {
    case 'website':
      return setWebsite(on);
    case 'hub':
      return on
        ? busy('hub', 'starting', hubOn)
        : busy('hub', 'stopping', async () => {
            state.website.keepOn = false;
            await S.stopHub();
          });
    case 'ollama':
      return on
        ? busy('ollama', 'starting', ollamaOn)
        : busy('ollama', 'stopping', async () => {
            await S.stopOllama();
            await waitUntil(async () => !(await S.ollamaStatus()).up, 10000);
          });
    case 'chan':
    case 'san': {
      const c = cfg[key];
      return on
        ? busy(key, 'starting', async () => {
            if (!state.found[key]) throw new Error(`Can't find it at ${c.exe}`);
            if (key === 'chan') S.launch('chan', c.exe, [c.dir], c.dir);
            else S.launch('san', c.exe, [], path.dirname(c.exe));
            if (!(await waitUntil(async () => (await S.pidsFor(c.exe)).length > 0, 20000, 1500))) throw new Error("It didn't start. Check its log below.");
          })
        : busy(key, 'stopping', () => S.stopExe(c.exe, key));
    }
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------- the window
ipcMain.handle('state:get', () => state);
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('service:set', (_e, key, on) => {
  if (KEYS.includes(key)) setService(key, !!on); // runs in the background; progress arrives as state updates
  return state;
});
ipcMain.handle('logs:get', (_e, key) => (['hub', 'ollama', 'chan', 'san', ...SITES].includes(key) ? S.readLog(key) : ''));
ipcMain.handle('site:preview', (_e, k) => {
  if (SITES.includes(k) && state[k].up) shell.openExternal(`http://127.0.0.1:${cfg.sites[k].port}/`);
});
ipcMain.handle('site:open', (_e, k) => {
  if (SITES.includes(k) && /^https:\/\/[\w.-]+:\d+$/.test(state[k + 'Web'].url)) shell.openExternal(state[k + 'Web'].url + '/');
});
ipcMain.handle('site:copy', (_e, k) => {
  if (SITES.includes(k) && state[k + 'Web'].url) clipboard.writeText(state[k + 'Web'].url + '/');
});
ipcMain.handle('memorial:readme', () => shell.openPath(path.join(cfg.sites.memorial.dir, 'README.md')));
// signs this PC's browser in to Nocturne's owner page with its private key (the page only exists on 127.0.0.1)
ipcMain.handle('nocturne:owner', () => {
  const t = S.nocturneOwnerToken();
  if (state.nocturne.up && t) shell.openExternal(`http://127.0.0.1:${cfg.sites.nocturne.ownerPort}/enter?key=${t}`);
});
ipcMain.handle('memorial:reseal', async () => {
  const r = await S.memorialReseal();
  S.note('memorial', r.ok ? `resealed the deep layer: ${r.out.split('\n').pop()}` : `reseal failed: ${r.out.slice(0, 300)}`);
  return { ok: r.ok, out: r.out.slice(0, 400) };
});
ipcMain.handle('logs:folder', () => shell.openPath(S.logDir()));
ipcMain.handle('hub:dashboard', () => {
  if (state.hub.up) S.openHubWindow();
});
ipcMain.handle('website:open', () => {
  if (/^https:\/\/[\w.-]+$/.test(state.website.url)) shell.openExternal(state.website.url);
});
ipcMain.handle('website:copy', () => {
  if (state.website.url) clipboard.writeText(state.website.url);
});
ipcMain.handle('tailscale:open', () => S.openTailscale());
ipcMain.handle('folder:open', (_e, key) => {
  const dir = { hub: cfg.hub.dir, chan: cfg.chan.dir, san: cfg.san.dir, ollama: path.dirname(cfg.ollama.app), memorial: cfg.sites.memorial.dir, nocturne: cfg.sites.nocturne.dir }[key];
  if (dir) shell.openPath(dir);
});

function createWindow() {
  win = new BrowserWindow({
    width: 1080,
    height: 780,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#0a0b14',
    title: 'A.M Sama',
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0a0b14', symbolColor: '#e8dcf5', height: 48 },
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (process.platform === 'win32') {
    // what Windows pins when you right-click the taskbar icon and choose "Pin to taskbar"
    win.setAppDetails({ appId: APP_ID, appIconPath: ICON_ICO, appIconIndex: 0, relaunchCommand: `"${process.execPath}" "${__dirname}"`, relaunchDisplayName: 'A.M Sama' });
  }
  win.once('ready-to-show', () => win.show());
  // testing only: SAMA_SHOT=path saves a picture of the window a few seconds after it opens, then quits
  if (process.env.SAMA_SHOT) {
    setTimeout(async () => {
      if (process.env.SAMA_SHOT_VIEW) {
        await win.webContents.executeJavaScript(`window.shell.go(${JSON.stringify(process.env.SAMA_SHOT_VIEW)})`);
        await new Promise((r) => setTimeout(r, 1200));
      }
      require('fs').writeFileSync(process.env.SAMA_SHOT, (await win.webContents.capturePage()).toPNG());
      app.quit();
    }, Number(process.env.SAMA_SHOT_MS) || 7000);
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => (win = null));
}

app.whenReady().then(() => {
  startMenuShortcut();
  createWindow();
  refresh();
  setInterval(pollFast, 2500);
  setInterval(pollSlow, 6000);
});
app.on('second-instance', () => {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.focus();
});
app.on('window-all-closed', () => app.quit());
