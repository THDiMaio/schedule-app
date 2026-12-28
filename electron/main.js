// Thin native shell: loads the hosted app so design/feature updates arrive without reinstalling.
const { app, BrowserWindow, shell, dialog, Menu, net, ipcMain } = require('electron');
ipcMain.on('app-version', (e) => { e.returnValue = app.getVersion(); });
const path = require('path');

const APP_URL = 'https://thdimaio.github.io/schedule-app/';
const RELEASES = 'https://api.github.com/repos/THDiMaio/schedule-app/releases/latest';
let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 880, minWidth: 900, minHeight: 600,
    backgroundColor: '#0b0b0c',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 14 },
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL(APP_URL);
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3) win.loadFile(path.join(__dirname, 'offline.html'));
  });
  // External links open in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(APP_URL) && !url.startsWith('file://')) { e.preventDefault(); shell.openExternal(url); }
  });
  // Closing the window hides it so reminders keep firing; Cmd+Q quits.
  win.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); win.hide(); } });
}

function cmpVersions(a, b) {
  const pa = a.replace(/^v/, '').split('.').map(Number), pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}
async function checkForShellUpdate() {
  try {
    const res = await net.fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return;
    const rel = await res.json();
    if (cmpVersions(rel.tag_name, app.getVersion()) <= 0) return;
    const dmg = (rel.assets || []).find((a) => a.name.endsWith('.dmg'));
    const { response } = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Download', 'Later'], defaultId: 0,
      message: `Master Schedule ${rel.tag_name} is available`,
      detail: 'Your schedule and design already update automatically. This update is for the Mac app itself. Download it, then drag it into Applications to replace the old one.',
    });
    if (response === 0) shell.openExternal(dmg ? dmg.browser_download_url : rel.html_url);
  } catch { /* offline */ }
}

app.setName('Master Schedule');
app.whenReady().then(() => {
  const template = [
    { role: 'appMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => win.loadURL(APP_URL) }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  createWindow();
  setTimeout(checkForShellUpdate, 5000);
  setInterval(checkForShellUpdate, 6 * 3600 * 1000);
});
app.on('activate', () => { if (win) win.show(); else createWindow(); });
app.on('before-quit', () => { app.isQuitting = true; });
