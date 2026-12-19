const { app, BrowserWindow, ipcMain, shell, screen } = require('electron');
const { exec, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const si = require('systeminformation');

// le dossier de config reste %APPDATA%\DeckPC malgré le renommage en « Deck Touch »
app.setPath('userData', path.join(app.getPath('appData'), 'DeckPC'));
const logPath = () => (app.isPackaged ? path.join(app.getPath('userData'), 'deckpc.log') : path.join(__dirname, 'deckpc.log'));
function log(...a) {
  try { fs.appendFileSync(logPath(), new Date().toISOString() + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n'); } catch {}
}
process.on('uncaughtException', (e) => log('uncaughtException', String(e && e.stack || e)));
process.on('unhandledRejection', (e) => log('unhandledRejection', String(e && e.stack || e)));

const DEFAULTS = {
  apps: [
    { name: 'Steam', icon: '🎮', target: 'steam://open/main' },
    { name: 'Discord', icon: '💬', target: 'discord://' },
    { name: 'Navigateur', icon: '🌐', target: 'https://www.google.com' },
    { name: 'Explorateur', icon: '📁', target: 'explorer.exe' },
    { name: 'Gestionnaire des tâches', icon: '📊', target: 'taskmgr.exe' }
  ],
  macros: [
    { name: 'Paramètres Windows', icon: '⚙️', command: 'start ms-settings:' },
    { name: 'Capture d\'écran', icon: '📸', command: 'start ms-screenclip:' },
    { name: 'Afficher le bureau', icon: '🖥️', command: 'powershell -NoProfile -c "(New-Object -ComObject Shell.Application).ToggleDesktop()"' }
  ]
};

const configPath = () => path.join(app.getPath('userData'), 'config.json');

function loadConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); }
  catch { return structuredClone(DEFAULTS); }
}
function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2));
}

const ps = (cmd) => exec(`powershell -NoProfile -Command "${cmd.replace(/"/g, '\\"')}"`, { windowsHide: true });
const sendKey = (code) => ps(`(New-Object -ComObject WScript.Shell).SendKeys([char]${code})`);

const SYSTEM_ACTIONS = {
  volUp: () => { for (let i = 0; i < 3; i++) sendKey(175); },
  volDown: () => { for (let i = 0; i < 3; i++) sendKey(174); },
  mute: () => sendKey(173),
  lock: () => exec('rundll32.exe user32.dll,LockWorkStation'),
  sleep: () => exec('rundll32.exe powrprof.dll,SetSuspendState 0,1,0'),
  restart: () => exec('shutdown /r /t 0'),
  shutdown: () => exec('shutdown /s /t 0'),
  kioskExit: () => app.quit()
};

let win;
const displayPrefPath = () => path.join(app.getPath('userData'), 'display.json');
const loadDisplayPref = () => { try { return JSON.parse(fs.readFileSync(displayPrefPath(), 'utf8')).id; } catch { return null; } };
const saveDisplayPref = (id) => { try { fs.writeFileSync(displayPrefPath(), JSON.stringify({ id })); } catch {} };

// Écran choisi : préférence enregistrée > écran tactile (hors principal si possible) > écran principal
function pickDisplay() {
  const all = screen.getAllDisplays();
  const saved = loadDisplayPref();
  const byId = all.find((d) => d.id === saved);
  if (byId) return byId;
  const primaryId = screen.getPrimaryDisplay().id;
  const touch = all.filter((d) => d.touchSupport === 'available');
  return touch.find((d) => d.id !== primaryId) || touch[0] || screen.getPrimaryDisplay();
}

function moveToDisplay(d) {
  if (!win) return;
  log('moveToDisplay', { id: d.id, bounds: d.bounds, fullscreen: win.isFullScreen() });
  const place = () => {
    win.setBounds(d.bounds);
    setTimeout(() => { win.setBounds(d.bounds); win.setFullScreen(true); log('moved', win.getBounds()); }, 250);
  };
  if (win.isFullScreen()) {
    let done = false;
    const go = () => { if (done) return; done = true; place(); };
    win.once('leave-full-screen', go);
    setTimeout(go, 1200);
    win.setFullScreen(false);
  } else place();
}

