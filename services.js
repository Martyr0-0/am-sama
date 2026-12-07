// The low-level side of A.M Sama: checking what is running, and starting and stopping each thing.
//
// Everything A.M Sama starts runs on its own (detached), so closing A.M Sama leaves it all as it is.
// What a started program prints goes into a log file in A.M Sama's data folder, which the console panel shows.
'use strict';
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const cfg = require('./config');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => {
  try {
    return !!p && fs.existsSync(p);
  } catch {
    return false;
  }
};
const firstExisting = (list) => list.find(exists) || null;
const samePath = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// ---------------------------------------------------------------- logs
let logDir = '';
function setLogDir(dir) {
  logDir = dir;
  fs.mkdirSync(dir, { recursive: true });
}
const logFile = (name) => (name === 'ollama' ? cfg.ollama.log : path.join(logDir, `${name}.log`));
function note(name, line) {
  try {
    fs.appendFileSync(logFile(name), `[A.M Sama ${new Date().toLocaleTimeString()}] ${line}\n`);
  } catch {}
}
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
function readLog(name, max = 60000) {
  const file = logFile(name);
  try {
    const st = fs.statSync(file);
    const len = Math.min(st.size, max);
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(file, 'r');
    try {
      fs.readSync(fd, buf, 0, len, st.size - len);
    } finally {
      fs.closeSync(fd);
    }
    let text = buf.toString('utf8').replace(ANSI, '').replace(/\r\n?/g, '\n');
    if (st.size > len) text = text.slice(text.indexOf('\n') + 1); // drop the cut-off first line
    return text;
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------- starting programs
function cleanEnv(extra) {
  const env = { ...process.env, ...(extra || {}) };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}
// starts a program on its own, with its output going to logs/<name>.log
function launch(name, exe, args, cwd, env) {
  const file = logFile(name);
  try {
    if (fs.statSync(file).size > 2e6) fs.truncateSync(file, 0); // keep logs small
  } catch {}
  note(name, `starting ${path.basename(exe)}`);
  const fd = fs.openSync(file, 'a');
  try {
    const child = spawn(exe, args, { cwd, detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env: cleanEnv(env) });
    child.on('error', (e) => note(name, `could not start: ${e.message}`));
    child.unref();
  } finally {
    fs.closeSync(fd);
  }
}
// starts a program on its own with no log (tray apps, windows that hand off to a running copy)
function launchQuiet(exe, args, cwd) {
  const child = spawn(exe, args || [], { cwd: cwd || path.dirname(exe), detached: true, windowsHide: false, stdio: 'ignore', env: cleanEnv() });
  child.on('error', () => {});
  child.unref();
}

function run(exe, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(exe, args, { windowsHide: true, timeout }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), out: `${stdout || ''}${stderr || ''}`.trim() });
    });
  });
}

