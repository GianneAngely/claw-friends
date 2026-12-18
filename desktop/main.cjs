// Claw Friends desktop shell: loads the web game (www/) from disk. No menu bar, links open in the real browser.
// Everything the game needs is in www/ or inlined in game.js (models, textures, Rapier's wasm); sounds are synthesized.
// Smoke test: CF_SMOKE=1 or CF_SMOKE=play runs hidden and muted with its own save folder (see smoke.cjs).
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const INDEX = path.join(__dirname, 'www', 'index.html');
const smoke = process.env.CF_SMOKE;
if (smoke) {
  app.commandLine.appendSwitch('mute-audio');
  app.setPath('userData', path.join(app.getPath('temp'), 'ClawFriends-smoke'));   // never the player's own save
}

function menu() {
  if (process.platform !== 'darwin') { Menu.setApplicationMenu(null); return; }
  // macOS always shows the system menu bar; keep only the app menu so Cmd+Q / full screen work
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'hide' }, { role: 'quit' }] },
  ]));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 720, useContentSize: true, minWidth: 800, minHeight: 450, resizable: true,
    show: false, backgroundColor: '#DFF3FF', title: 'Claw Friends', autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, devTools: !app.isPackaged, backgroundThrottling: !smoke },
  });
  win.removeMenu();
  win.on('page-title-updated', (e) => e.preventDefault());
  if (!smoke) win.once('ready-to-show', () => win.show());
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) void shell.openExternal(url); } });
  if (smoke) require('./smoke.cjs')(win, smoke);
  void win.loadURL(pathToFileURL(INDEX).toString());
  return win;
}

app.whenReady().then(() => {
  menu();
  if (smoke) app.dock?.hide();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
