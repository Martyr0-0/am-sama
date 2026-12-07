# A.M Sama

**The control room for the A.M family: one window to switch every service on and off.**

![Electron](https://img.shields.io/badge/Electron-desktop-47848F?logo=electron&logoColor=white)
![Version](https://img.shields.io/badge/version-1.1.0-blue)

A.M Sama is a small Electron shell with a sidebar of modules and a Home page of status tiles.

## Features

- **Switches** for the A.M Hub, the public website, the local model server, A.M Chan and A.M San
- **Live status** of each service, including the Tailscale connection
- **Console panel** that follows each service's log
- **Memorial module** that runs and publishes the *In Loving Memory* site
- **Nocturne module** for the personal site and its owner page
- **Desktop launcher** built from `tools/launcher.cs`

## Getting started

Requirements: Windows and Node.js with npm. The other A.M projects should sit next to this folder,
or their paths can be changed in `config.js`.

```bash
npm install
npm start
```

Build the desktop launcher with:

```bash
npm run launcher
```

## Project layout

| Path | What it does |
|------|--------------|
| `main.js` | window and IPC |
| `services.js` | starting, stopping and checking each service |
| `config.js` | paths and ports |
| `renderer/` | the interface |
| `tools/` | launcher source and build script |