function createWindow() {
  const d = pickDisplay();
  win = new BrowserWindow({
    x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#0e1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  log('displays', screen.getAllDisplays().map((x) => ({ id: x.id, bounds: x.bounds, touch: x.touchSupport, primary: x.id === screen.getPrimaryDisplay().id })), 'chosen', d.id);
  win.webContents.on('console-message', (e, level, message) => log('renderer', typeof level === 'object' ? level.message : message));
  win.webContents.on('did-fail-load', (_e, code, desc) => log('did-fail-load', code, desc));
  win.webContents.on('preload-error', (_e, p, err) => log('preload-error', p, String(err)));
  win.webContents.on('render-process-gone', (_e, det) => log('render-process-gone', det));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.setFullScreen(true));
}

app.whenReady().then(() => {
  createWindow();
  let wl = null;
  const getWl = () => { if (!wl) { const { WaveLink } = require('./wavelink'); wl = new WaveLink((...a) => log('[wavelink]', ...a)); } return wl; };
  ipcMain.handle('wl:state', async () => { try { return await getWl().getState(); } catch (e) { log('wl:state', String(e)); return { ok: false, error: String(e) }; } });
  ipcMain.handle('wl:set', async (_e, cmd) => { try { return await getWl().set(cmd); } catch (e) { log('wl:set', String(e)); return { ok: false, error: String(e) }; } });

  ipcMain.handle('displays:list', () => {
    const cur = win ? screen.getDisplayMatching(win.getBounds()).id : null;
    const primary = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: `Écran ${i + 1} · ${d.size.width}×${d.size.height}`,
      primary: d.id === primary,
      touch: d.touchSupport === 'available',
      current: d.id === cur
    }));
  });
  ipcMain.handle('displays:move', (_e, id) => {
    const d = screen.getAllDisplays().find((x) => x.id === id);
    if (!d) return false;
    saveDisplayPref(id);
    moveToDisplay(d);
    return true;
  });

  ipcMain.handle('config:get', () => loadConfig());
  ipcMain.handle('config:set', (_e, cfg) => { saveConfig(cfg); return true; });

  const bgJson = () => path.join(app.getPath('userData'), 'bg.json');
  const bgImg = () => path.join(app.getPath('userData'), 'bg-image.txt');
  ipcMain.handle('bg:get', () => {
    let st = { color: '', dim: 35, image: false, tileColor: '', tileOp: 100, tileBlur: 0 };
    try { st = Object.assign(st, JSON.parse(fs.readFileSync(bgJson(), 'utf8'))); } catch {}
    let url = '';
    if (st.image) { try { url = fs.readFileSync(bgImg(), 'utf8'); } catch { st.image = false; } }
    return { color: st.color, dim: st.dim, image: !!url, url, tileColor: st.tileColor, tileOp: st.tileOp, tileBlur: st.tileBlur };
  });
  ipcMain.handle('bg:set', (_e, st, dataUrl) => {
    try {
      const clean = { color: typeof st.color === 'string' ? st.color.slice(0, 200) : '', dim: Math.max(0, Math.min(90, +st.dim || 0)), image: !!st.image,
        tileColor: /^#[0-9a-f]{6}$/i.test(st.tileColor || '') ? st.tileColor : '', tileOp: Math.max(0, Math.min(100, st.tileOp == null ? 100 : +st.tileOp)), tileBlur: Math.max(0, Math.min(30, +st.tileBlur || 0)) };
      if (dataUrl === null) { clean.image = false; try { fs.unlinkSync(bgImg()); } catch {} }
      else if (typeof dataUrl === 'string' && /^data:image\//.test(dataUrl) && dataUrl.length < 20e6) { fs.writeFileSync(bgImg(), dataUrl); clean.image = true; }
      fs.writeFileSync(bgJson(), JSON.stringify(clean));
      return true;
    } catch (e) { log('[bg]', String(e)); return false; }
  });

  const scanner = require('./scan');
  let scanBusy = null;
  ipcMain.handle('apps:scan', () => { if (!scanBusy) scanBusy = scanner.run(log).catch((e) => { log('[scan] erreur', String(e && e.stack || e)); return { ok: false, error: String(e && e.message || e) }; }).finally(() => { scanBusy = null; }); return scanBusy; });

  const spotify = require('./spotify')(log);
  ipcMain.handle('spotify:status', () => spotify.status());
  ipcMain.handle('spotify:setup', (_e, id) => spotify.setup(id));
  ipcMain.handle('spotify:login', () => spotify.login());
  ipcMain.handle('spotify:logout', () => spotify.logout());
  ipcMain.handle('spotify:state', () => spotify.state());
  ipcMain.handle('spotify:cmd', (_e, c) => spotify.cmd(c && typeof c === 'object' ? c : {}));
  ipcMain.handle('spotify:devices', () => spotify.devices());
  ipcMain.handle('spotify:playlists', () => spotify.playlists());
  ipcMain.handle('spotify:art', (_e, u) => spotify.art(String(u || '')));
  ipcMain.handle('spotify:liked', (_e, u) => spotify.liked(String(u || '')));
  ipcMain.handle('spotify:like', (_e, u, v) => spotify.like(String(u || ''), !!v));
  ipcMain.handle('spotify:queue', () => spotify.queue());
  ipcMain.handle('spotify:lyrics', (_e, m) => spotify.lyrics(m && typeof m === 'object' ? m : {}));

  const widgets = require('./widgets')(log);
  global.__widgets = widgets;
  ipcMain.handle('weather:get', (_e, city) => widgets.weather(typeof city === 'string' ? city : ''));
  ipcMain.handle('media:get', () => widgets.mediaState());
  ipcMain.handle('media:cmd', (_e, c) => widgets.mediaCmd(c));
  const icons = require('./icons')(log);
  const procs = require('./procs')(log, scanner);
  ipcMain.handle('run:state', (_e, t) => procs.state(t));
  ipcMain.handle('run:focus', (_e, t) => (typeof t === 'string' ? procs.focus(t) : { ok: false }));
  ipcMain.handle('icon:get', (_e, target) => icons.get(target));
  ipcMain.handle('icon:clear', () => { icons.clear(); return true; });

  ipcMain.handle('launch', (_e, target) => {
    if (typeof target !== 'string' || !target.trim()) return false;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) shell.openExternal(target);
    else exec(`start "" "${target}"`, { windowsHide: true });
    return true;
  });

  ipcMain.handle('macro', (_e, command) => {
    if (typeof command !== 'string' || !command.trim()) return false;
    exec(command, { windowsHide: true });
    return true;
  });

  const keysMod = require('./keys');
  ipcMain.handle('macro:run', (_e, steps) => keysMod.runSteps(steps, {
    launch: (t) => { if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) shell.openExternal(t); else exec(`start "" "${t}"`, { windowsHide: true }); },
    log
  }));

  ipcMain.handle('system', (_e, action) => {
    const fn = SYSTEM_ACTIONS[action];
    if (fn) fn();
    return !!fn;
  });

  // --- Audio par périphérique (nécessite le module PowerShell AudioDeviceCmdlets) ---
  const psOut = (cmd) => new Promise((resolve) => {
    execFile('powershell', ['-NoProfile', '-Command', cmd], { windowsHide: true, timeout: 15000 },
      (err, stdout) => resolve(err ? null : stdout));
  });
  ipcMain.handle('audio:list', async () => {
    const out = await psOut('Import-Module AudioDeviceCmdlets -ErrorAction Stop; Get-AudioDevice -List | Select-Object Index,Name,Type,Default,ID | ConvertTo-Json -Compress');
    if (!out) return { ok: false };
    const data = JSON.parse(out);
    return { ok: true, devices: Array.isArray(data) ? data : [data] };
  });
  ipcMain.handle('audio:default', async (_e, id) => {
    if (!/^[\w.{}-]+$/.test(String(id))) return false;
    await psOut(`Import-Module AudioDeviceCmdlets; Set-AudioDevice -ID '${id}' | Out-Null`);
    return true;
  });
  ipcMain.handle('audio:volume', async (_e, kind, pct) => {
    const v = Math.max(0, Math.min(100, Number(pct) | 0));
    const p = kind === 'mic' ? '-RecordingVolume' : '-PlaybackVolume';
    await psOut(`Import-Module AudioDeviceCmdlets; Set-AudioDevice ${p} ${v}`);
    return v;
  });
  ipcMain.handle('audio:mute', async (_e, kind) => {
    const p = kind === 'mic' ? '-RecordingMuteToggle' : '-PlaybackMuteToggle';
    await psOut(`Import-Module AudioDeviceCmdlets; Set-AudioDevice ${p} | Out-Null`);
    return true;
  });

  ipcMain.handle('audio:state', async () => {
    const out = await psOut('Import-Module AudioDeviceCmdlets -ErrorAction Stop; $vv=("$(Get-AudioDevice -PlaybackVolume)" -replace ",",".") -replace "[^0-9.]",""; @{v=[int][math]::Round([double]::Parse($vv,[Globalization.CultureInfo]::InvariantCulture));m=[bool](Get-AudioDevice -PlaybackMute)} | ConvertTo-Json -Compress');
    if (!out) return { ok: false };
    try { const j = JSON.parse(out); return { ok: true, vol: j.v, muted: !!j.m }; } catch { return { ok: false }; }
  });

  ipcMain.handle('brightness', (_e, pct) => {
    const v = Math.max(0, Math.min(100, Number(pct) | 0));
    ps(`(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1,${v})`);
    return v;
  });

  let mon = null;
  ipcMain.handle('stats', () => {
    if (!mon) { const { Monitor } = require('./monitor'); const lhmDir = app.isPackaged ? path.join(process.resourcesPath, 'lhm') : path.join(__dirname, 'lhm'); mon = new Monitor((...a) => log(...a), lhmDir); mon.start(); }
    return mon.get();
  });
});

app.on('before-quit', () => { try { if (global.__mon) global.__mon.stop(); } catch {} try { if (global.__widgets) global.__widgets.stop(); } catch {} });
app.on('window-all-closed', () => app.quit());
