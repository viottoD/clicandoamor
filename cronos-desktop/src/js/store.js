'use strict';
(() => {
  const api = window.api;
  const LS = 'cronos.p.';
  const meta = (p) => ({ id: p.id, name: p.name, kind: p.kind, start: p.start, updated: p.updated, summary: p.summary || null });

  const browser = {
    electron: false,
    async list() {
      return Object.keys(localStorage).filter((k) => k.startsWith(LS)).map((k) => {
        try { return meta(JSON.parse(localStorage.getItem(k))); } catch { return null; }
      }).filter(Boolean);
    },
    async load(id) { try { return JSON.parse(localStorage.getItem(LS + id)); } catch { return null; } },
    async save(p) { localStorage.setItem(LS + p.id, JSON.stringify(p, C.replacer)); return true; },
    async remove(id) { localStorage.removeItem(LS + id); return true; },
    openFile() {
      return new Promise((res) => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.cronos,.json,.xml';
        inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); f.text().then((content) => res({ name: f.name, content })); };
        inp.click();
      });
    },
    async saveFile({ defaultPath, content, bom }) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([(bom ? '﻿' : '') + content], { type: 'application/octet-stream' }));
      a.download = defaultPath;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      return defaultPath;
    },
    async pdf() { window.print(); return 'impressão'; },
    async openDataDir() {},
    async info() { return { version: 'web', dataDir: 'navegador' }; },
    async pendingFile() { return null; },
    setTheme() {},
    onFileOpened() {},
    async checkUpdate() { return { status: 'dev' }; },
    async installUpdate() { return false; },
    onUpdate() {},
  };

  const electron = api && {
    electron: true,
    list: () => api.list(),
    load: (id) => api.load(id),
    save: (p) => api.save(C.clone(p)),
    remove: (id) => api.remove(id),
    openFile: (o) => api.openFile(o),
    saveFile: (o) => api.saveFile(o),
    pdf: (o) => api.pdf(o),
    openDataDir: () => api.openDataDir(),
    info: () => api.info(),
    pendingFile: () => api.pendingFile(),
    setTheme: (t) => api.setTheme(t),
    onFileOpened: (cb) => api.onFileOpened(cb),
    checkUpdate: () => api.checkUpdate(),
    installUpdate: () => api.installUpdate(),
    onUpdate: (cb) => api.onUpdate(cb),
  };

  C.store = electron || browser;
})();
