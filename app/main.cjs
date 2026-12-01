// Planviewer – Electron-Hauptprozess
// Ingenieurbüro Kuhlmann GbR
'use strict';
const { app, BrowserWindow, ipcMain, dialog, protocol, net, clipboard, nativeImage, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const os = require('os');

const SUPPORTED = ['.dxf', '.dwg', '.ifc', '.pdf'];

// GPU auf dem Terminalserver (durchgereichte NVIDIA) nicht wegen Blocklist abschalten
app.commandLine.appendSwitch('ignore-gpu-blocklist');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

const RENDERER_DIR = path.join(__dirname, 'renderer');
const windows = new Set();

function filesFromArgv(argv) {
  return argv.slice(1).filter(a => {
    if (!a || a.startsWith('-')) return false;
    const ext = path.extname(a).toLowerCase();
    return SUPPORTED.includes(ext) && fs.existsSync(a);
  });
}

// ---------- zuletzt geöffnet ----------
function recentPath() { return path.join(app.getPath('userData'), 'recent.json'); }
function readRecent() {
  try { return JSON.parse(fs.readFileSync(recentPath(), 'utf8')).filter(p => fs.existsSync(p)); } catch { return []; }
}
function addRecent(p) {
  const list = [p, ...readRecent().filter(x => x.toLowerCase() !== p.toLowerCase())].slice(0, 15);
  try { fs.mkdirSync(path.dirname(recentPath()), { recursive: true }); fs.writeFileSync(recentPath(), JSON.stringify(list, null, 1)); } catch {}
  try { app.addRecentDocument(p); } catch {}
  return list;
}

// ---------- Einstellungen ----------
function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
function readSettings() { try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch { return {}; } }
function writeSettings(s) { try { fs.mkdirSync(path.dirname(settingsPath()), { recursive: true }); fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 1)); } catch {} }

function createWindow(files) {
  const st = readSettings();
  const b = st.bounds || { width: 1500, height: 950 };
  const win = new BrowserWindow({
    width: b.width, height: b.height, x: b.x, y: b.y,
    minWidth: 900, minHeight: 600,
    backgroundColor: '#1d2127',
    show: false,
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false
    }
  });
  if (st.maximized) win.maximize();
  win.setMenu(null);
  win.__initialFiles = Array.isArray(files) ? files : (files ? [files] : []);
  win.__dirty = false;
  win.__forceClose = false;
  windows.add(win);
  win.loadURL('app://planviewer/index.html');
  win.once('ready-to-show', () => win.show());

  win.on('close', async (ev) => {
    const s = readSettings();
    s.maximized = win.isMaximized();
    if (!win.isMaximized() && !win.isMinimized()) s.bounds = win.getBounds();
    writeSettings(s);
    if (win.__dirty && !win.__forceClose) {
      ev.preventDefault();
      const r = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Speichern', 'Nicht speichern', 'Abbrechen'],
        defaultId: 0, cancelId: 2,
        title: 'Planviewer',
        message: 'Messungen oder ausgeblendete Ebenen/Bauteile wurden geändert.',
        detail: 'Sollen sie vor dem Schließen gespeichert werden?'
      });
      if (r.response === 2) return;
      if (r.response === 0) {
        win.webContents.send('save-before-close');
        return; // Renderer meldet sich mit 'close-now'
      }
      win.__forceClose = true;
      win.close();
    }
  });
  win.on('closed', () => windows.delete(win));

  // Keine neuen Fenster und keine Navigation weg von der eigenen Oberfläche (keine Webseiten, keine Links nach außen)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://planviewer/')) e.preventDefault(); });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools();
    }
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
  return win;
}

// Nur Pläne/Modelle mit bekannter Endung dürfen gelesen werden; gespeichert wird nur neben Dateien,
// die in diesem Fenster geöffnet wurden.
function checkPlanPath(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('Ungültiger Pfad');
  if (!SUPPORTED.includes(path.extname(p).toLowerCase())) throw new Error('Dateityp wird nicht unterstützt');
  return path.resolve(p);
}
function rememberOpened(ev, p) { const w = BrowserWindow.fromWebContents(ev.sender); if (w) (w.__opened = w.__opened || new Set()).add(p.toLowerCase()); }

function readFilePayload(p) {
  p = checkPlanPath(p);
  const data = fs.readFileSync(p);
  const sidecar = p + '.planviewer.json';
  let annotations = null;
  if (fs.existsSync(sidecar)) { try { annotations = JSON.parse(fs.readFileSync(sidecar, 'utf8')); } catch {} }
  const stat = fs.statSync(p);
  return { path: p, name: path.basename(p), ext: path.extname(p).toLowerCase(), data, annotations, size: stat.size, mtime: stat.mtimeMs, recent: addRecent(p) };
}

// ---------- IPC ----------
ipcMain.handle('get-initial', (ev) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  const files = (win && win.__initialFiles) || [];
  if (win) win.__initialFiles = [];
  let user = ''; try { user = os.userInfo().username; } catch {}
  return { files, user, recent: readRecent(), version: app.getVersion(), settings: readSettings().ui || {} };
});

ipcMain.handle('open-dialog', async (ev) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  const st = readSettings();
  const r = await dialog.showOpenDialog(win, {
    title: 'Plan öffnen',
    defaultPath: st.lastDir || undefined,
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Pläne und Modelle (*.dwg, *.dxf, *.pdf, *.ifc)', extensions: ['dwg', 'dxf', 'pdf', 'ifc'] },
      { name: 'Alle Dateien', extensions: ['*'] }
    ]
  });
  if (r.canceled || !r.filePaths.length) return null;
  st.lastDir = path.dirname(r.filePaths[0]); writeSettings(st);
  return r.filePaths;
});

