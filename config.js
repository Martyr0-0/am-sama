// Where A.M Sama finds everything it switches on and off. If you move a project, change its path here.
const path = require('path');
const os = require('os');

const HOME = os.homedir();
const APPDATA = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');

module.exports = {
  // node.exe runs the hub's dev runner (tools/dev.js), which restarts the hub whenever its code is edited
  node: 'node',
  hub: {
    dir: path.join(HOME, 'am-hub'),
    token: path.join(APPDATA, 'A.M Hub', 'admin.token'), // the hub writes this; only programs running as you can read it
    adminPort: 8801, // the hub's owner-only door (never on the internet)
  },
  chan: {
    dir: path.join(HOME, 'ai-companion'),
    exe: path.join(HOME, 'ai-companion', 'node_modules', 'electron', 'dist', 'electron.exe'),
  },
  san: {
    dir: path.join(HOME, 'am-san'),
    exe: path.join(HOME, 'am-san', 'dist', 'win-unpacked', 'A.M San.exe'),
  },
  // small websites: each has its own server on this PC, and its own Tailscale Funnel door (Funnel allows 443, 8443, 10000;
  // the A.M website keeps 443)
  sites: {
    memorial: {
      dir: path.join(HOME, 'in-loving-memory'),
      script: 'serve.js',
      port: 8810,
      https: 8443,
    },
    nocturne: {
      dir: path.join(HOME, 'nocturne'),
      script: 'server.js',
      port: 8820,
      https: 10000,
      ownerPort: 8821, // the owner page, this PC only
      ownerToken: path.join(APPDATA, 'Nocturne', 'owner.token'),
    },
  },
  ollama: {
    app: path.join(LOCAL, 'Programs', 'Ollama', 'ollama app.exe'),
    url: 'http://127.0.0.1:11434',
    log: path.join(LOCAL, 'Ollama', 'server.log'),
  },
  tailscale: {
    cli: ['C:\\Program Files\\Tailscale\\tailscale.exe', 'C:\\Program Files (x86)\\Tailscale\\tailscale.exe'],
    gui: ['C:\\Program Files\\Tailscale\\tailscale-ipn.exe', 'C:\\Program Files (x86)\\Tailscale\\tailscale-ipn.exe'],
  },
};
