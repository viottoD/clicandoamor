'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, net } = require('electron');
const path = require('path');
const fs = require('fs');

const safeId = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '');
const safeName = (n) => String(n || 'Projeto').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 70) || 'Projeto';

// Pasta dos projetos: escolhida pela pessoa (guardada em config.json) ou Documentos\Cronos\projetos
let cfg = null;
const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
function loadCfg() {
  if (cfg) return cfg;
  try { cfg = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch { cfg = {}; }
  return cfg;
}
function saveCfg() {
  fs.mkdirSync(path.dirname(cfgFile()), { recursive: true });
  fs.writeFileSync(cfgFile(), JSON.stringify(cfg, null, 1));
}
const defaultDir = () => path.join(app.getPath('documents'), 'Cronos', 'projetos');
const projDir = () => loadCfg().projDir || defaultDir();
const trashDir = () => path.join(projDir(), 'lixeira');
const fileOf = new Map(); // id do projeto -> nome do arquivo na pasta
const fileNameFor = (p) => `${safeName(p.name)} [${safeId(p.id)}].cronos`;

function ensureDirs() {
  fs.mkdirSync(projDir(), { recursive: true });
}

function scanProjects() {
  ensureDirs();
  fileOf.clear();
  const out = [];
  for (const f of fs.readdirSync(projDir())) {
    if (!f.toLowerCase().endsWith('.cronos')) continue;
    try {
      const p = JSON.parse(fs.readFileSync(path.join(projDir(), f), 'utf8'));
      if (!p || !p.id || fileOf.has(p.id)) continue;
      fileOf.set(p.id, f);
      out.push({ id: p.id, name: p.name, kind: p.kind, start: p.start, updated: p.updated, summary: p.summary || null });
    } catch { /* arquivo corrompido: ignora */ }
  }
  return out;
}

let win = null;
let pendingFile = null;

// ---------- Atualização automática ----------
const UPDATE_URL = 'https://github.com/viottoD/clicandoamor/releases/download/cronos-ultima';
const RELEASE_PAGE = 'https://github.com/viottoD/clicandoamor/releases/tag/cronos-ultima';
const isPortable = !!process.env.PORTABLE_EXECUTABLE_DIR;
let updater = null;
let updateInfo = null;

const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
const newer = (a, b) => {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
};

function setupUpdates() {
  if (!app.isPackaged) return;
  if (!isPortable) {
    updater = require('electron-updater').autoUpdater;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = true;
    updater.on('download-progress', (p) => send('update:progress', Math.round(p.percent || 0)));
    updater.on('update-downloaded', () => {
      send('update:ready');
      setTimeout(() => updater.quitAndInstall(true, true), 1800);
    });
    updater.on('error', (e) => send('update:error', String((e && e.message) || e)));
  }
  setTimeout(() => checkUpdates(false), 4000);
  setInterval(() => checkUpdates(false), 30 * 60 * 1000);
}

async function checkUpdates(manual) {
  if (!app.isPackaged) return { status: 'dev' };
  try {
    let version = null;
    if (updater) {
      const r = await updater.checkForUpdates();
      version = r && r.updateInfo ? r.updateInfo.version : null;
    } else {
      const res = await net.fetch(UPDATE_URL + '/latest.yml', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const m = (await res.text()).match(/^version:\s*['"]?([\d.]+)/m);
      version = m ? m[1] : null;
    }
    if (version && newer(version, app.getVersion())) {
      updateInfo = { version, portable: !updater };
      send('update:available', updateInfo);
      return { status: 'available', ...updateInfo };
    }
    return { status: 'none', version: app.getVersion() };
  } catch (e) {
    if (manual) return { status: 'error', message: String((e && e.message) || e) };
    return { status: 'error' };
  }
}

ipcMain.handle('update:check', () => checkUpdates(true));
ipcMain.handle('update:install', async () => {
  if (!updateInfo) return false;
  if (!updater) { shell.openExternal(RELEASE_PAGE); return true; }
  updater.downloadUpdate().catch((e) => send('update:error', String((e && e.message) || e)));
  return true;
});

const THEMES = {
  dark: { color: '#00000000', symbolColor: '#c9cdd6', height: 40 },
  light: { color: '#00000000', symbolColor: '#3b4150', height: 40 },
};


function fileFromArgv(argv) {
  return argv.find((a) => /\.(cronos|xml|json)$/i.test(a) && fs.existsSync(a)) || null;
}

function readFilePayload(file) {
  return { name: path.basename(file), path: file, content: fs.readFileSync(file, 'utf8') };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#0e1014',
    title: 'Cronos',
    icon: path.join(__dirname, 'src', 'img', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : THEMES.dark,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools();
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const f = fileFromArgv(argv);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (f) win.webContents.send('file:opened', readFilePayload(f));
    }
  });

  app.whenReady().then(() => {
    ensureDirs();
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
      ]));
    } else {
      Menu.setApplicationMenu(null);
    }
    pendingFile = fileFromArgv(process.argv);
    createWindow();
    setupUpdates();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}