ipcMain.handle('read-file', async (ev, p) => {
  try { const r = readFilePayload(p); rememberOpened(ev, r.path); return r; } catch (e) { return { error: String(e.message || e) }; }
});

ipcMain.handle('save-annotations', async (ev, filePath, json) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  if (typeof filePath !== 'string' || typeof json !== 'string' || !win || !win.__opened || !win.__opened.has(path.resolve(filePath).toLowerCase())) return { ok: false };
  let target = filePath + '.planviewer.json';
  try {
    fs.writeFileSync(target, json, 'utf8');
    return { ok: true, path: target };
  } catch (e) {
    const r = await dialog.showSaveDialog(win, {
      title: 'Messungen speichern',
      defaultPath: path.join(app.getPath('documents'), path.basename(target)),
      filters: [{ name: 'Planviewer-Messungen', extensions: ['json'] }]
    });
    if (r.canceled) return { ok: false };
    fs.writeFileSync(r.filePath, json, 'utf8');
    return { ok: true, path: r.filePath, note: 'Der Planordner war schreibgeschützt.' };
  }
});

ipcMain.handle('load-annotations-dialog', async (ev) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  const r = await dialog.showOpenDialog(win, { title: 'Messungen laden', properties: ['openFile'], filters: [{ name: 'Planviewer-Messungen', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths.length) return null;
  try { return JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch (e) { return { error: String(e.message) }; }
});

ipcMain.handle('save-png', async (ev, defaultName, dataUrl) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) return { ok: false };
  const st = readSettings();
  const r = await dialog.showSaveDialog(win, {
    title: 'Bild speichern',
    defaultPath: path.join(st.lastDir || app.getPath('documents'), defaultName),
    filters: [{ name: 'PNG-Bild', extensions: ['png'] }]
  });
  if (r.canceled) return { ok: false };
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  fs.writeFileSync(r.filePath, buf);
  return { ok: true, path: r.filePath };
});

ipcMain.handle('save-pdf', async (ev, suggested, bytes) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  if (!win || !(bytes instanceof Uint8Array) || bytes.length < 8 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return { ok: false };
  let def = typeof suggested === 'string' && path.isAbsolute(suggested) ? suggested : path.join(readSettings().lastDir || app.getPath('documents'), 'Planviewer.pdf');
  const r = await dialog.showSaveDialog(win, { title: 'Als PDF speichern', defaultPath: def, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  const target = path.resolve(r.filePath.toLowerCase().endsWith('.pdf') ? r.filePath : r.filePath + '.pdf');
  // Geöffnete Originale werden nie überschrieben
  for (const w of windows) if (w.__opened && w.__opened.has(target.toLowerCase())) return { ok: false, error: 'Das Original wird nicht überschrieben – bitte einen anderen Dateinamen wählen.' };
  try { fs.writeFileSync(target, Buffer.from(bytes)); return { ok: true, path: target }; }
  catch (e) { return { ok: false, error: 'Speichern fehlgeschlagen: ' + (e.code === 'EBUSY' || e.code === 'EPERM' ? 'Die Datei ist gerade in einem anderen Programm geöffnet.' : e.message) }; }
});

ipcMain.handle('copy-image', async (ev, dataUrl) => {
  clipboard.writeImage(nativeImage.createFromDataURL(dataUrl));
  return true;
});
ipcMain.handle('copy-text', async (ev, text) => { clipboard.writeText(text); return true; });

ipcMain.on('set-dirty', (ev, dirty) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  if (win) win.__dirty = !!dirty;
});
ipcMain.on('close-now', (ev) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  if (win) { win.__forceClose = true; win.close(); }
});
ipcMain.on('set-title', (ev, title) => {
  const win = BrowserWindow.fromWebContents(ev.sender);
  if (win) win.setTitle(title);
});
ipcMain.on('save-ui-settings', (ev, ui) => {
  const s = readSettings(); s.ui = Object.assign(s.ui || {}, ui); writeSettings(s);
});
ipcMain.on('new-window', () => createWindow([]));
ipcMain.on('show-in-folder', (ev, p) => { const w = BrowserWindow.fromWebContents(ev.sender); if (typeof p === 'string' && w && w.__opened && w.__opened.has(path.resolve(p).toLowerCase())) shell.showItemInFolder(p); });

// ---------- Start ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (ev, argv) => {
    const files = filesFromArgv(argv);
    // Weitere Dateien (z. B. „Öffnen mit“ aus dem Explorer) als Tabs im zuletzt benutzten Fenster öffnen
    const w = BrowserWindow.getFocusedWindow() || [...windows].pop();
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
      if (files.length) w.webContents.send('open-files', files);
    } else createWindow(files);
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', (req) => {
      const u = new URL(req.url);
      let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (!rel) rel = 'index.html';
      const full = path.normalize(path.join(RENDERER_DIR, rel));
      if (!full.startsWith(RENDERER_DIR + path.sep)) return new Response('forbidden', { status: 403 });
      if (full.endsWith('.wasm')) {
        const data = fs.readFileSync(full);
        return new Response(data, { headers: { 'content-type': 'application/wasm' } });
      }
      return net.fetch(pathToFileURL(full).toString());
    });
    const files = filesFromArgv(process.argv);
    createWindow(files);
  });

  app.on('window-all-closed', () => app.quit());
}
