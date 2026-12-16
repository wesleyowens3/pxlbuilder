const { app, BrowserWindow, Menu, dialog, ipcMain, shell, nativeTheme } = require('electron');
const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');
const https = require('https');

/* ---------- update check: compares with the latest GitHub release ---------- */
const RELEASES = { host: 'api.github.com', path: '/repos/wesleyowens3/pxlbuilder/releases/latest' };
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
function checkForUpdates(manual) {
  const req = https.get({ ...RELEASES, headers: { 'User-Agent': 'PXLBuilder', Accept: 'application/vnd.github+json' }, timeout: 8000 }, res => {
    let body = ''; res.on('data', c => body += c);
    res.on('end', async () => {
      try {
        if (res.statusCode !== 200) throw new Error('no release yet');
        const rel = JSON.parse(body), latest = String(rel.tag_name || '').replace(/^v/, '');
        if (latest && newer(latest, app.getVersion())) {
          const r = await dialog.showMessageBox(win, { type: 'info', message: `PXLBuilder ${latest} is available`,
            detail: `You have ${app.getVersion()}. Download the new version from the release page.`, buttons: ['Download', 'Later'], defaultId: 0, cancelId: 1 });
          if (r.response === 0) shell.openExternal(rel.html_url);
        } else if (manual) dialog.showMessageBox(win, { type: 'info', message: 'PXLBuilder is up to date', detail: `Version ${app.getVersion()}.` });
      } catch (e) { if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Could not check for updates', detail: e.message }); }
    });
  });
  req.on('timeout', () => req.destroy(new Error('timed out')));
  req.on('error', e => { if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Could not check for updates', detail: e.message }); });
}

const isMac = process.platform === 'darwin';
let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 960, minWidth: 1000, minHeight: 680,
    title: 'PXLBuilder',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#121318' : '#f3f3f5',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    icon: path.join(__dirname, 'build', 'icon.png'),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  // an .obj passed on the command line (or via "Open With") goes straight into the Stage module
  const argObj = process.argv.slice(1).find(a => /\.obj$/i.test(a) && fsSync.existsSync(a));
  if (argObj) win.webContents.once('did-finish-load', () => { win.webContents.send('cmd', 'modStage'); streamObj(argObj).catch(() => {}); });
  win.once('ready-to-show', () => { win.show(); if (app.isPackaged) setTimeout(() => checkForUpdates(false), 4000); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
}

ipcMain.handle('save', async (_e, { name, data }) => {
  const ext = path.extname(name).slice(1) || 'txt';
  const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null;
  await fs.writeFile(r.filePath, typeof data === 'string' ? data : Buffer.from(data));
  return r.filePath;
});

ipcMain.handle('saveMany', async (_e, { files }) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for the exported files', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const root = path.resolve(r.filePaths[0]);
  for (const f of files) {
    // names may contain one sub-folder per source file ("Show_A/Show_A_Video_1.obj"); never write outside the chosen folder
    const dest = path.resolve(root, f.name);
    if (!dest.startsWith(root + path.sep)) continue;
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, typeof f.data === 'string' ? f.data : Buffer.from(f.data));
  }
  shell.showItemInFolder(path.resolve(root, files[0].name));
  return r.filePaths[0];
});

/* ---------- disguise table link: open a table CSV from a project, save it back with a dated backup ---------- */
const linkedCsv = new Set(); // files the person chose in a dialog this session; anything else needs their OK first
const stamp = () => { const d = new Date(), z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`; };
ipcMain.handle('csv:open', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open a DMX table from a disguise project', properties: ['openFile'], filters: [{ name: 'disguise DMX table', extensions: ['csv'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0]; linkedCsv.add(p);
  return { path: p, name: path.basename(p), text: await fs.readFile(p, 'utf8') };
});
ipcMain.handle('csv:link', async (_e, suggest) => {
  const r = await dialog.showSaveDialog(win, { title: 'Choose the table file the DMX screen uses', defaultPath: suggest || 'table.csv', buttonLabel: 'Link', filters: [{ name: 'disguise DMX table', extensions: ['csv'] }] });
  if (r.canceled || !r.filePath) return null;
  linkedCsv.add(r.filePath); return { path: r.filePath, name: path.basename(r.filePath) };
});
ipcMain.handle('csv:save', async (_e, { target, text }) => {
  if (typeof target !== 'string' || !/\.csv$/i.test(target)) return { ok: false, error: 'not a CSV file' };
  if (!linkedCsv.has(target)) { // e.g. a link saved in the project from an earlier session
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Overwrite', 'Cancel'], defaultId: 0, cancelId: 1,
      message: `Overwrite ${path.basename(target)}?`, detail: `${target}\n\nThe current file is copied to the backup folder next to it first.` });
    if (r.response !== 0) return null;
    linkedCsv.add(target);
  }
  let backup = null;
  try {
    if (fsSync.existsSync(target)) {
      const dir = path.join(path.dirname(target), 'backup');
      await fs.mkdir(dir, { recursive: true });
      backup = path.join(dir, `${path.basename(target, path.extname(target))}_${stamp()}.csv`);
      await fs.copyFile(target, backup);
    }
  } catch (e) { return { ok: false, error: `could not make the backup (${e.code || e.message}), so nothing was overwritten` }; }
  try { await fs.writeFile(target, text); }
  catch (e) { if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) return { ok: false, locked: true, backup }; return { ok: false, error: e.code || e.message }; }
  return { ok: true, backup };
});

// OBJ models can be hundreds of MB: stream them to the renderer in chunks instead of one buffer.
function streamObj(p) {
  return new Promise((resolve, reject) => {
    const size = fsSync.statSync(p).size;
    win.webContents.send('stream', { kind: 'begin', name: path.basename(p), size });
    fsSync.createReadStream(p, { highWaterMark: 8 << 20 })
      .on('data', chunk => win.webContents.send('stream', { kind: 'chunk', data: chunk }))
      .on('end', () => { win.webContents.send('stream', { kind: 'end' }); resolve(); })
      .on('error', reject);
  });
}
async function openFiles(filters) {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters });
  if (r.canceled) return;
  const small = [];
  for (const p of r.filePaths) {
    if (/\.obj$/i.test(p) && fsSync.statSync(p).size > 40e6) await streamObj(p);
    else small.push({ name: path.basename(p), data: await fs.readFile(p) });
  }
  if (small.length) win.webContents.send('files', small);
}
async function openScreensObj() {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'OBJ model', extensions: ['obj'] }] });
  if (r.canceled || !r.filePaths.length) return;
  win.webContents.send('cmd', 'modScreens');
  for (const p of r.filePaths) await streamObj(p); // one file after another; each becomes its own source in Screens
}
async function openStageObj() {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'OBJ model', extensions: ['obj'] }] });
  if (r.canceled || !r.filePaths[0]) return;
  win.webContents.send('cmd', 'modStage');
  await streamObj(r.filePaths[0]);
}
const send = cmd => () => win && win.webContents.send('cmd', cmd);

const template = [
  ...(isMac ? [{ label: app.name, submenu: [{ role: 'about' }, { label: 'Check for Updates…', click: () => checkForUpdates(true) }, { type: 'separator' },
    { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
  { label: 'File', submenu: [
    { label: 'New Project', accelerator: 'CmdOrCtrl+N', click: send('new') },
    { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => openFiles([{ name: 'PXLBuilder, Resolume, GDTF, OBJ', extensions: ['json', 'xml', 'gdtf', 'obj'] }]) },
    { type: 'separator' },
    { label: 'Import Vectorworks OBJ into Stage…', accelerator: 'CmdOrCtrl+I', click: () => openStageObj() },
    { label: 'Import Vectorworks OBJs into Screens…', accelerator: 'CmdOrCtrl+Shift+I', click: () => openScreensObj() },
    { label: 'Import Resolume Advanced Output…', click: () => openFiles([{ name: 'Resolume XML', extensions: ['xml'] }]) },
    { label: 'Import GDTF…', accelerator: 'CmdOrCtrl+Shift+G', click: () => openFiles([{ name: 'GDTF', extensions: ['gdtf'] }]) },
    { label: 'Load OBJ…', click: () => openFiles([{ name: 'OBJ', extensions: ['obj'] }]) },
    { type: 'separator' },
    { label: 'Save Project…', accelerator: 'CmdOrCtrl+S', click: send('save') },
    { label: 'Export disguise CSV…', accelerator: 'CmdOrCtrl+E', click: send('export') },
    { label: 'Save to Linked disguise Table', accelerator: 'CmdOrCtrl+Shift+S', click: send('saveLinked') },
    { label: 'Copy CSV', accelerator: 'CmdOrCtrl+Shift+C', click: send('copy') },
    ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit' }])
  ]},
  { label: 'Edit', submenu: [
    { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
    { label: 'Redo', accelerator: isMac ? 'Shift+Cmd+Z' : 'Ctrl+Y', click: send('redo') },
    { type: 'separator' },
    { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
    { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: send('selectAll') },
    { type: 'separator' },
    { label: 'Duplicate', accelerator: 'CmdOrCtrl+D', click: send('duplicate') },
    { label: 'Rotate 90°', click: send('rotate') },
    { label: 'New Fixture Type', accelerator: 'CmdOrCtrl+Shift+N', click: send('newType') },
    { label: 'Auto-patch All', accelerator: 'CmdOrCtrl+Shift+P', click: send('autopatch') }
  ]},
  { label: 'View', submenu: [
    { label: 'Stage', accelerator: 'CmdOrCtrl+Shift+1', click: send('modStage') },
    { label: 'Screens', accelerator: 'CmdOrCtrl+Shift+2', click: send('modScreens') },
    { label: 'DMX Screens', accelerator: 'CmdOrCtrl+Shift+3', click: send('modDmx') },
    { type: 'separator' },
    { label: 'Raster', accelerator: 'CmdOrCtrl+1', click: send('tabRaster') },
    { label: '3D', accelerator: 'CmdOrCtrl+2', click: send('tab3d') },
    { label: 'Patch Table', accelerator: 'CmdOrCtrl+3', click: send('tabTable') },
    { type: 'separator' },
    { label: 'Fit', accelerator: 'CmdOrCtrl+0', click: send('fit') },
    { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: send('zoomIn') },
    { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: send('zoomOut') },
    { type: 'separator' },
    { role: 'togglefullscreen' }, { role: 'toggleDevTools' }
  ]},
  { role: 'windowMenu' },
  ...(isMac ? [] : [{ label: 'Help', submenu: [{ label: 'Check for Updates…', click: () => checkForUpdates(true) }] }])
];

app.setName('PXLBuilder');
app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (!isMac) app.quit(); });
