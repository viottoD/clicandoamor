'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

const dataDir = () => path.join(app.getPath('documents'), 'Cronos');
const projDir = () => path.join(dataDir(), 'projetos');
const trashDir = () => path.join(dataDir(), 'lixeira');
const safeId = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '');

app.commandLine.appendSwitch('lang', 'pt-BR');

let win = null;
let pendingFile = null;

const THEMES = {
  dark: { color: '#00000000', symbolColor: '#c9cdd6', height: 40 },
  light: { color: '#00000000', symbolColor: '#3b4150', height: 40 },
};

function ensureDirs() {
  fs.mkdirSync(projDir(), { recursive: true });
  fs.mkdirSync(trashDir(), { recursive: true });
}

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
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}

// ---------- IPC ----------
ipcMain.handle('app:info', () => ({ version: app.getVersion(), dataDir: dataDir(), platform: process.platform }));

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

ipcMain.handle('app:openDataDir', () => shell.openPath(dataDir()));

ipcMain.handle('projects:list', () => {
  ensureDirs();
  const out = [];
  for (const f of fs.readdirSync(projDir())) {
    if (!f.endsWith('.cronos')) continue;
    try {
      const p = JSON.parse(fs.readFileSync(path.join(projDir(), f), 'utf8'));
      out.push({ id: p.id, name: p.name, kind: p.kind, start: p.start, updated: p.updated, summary: p.summary || null });
    } catch { /* arquivo corrompido: ignora */ }
  }
  return out;
});

ipcMain.handle('projects:load', (_e, id) => {
  const f = path.join(projDir(), safeId(id) + '.cronos');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
});

ipcMain.handle('projects:save', (_e, project) => {
  ensureDirs();
  const f = path.join(projDir(), safeId(project.id) + '.cronos');
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(project, null, 1), 'utf8');
  fs.renameSync(tmp, f);
  return true;
});

ipcMain.handle('projects:remove', (_e, id) => {
  const f = path.join(projDir(), safeId(id) + '.cronos');
  if (fs.existsSync(f)) fs.renameSync(f, path.join(trashDir(), safeId(id) + '-' + Date.now() + '.cronos'));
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
