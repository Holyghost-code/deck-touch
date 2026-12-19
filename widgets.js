'use strict';
// Widgets : météo (Open-Meteo, sans clé) et lecteur multimédia (session média Windows : Spotify, navigateur…).
const { app, net } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');

module.exports = function makeWidgets(log) {
  /* ---------- Météo ---------- */
  const wcache = new Map(); // city -> {t, data}
  const jget = async (url) => {
    const r = await net.fetch(url, { headers: { 'User-Agent': 'DeckPC' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  async function locate(city) {
    if (city && city.trim()) {
      const g = await jget('https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=' + encodeURIComponent(city.trim()));
      const x = g.results && g.results[0];
      if (!x) throw new Error('Ville introuvable : ' + city);
      return { name: x.name, lat: x.latitude, lon: x.longitude };
    }
    const ip = await jget('https://ipwho.is/');
    if (!ip || ip.success === false) throw new Error('Localisation automatique impossible');
    return { name: ip.city || 'Ma position', lat: ip.latitude, lon: ip.longitude };
  }
  async function weather(city) {
    const key = (city || '').trim().toLowerCase();
    const c = wcache.get(key);
    if (c && Date.now() - c.t < 600000) return c.data;
    try {
      const loc = await locate(city);
      const w = await jget(`https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
        '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=4&timezone=auto');
      const data = { ok: true, city: loc.name, cur: w.current, daily: w.daily };
      wcache.set(key, { t: Date.now(), data });
      return data;
    } catch (e) {
      log('[weather]', String(e));
      return c ? c.data : { ok: false, error: String(e.message || e) };
    }
  }

  /* ---------- Média ---------- */
  let ps = null, state = { ok: false }, lastThumb = '', starting = false;
  function startMedia() {
    if (ps || starting) return;
    starting = true;
    const script = app.isPackaged ? path.join(process.resourcesPath, 'media.ps1') : path.join(__dirname, 'media.ps1');
    try {
      ps = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true });
      let buf = '', errs = 0;
      ps.stdout.on('data', (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          try {
            const j = JSON.parse(line);
            if (j.thumb !== undefined) lastThumb = j.thumb;
            if (j.ok) j.thumb = lastThumb; else lastThumb = '';
            if (j.thumbErr && errs++ < 3) log('[media] vignette', j.thumbErr);
            if (j.err && errs++ < 3) log('[media] erreur', j.err);
            state = j;
          } catch { if (errs++ < 3) log('[media] sortie illisible', line.slice(0, 200)); }
        }
      });
      ps.stderr.on('data', (d) => { if (errs++ < 5) log('[media] stderr', d.toString().slice(0, 400)); });
      ps.on('exit', (c) => { log('[media] arrêt', c); ps = null; starting = false; });
    } catch (e) { log('[media] lancement impossible', String(e)); ps = null; }
    starting = false;
  }
  function mediaState() { startMedia(); return state; }

  // Touches multimédia (fonctionnent pour Spotify et tout lecteur)
  const KEYS = { playpause: 0xB3, next: 0xB0, prev: 0xB1 };
  function mediaCmd(cmd) {
    const vk = KEYS[cmd];
    if (!vk) return false;
    const script = `Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, uint f, int e);' -Name K -Namespace W; [W.K]::keybd_event(${vk},0,0,0); [W.K]::keybd_event(${vk},0,2,0)`;
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { windowsHide: true }, (err) => { if (err) log('[media] touche', cmd, String(err)); });
    return true;
  }
  function stop() { try { if (ps) ps.kill(); } catch {} ps = null; }

  return { weather, mediaState, mediaCmd, stop };
};