// ---------------------------------------------------------------- what is running
// [{ Id, Path }] for processes with these names (no .exe)
async function listProcesses(names) {
  const list = names.map((n) => `'${String(n).replace(/'/g, "''")}'`).join(',');
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Get-Process -Name ${list} -ErrorAction SilentlyContinue | Select-Object Id,Path | ConvertTo-Json -Compress`], 10000);
  try {
    const j = JSON.parse(r.stdout.trim() || '[]');
    return (Array.isArray(j) ? j : [j]).filter((p) => p && p.Id);
  } catch {
    return [];
  }
}
const exeName = (exe) => path.basename(exe, path.extname(exe));
async function pidsFor(exe) {
  return (await listProcesses([exeName(exe)])).filter((p) => samePath(p.Path, exe)).map((p) => p.Id);
}
// asks politely first (like clicking X), then forces it after a few seconds
async function stopExe(exe, name) {
  let pids = await pidsFor(exe);
  if (!pids.length) return;
  if (name) note(name, 'stopping');
  const pidArgs = (ids) => ids.flatMap((id) => ['/PID', String(id)]);
  await run('taskkill', [...pidArgs(pids), '/T']);
  for (let i = 0; i < 8; i++) {
    await sleep(800);
    pids = await pidsFor(exe);
    if (!pids.length) return;
  }
  await run('taskkill', [...pidArgs(pids), '/T', '/F']);
}

// ---------------------------------------------------------------- talking to local servers
function request({ host = '127.0.0.1', port, route, method = 'GET', headers = {}, body, timeout = 4000 }) {
  return new Promise((resolve) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      { host, port, path: route, method, timeout, headers: { ...headers, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } },
      (res) => {
        let s = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (s += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(s);
          } catch {}
          resolve({ status: res.statusCode, json });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => resolve({ status: 0, json: null }));
    req.end(data || undefined);
  });
}

// ----- the hub (through its owner-only door) -----
function hubToken() {
  try {
    const t = fs.readFileSync(cfg.hub.token, 'utf8').trim();
    return /^[a-f0-9]{64}$/.test(t) ? t : '';
  } catch {
    return '';
  }
}
async function hubCall(route, body, timeout = 4000) {
  const token = hubToken();
  if (!token) return null;
  const r = await request({ port: cfg.hub.adminPort, route, method: 'POST', headers: { 'X-AM-Admin': token }, body: body || {}, timeout });
  return r.status === 200 ? r.json : null;
}
const hubDevScript = () => path.join(cfg.hub.dir, 'tools', 'dev.js');
const hubElectron = () => path.join(cfg.hub.dir, 'node_modules', 'electron', 'dist', 'electron.exe');
const aiLinkScript = () => path.join(cfg.hub.dir, 'tools', 'ai-link.ps1');
function startHub() {
  const script = aiLinkScript().replace(/'/g, "''");
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File','"${script}"'`], 15000);
}
async function stopHub() {
  note('hub', 'stopping');
  if (await hubCall('/admin/quit')) {
    for (let i = 0; i < 25; i++) {
      await sleep(600);
      if (!(await hubCall('/admin/state', {}, 1500))) return; // it closed the internet door and quit
    }
  }
  // it didn't quit by itself: stop the dev runner and the hub's window process
  const script = hubDevScript().replace(/'/g, "''");
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${script}*' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }`], 15000);
  const left = await pidsFor(hubElectron());
  if (left.length) await run('taskkill', [...left.flatMap((id) => ['/PID', String(id)]), '/T', '/F']);
  // the door may still be open if the hub never got to close it (443 only: the memorial's door is its own switch)
  const ts = firstExisting(cfg.tailscale.cli);
  if (ts && (await funnelOpen(443))) await run(ts, ['funnel', '--https=443', 'off'], 20000);
}
// A hub that is running but not answering (e.g. it crashed while loading) holds the "only one hub" lock and blocks every new
// start. Clears it out. Only call this when the hub's door is not answering.
async function clearStaleHub() {
  const script = hubDevScript().replace(/'/g, "''");
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${script}*' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }`], 15000);
  const left = await pidsFor(hubElectron());
  if (left.length) {
    note('hub', 'cleared a hub that was stuck (running but not answering)');
    await run('taskkill', [...left.flatMap((id) => ['/PID', String(id)]), '/T', '/F']);
  }
}
// where a log ends now, and what has been written to it since
function logSize(name) {
  try {
    return fs.statSync(logFile(name)).size;
  } catch {
    return 0;
  }
}
function logSince(name, offset) {
  try {
    const fd = fs.openSync(logFile(name), 'r');
    try {
      const size = fs.fstatSync(fd).size;
      if (size <= offset) return '';
      const buf = Buffer.alloc(Math.min(size - offset, 200000));
      fs.readSync(fd, buf, 0, buf.length, offset);
      return buf.toString('utf8').replace(ANSI, '');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}
function openHubWindow() {
  launchQuiet(hubElectron(), [path.join(cfg.hub.dir, 'panel.js')], cfg.hub.dir);
}

// ----- Ollama -----
const ollamaAddr = () => {
  const u = new URL(cfg.ollama.url);
  return { host: u.hostname, port: Number(u.port) || 11434 };
};
async function ollamaStatus() {
  const r = await request({ ...ollamaAddr(), route: '/api/ps', timeout: 2500 });
  if (r.status !== 200) return { up: false, models: [] };
  return { up: true, models: ((r.json && r.json.models) || []).map((m) => m.name) };
}
const startOllama = () => launchQuiet(cfg.ollama.app, [], path.dirname(cfg.ollama.app));
const stopOllama = () => run('taskkill', ['/IM', 'ollama app.exe', '/IM', 'ollama.exe', '/T', '/F']);

// ----- Tailscale -----
async function tailscaleStatus() {
  const exe = firstExisting(cfg.tailscale.cli);
  if (!exe) return { installed: false, state: 'NotInstalled', dnsName: '' };
  const r = await run(exe, ['status', '--json'], 10000);
  try {
    const j = JSON.parse(r.stdout);
    return { installed: true, state: j.BackendState || 'Unknown', dnsName: ((j.Self && j.Self.DNSName) || '').replace(/\.$/, '') };
  } catch {
    return { installed: true, state: 'Unknown', dnsName: '' };
  }
}
function openTailscale() {
  const gui = firstExisting(cfg.tailscale.gui);
  if (gui) launchQuiet(gui);
}
// is a Funnel door open on this https port? null when Tailscale can't say
async function funnelOpen(https) {
  const exe = firstExisting(cfg.tailscale.cli);
  if (!exe) return null;
  const r = await run(exe, ['funnel', 'status', '--json'], 10000);
  try {
    const j = JSON.parse(r.stdout || '{}');
    return !!(j.TCP && j.TCP[String(https)]);
  } catch {
    return null;
  }
}

// ----- the small websites (In Loving Memory, Nocturne): each is one node server with its own Funnel door -----
// key is 'memorial' or 'nocturne' (see config.js sites)
const site = (key) => cfg.sites[key];
function siteUp(key) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: site(key).port, path: '/', timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}
function startSite(key) {
  const s = site(key);
  launch(key, cfg.node, [path.join(s.dir, s.script)], s.dir);
}
// stops whichever node.exe is listening on the site's port (and nothing else)
async function stopSite(key) {
  note(key, 'stopping');
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-NetTCPConnection -LocalPort ${Number(site(key).port)} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.Name -eq 'node') { Stop-Process -Id $p.Id -Force } }`], 15000);
}
async function siteDoor(key, on) {
  const s = site(key);
  const exe = firstExisting(cfg.tailscale.cli);
  if (!exe) throw new Error("Tailscale isn't installed.");
  const args = on ? ['funnel', '--bg', '--yes', `--https=${s.https}`, String(s.port)] : ['funnel', `--https=${s.https}`, 'off'];
  note(key, on ? `opening the internet door (Tailscale Funnel, port ${s.https})` : 'closing the internet door');
  const r = await run(exe, args, 30000);
  if (r.out) note(key, r.out.split('\n')[0].slice(0, 300));
  const open = await funnelOpen(s.https);
  if (open !== on) throw new Error(`Tailscale Funnel didn't ${on ? 'open' : 'close'}: ${(r.out || 'no answer').slice(0, 240)}`);
}
function memorialReseal() {
  return run(cfg.node, [path.join(site('memorial').dir, 'tools', 'seal.js')], 60000);
}
// Nocturne's owner page: its private key, and how many requests are waiting
function nocturneOwnerToken() {
  try {
    const t = fs.readFileSync(site('nocturne').ownerToken, 'utf8').trim();
    return /^[a-f0-9]{64}$/.test(t) ? t : '';
  } catch {
    return '';
  }
}
function nocturneSummary() {
  const t = nocturneOwnerToken();
  if (!t) return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: site('nocturne').ownerPort, path: '/api/owner/summary', timeout: 2500, headers: { 'X-Noc-Owner': t } }, (res) => {
      let s = '';
      res.on('data', (c) => (s += c));
      res.on('end', () => {
        try {
          resolve(res.statusCode === 200 ? JSON.parse(s) : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

module.exports = {
  sleep, exists, samePath, setLogDir, readLog, logDir: () => logDir, note,
  launch, listProcesses, pidsFor, stopExe,
  hubCall, startHub, stopHub, openHubWindow, clearStaleHub, logSize, logSince,
  ollamaStatus, startOllama, stopOllama,
  tailscaleStatus, openTailscale, funnelOpen,
  siteUp, startSite, stopSite, siteDoor, memorialReseal, nocturneOwnerToken, nocturneSummary,
};