// ---------- IPC ----------
ipcMain.handle('app:info', () => ({ version: app.getVersion(), dataDir: projDir(), platform: process.platform }));

ipcMain.handle('app:pendingFile', () => {
  if (!pendingFile) return null;
  const f = pendingFile; pendingFile = null;
  try { return readFilePayload(f); } catch { return null; }
});

ipcMain.handle('app:theme', (_e, theme) => {
  if (win && process.platform !== 'darwin' && win.setTitleBarOverlay) {
    try { win.setTitleBarOverlay(THEMES[theme] || THEMES.dark); } catch { /* sem overlay */ }
  }
  if (win) win.setBackgroundColor(theme === 'light' ? '#f5f6f8' : '#0e1014');
});

ipcMain.handle('app:openDataDir', () => { ensureDirs(); return shell.openPath(projDir()); });

ipcMain.handle('folder:get', () => projDir());

ipcMain.handle('folder:choose', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Escolha a pasta onde os projetos serão salvos',
    defaultPath: projDir(),
    buttonLabel: 'Usar esta pasta',
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const dest = r.filePaths[0];
  const from = projDir();
  if (path.resolve(dest) === path.resolve(from)) return dest;
  fs.mkdirSync(dest, { recursive: true });
  // leva os projetos atuais para a pasta nova (sem apagar os da pasta antiga)
  const there = new Set();
  for (const f of fs.readdirSync(dest)) {
    if (!f.toLowerCase().endsWith('.cronos')) continue;
    try { there.add(JSON.parse(fs.readFileSync(path.join(dest, f), 'utf8')).id); } catch { /* ignora */ }
  }
  scanProjects();
  for (const [id, f] of fileOf) {
    if (!there.has(id)) fs.copyFileSync(path.join(from, f), path.join(dest, f));
  }
  loadCfg().projDir = dest;
  saveCfg();
  scanProjects();
  return dest;
});

ipcMain.handle('projects:list', () => scanProjects());

ipcMain.handle('projects:load', (_e, id) => {
  if (!fileOf.has(id)) scanProjects();
  const f = fileOf.get(id);
  return f ? JSON.parse(fs.readFileSync(path.join(projDir(), f), 'utf8')) : null;
});

ipcMain.handle('projects:save', (_e, project) => {
  ensureDirs();
  if (!fileOf.has(project.id)) scanProjects();
  const old = fileOf.get(project.id);
  const target = fileNameFor(project);
  const full = path.join(projDir(), target);
  const tmp = full + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(project, null, 1), 'utf8');
  fs.renameSync(tmp, full);
  if (old && old !== target) { try { fs.unlinkSync(path.join(projDir(), old)); } catch { /* já não existe */ } }
  fileOf.set(project.id, target);
  return true;
});

ipcMain.handle('projects:remove', (_e, id) => {
  if (!fileOf.has(id)) scanProjects();
  const f = fileOf.get(id);
  if (f) {
    fs.mkdirSync(trashDir(), { recursive: true });
    fs.renameSync(path.join(projDir(), f), path.join(trashDir(), f.replace(/\.cronos$/i, '') + ' - ' + Date.now() + '.cronos'));
    fileOf.delete(id);
  }
  return true;
});

ipcMain.handle('file:open', async (_e, opts = {}) => {
  const r = await dialog.showOpenDialog(win, {
    title: opts.title || 'Abrir arquivo',
    properties: ['openFile'],
    filters: opts.filters || [{ name: 'Projetos', extensions: ['cronos', 'xml', 'json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return readFilePayload(r.filePaths[0]);
});

ipcMain.handle('file:save', async (_e, { defaultPath, content, filters, bom }) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), defaultPath || 'arquivo'),
    filters: filters || [],
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, (bom ? '﻿' : '') + content, 'utf8');
  return r.filePath;
});

ipcMain.handle('file:pdf', async (_e, { defaultPath, pageSize, landscape }) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), defaultPath || 'cronograma.pdf'),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (r.canceled || !r.filePath) return null;
  const data = await win.webContents.printToPDF({
    landscape: landscape !== false,
    pageSize: pageSize || 'A3',
    printBackground: true,
    margins: { marginType: 'custom', top: 0.35, bottom: 0.35, left: 0.35, right: 0.35 },
  });
  fs.writeFileSync(r.filePath, data);
  shell.openPath(r.filePath);
  return r.filePath;
});
