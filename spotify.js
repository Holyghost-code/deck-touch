'use strict';
// Spotify : API Web officielle (Authorization Code + PKCE, sans secret). Nécessite une app dans le Dashboard développeur
// avec l'URI de redirection http://127.0.0.1:8888/callback.
const { app, net, shell, safeStorage } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = 8888;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative user-library-read user-library-modify';
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

module.exports = function makeSpotify(log) {
  const file = () => path.join(app.getPath('userData'), 'spotify.json');
  let cfg = { clientId: '', refresh: '', access: '', exp: 0, pref: '' };
  let loaded = false, loginServer = null;

  const enc = (s) => { try { if (s && safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(s).toString('base64'); } catch {} return s; };
  const dec = (s) => { try { if (s && s.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')); } catch {} return s && s.startsWith('enc:') ? '' : s; };
  function load() {
    if (loaded) return; loaded = true;
    try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); cfg.clientId = j.clientId || ''; cfg.refresh = dec(j.refresh || ''); cfg.pref = j.pref || ''; } catch {}
  }
  function save() {
    try { fs.writeFileSync(file(), JSON.stringify({ clientId: cfg.clientId, refresh: enc(cfg.refresh), pref: cfg.pref })); } catch (e) { log('[spotify] sauvegarde', String(e)); }
  }

  const status = () => { load(); return { configured: !!cfg.clientId, connected: !!cfg.refresh, clientId: cfg.clientId, redirect: REDIRECT }; };
  function setup(clientId) {
    load();
    const id = String(clientId || '').trim();
    if (!/^[a-f0-9]{32}$/i.test(id)) return { ok: false, error: 'Identifiant client invalide (32 caractères attendus)' };
    if (id !== cfg.clientId) { cfg.clientId = id; cfg.refresh = ''; cfg.access = ''; cfg.exp = 0; }
    save(); return { ok: true };
  }
  function logout() { load(); cfg.refresh = ''; cfg.access = ''; cfg.exp = 0; save(); return true; }

  async function tokenReq(params) {
    const r = await net.fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString()
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error_description || j.error || ('HTTP ' + r.status));
    return j;
  }
  function takeTokens(j) {
    cfg.access = j.access_token; cfg.exp = Date.now() + (j.expires_in - 60) * 1000;
    if (j.refresh_token) { cfg.refresh = j.refresh_token; save(); }
  }

  // Connexion : ouvre le navigateur, reçoit le code sur 127.0.0.1:8888
  function login() {
    load();
    if (!cfg.clientId) return Promise.resolve({ ok: false, error: 'Renseigne d\'abord l\'identifiant client' });
    if (loginServer) { try { loginServer.close(); } catch {} loginServer = null; }
    const verifier = b64u(crypto.randomBytes(64));
    const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
    const state = b64u(crypto.randomBytes(16));
    return new Promise((resolve) => {
      let done = false;
      const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { srv.close(); } catch {} loginServer = null; resolve(r); };
      const page = (t) => `<!doctype html><meta charset="utf-8"><body style="font:22px system-ui;background:#0e1117;color:#e6ebf2;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div>${t}</div>`;
      const srv = http.createServer(async (req, res) => {
        try {
          const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
          if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          if (u.searchParams.get('state') !== state) { res.end(page('État invalide, réessaie depuis Deck Touch.')); return finish({ ok: false, error: 'État invalide' }); }
          const err = u.searchParams.get('error');
          if (err) { res.end(page('Connexion refusée : ' + err.replace(/[<>&]/g, ''))); return finish({ ok: false, error: err }); }
          const code = u.searchParams.get('code');
          try {
            takeTokens(await tokenReq({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: cfg.clientId, code_verifier: verifier }));
            res.end(page('✅ Spotify est connecté à Deck Touch. Tu peux fermer cet onglet.'));
            finish({ ok: true });
          } catch (e) { res.end(page('Échec : ' + String(e.message).replace(/[<>&]/g, ''))); finish({ ok: false, error: String(e.message) }); }
        } catch (e) { try { res.end(); } catch {} finish({ ok: false, error: String(e) }); }
      });
      loginServer = srv;
      const timer = setTimeout(() => finish({ ok: false, error: 'Délai dépassé (3 min)' }), 180000);
      srv.on('error', (e) => finish({ ok: false, error: e.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà utilisé` : String(e) }));
      srv.listen(PORT, '127.0.0.1', () => {
        const q = new URLSearchParams({ client_id: cfg.clientId, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge, state });
        shell.openExternal('https://accounts.spotify.com/authorize?' + q.toString());
      });
    });
  }

  async function access() {
    load();
    if (!cfg.refresh) throw Object.assign(new Error('Non connecté'), { code: 'auth' });
    if (cfg.access && Date.now() < cfg.exp) return cfg.access;
    try { takeTokens(await tokenReq({ grant_type: 'refresh_token', refresh_token: cfg.refresh, client_id: cfg.clientId })); }
    catch (e) {
      log('[spotify] refresh', String(e));
      if (/invalid_grant|revoked|expired/i.test(String(e))) { cfg.refresh = ''; save(); }
      throw Object.assign(new Error('Session Spotify expirée, reconnecte-toi'), { code: 'auth' });
    }
    return cfg.access;
  }

  async function api(method, p, body, retry = true) {
    const tok = await access();
    const r = await net.fetch('https://api.spotify.com/v1' + p, {
      method, headers: Object.assign({ Authorization: 'Bearer ' + tok }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined
    });
    if (r.status === 401 && retry) { cfg.access = ''; return api(method, p, body, false); }
    if (r.status === 204 || r.status === 202) return { status: r.status };
    const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch {}
    if (!r.ok) {
      const msg = j && j.error && (j.error.message || j.error.reason || j.error) || ('HTTP ' + r.status);
      const e = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg)); e.status = r.status; e.reason = j && j.error && j.error.reason;
      if (r.status === 429) e.retry = +r.headers.get('retry-after') || 3;
      throw e;
    }
    return { status: r.status, json: j };
  }

  const fail = (e) => {
    if (e && e.code === 'auth') return { ok: false, auth: true, error: e.message };
    if (e && e.status === 403 && /scope/i.test((e.message || '') + (e.reason || ''))) return { ok: false, scope: true, error: 'Reconnecte-toi à Spotify (Configurer → Se reconnecter) pour activer cette fonction' };
    if (e && e.status === 403) return { ok: false, error: /premium/i.test(e.message + (e.reason || '')) ? 'Spotify Premium requis' : 'Accès refusé (403) : ' + e.message };
    if (e && e.status === 404 && /NO_ACTIVE_DEVICE/.test(e.reason || e.message)) return { ok: false, noDevice: true, error: 'Aucun appareil Spotify actif' };
    if (e && e.status === 429) return { ok: false, error: 'Trop de requêtes, patiente ' + e.retry + ' s' };
    log('[spotify]', String(e && e.message || e));
    return { ok: false, error: String(e && e.message || e) };
  };

  async function state() {
    try {
      const r = await api('GET', '/me/player?additional_types=track,episode');
      if (r.status === 204 || !r.json || !r.json.device) return { ok: true, active: false };
      const j = r.json, it = j.item || {};
      const imgs = (it.album && it.album.images) || (it.images) || [];
      return {
        ok: true, active: true, playing: !!j.is_playing, ts: Date.now(),
        title: it.name || '', artist: (it.artists || []).map(a => a.name).join(', ') || (it.show && it.show.name) || '',
        album: (it.album && it.album.name) || '', artUrl: (imgs[0] || {}).url || '', uri: it.uri || '', type: it.type || 'track',
        progress: j.progress_ms || 0, duration: it.duration_ms || 0,
        shuffle: !!j.shuffle_state, repeat: j.repeat_state || 'off',
        volume: j.device.volume_percent == null ? null : j.device.volume_percent, volumeOk: j.device.supports_volume !== false,
        device: { id: j.device.id, name: j.device.name, type: j.device.type }
      };
    } catch (e) { return fail(e); }
  }

  const prefName = () => (cfg.pref || os.hostname() || '').toLowerCase();
  async function rawDevices() { const r = await api('GET', '/me/player/devices'); return (r.json && r.json.devices) || []; }
  // Trouve l'appareil préféré (par défaut ce PC) ; ouvre Spotify sur le PC s'il n'est pas lancé
  async function preferredId() {
    const want = prefName();
    let list = await rawDevices();
    let d = list.find(x => (x.name || '').toLowerCase() === want);
    if (!d && want === (os.hostname() || '').toLowerCase()) {
      try { shell.openExternal('spotify:'); } catch {}
      for (let i = 0; i < 8 && !d; i++) { await new Promise(r => setTimeout(r, 1000)); list = await rawDevices(); d = list.find(x => (x.name || '').toLowerCase() === want); }
    }
    return d ? d.id : null;
  }

  async function cmd(c) {
    try {
      const q = (o) => '?' + new URLSearchParams(o).toString();
      switch (c.type) {
        case 'play': {
          let qs = '';
          if (c.context) {
            const id = await preferredId();
            if (id) qs = '?device_id=' + encodeURIComponent(id);
            else if (cfg.pref) return { ok: false, error: 'Appareil « ' + cfg.pref + ' » introuvable : ouvre Spotify dessus' };
          }
          await api('PUT', '/me/player/play' + qs, c.context ? { context_uri: c.context } : undefined); break;
        }
        case 'pause': await api('PUT', '/me/player/pause'); break;
        case 'next': await api('POST', '/me/player/next'); break;
        case 'prev': await api('POST', '/me/player/previous'); break;
        case 'seek': await api('PUT', '/me/player/seek' + q({ position_ms: Math.max(0, Math.round(c.ms)) })); break;
        case 'volume': await api('PUT', '/me/player/volume' + q({ volume_percent: Math.max(0, Math.min(100, Math.round(c.value))) })); break;
        case 'shuffle': await api('PUT', '/me/player/shuffle' + q({ state: !!c.value })); break;
        case 'repeat': await api('PUT', '/me/player/repeat' + q({ state: ['off', 'context', 'track'].includes(c.value) ? c.value : 'off' })); break;
        case 'transfer': await api('PUT', '/me/player', { device_ids: [c.id], play: c.play !== false }); if (c.name) { cfg.pref = c.name; save(); } break;
        default: return { ok: false, error: 'Commande inconnue' };
      }
      return { ok: true };
    } catch (e) { return fail(e); }
  }

  async function devices() {
    try { const r = await api('GET', '/me/player/devices'); return { ok: true, devices: ((r.json && r.json.devices) || []).map(d => ({ id: d.id, name: d.name, type: d.type, active: d.is_active, pref: (d.name || '').toLowerCase() === prefName() })) }; }
    catch (e) { return fail(e); }
  }
  async function playlists() {
    try {
      const out = []; let p = '/me/playlists?limit=50';
      for (let i = 0; i < 4 && p; i++) {
        const r = await api('GET', p); const j = r.json || {};
        (j.items || []).forEach(x => x && out.push({ id: x.id, uri: x.uri, name: x.name, owner: x.owner && x.owner.display_name, img: (x.images && x.images[x.images.length - 1] || {}).url || '' }));
        p = j.next ? j.next.replace('https://api.spotify.com/v1', '') : null;
      }
      return { ok: true, playlists: out };
    } catch (e) { return fail(e); }
  }

  // Pochette récupérée côté application (évite les soucis de CORS) puis mise en cache
  const artCache = new Map();
  async function art(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' || !/(^|\.)(scdn\.co|spotifycdn\.com)$/i.test(u.hostname)) return null;
      if (artCache.has(url)) return artCache.get(url);
      const r = await net.fetch(url);
      if (!r.ok) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      const d = 'data:' + (r.headers.get('content-type') || 'image/jpeg') + ';base64,' + buf.toString('base64');
      if (artCache.size > 30) artCache.delete(artCache.keys().next().value);
      artCache.set(url, d); return d;
    } catch (e) { log('[spotify] pochette', String(e)); return null; }
  }

  async function liked(uri) {
    try {
      if (!/^spotify:track:/.test(uri || '')) return { ok: true, liked: null };
      const r = await api('GET', '/me/library/contains?uris=' + encodeURIComponent(uri));
      return { ok: true, liked: !!(r.json && r.json[0]) };
    } catch (e) { return fail(e); }
  }
  async function like(uri, value) {
    try {
      if (!/^spotify:track:/.test(uri || '')) return { ok: false, error: 'Seuls les titres peuvent être ajoutés' };
      await api(value ? 'PUT' : 'DELETE', '/me/library?uris=' + encodeURIComponent(uri));
      return { ok: true };
    } catch (e) { return fail(e); }
  }
  async function queue() {
    try {
      const r = await api('GET', '/me/player/queue'); const j = r.json || {};
      const row = (t) => ({ title: t.name, artist: (t.artists || []).map(a => a.name).join(', ') || (t.show && t.show.name) || '' });
      return { ok: true, now: j.currently_playing ? row(j.currently_playing) : null, queue: (j.queue || []).slice(0, 25).map(row) };
    } catch (e) { return fail(e); }
  }

  // Paroles synchronisées (service communautaire LRCLIB, sans clé)
  const lyCache = new Map();
  function parseLrc(t) {
    const out = [];
    String(t || '').split(/\r?\n/).forEach(l => {
      const m = l.match(/^\s*((?:\[\d+:\d+(?:\.\d+)?\])+)\s*(.*)$/); if (!m) return;
      [...m[1].matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)].forEach(x => out.push({ ms: Math.round((+x[1] * 60 + parseFloat(x[2])) * 1000), text: m[2].trim() }));
    });
    return out.sort((a, b) => a.ms - b.ms);
  }
  async function lyrics(meta) {
    const key = [meta.artist, meta.title, meta.duration].join('|');
    if (lyCache.has(key)) return lyCache.get(key);
    let res = { ok: false, error: 'Paroles introuvables' };
    try {
      const q = new URLSearchParams({ track_name: meta.title || '', artist_name: (meta.artist || '').split(',')[0], album_name: meta.album || '', duration: String(Math.round((meta.duration || 0) / 1000)) });
      let r = await net.fetch('https://lrclib.net/api/get?' + q.toString(), { headers: { 'User-Agent': 'DeckPC' } });
      let j = r.ok ? await r.json() : null;
      if (!j) {
        const q2 = new URLSearchParams({ q: (meta.title || '') + ' ' + (meta.artist || '').split(',')[0] });
        r = await net.fetch('https://lrclib.net/api/search?' + q2.toString(), { headers: { 'User-Agent': 'DeckPC' } });
        const arr = r.ok ? await r.json() : [];
        j = Array.isArray(arr) ? arr.find(x => x.syncedLyrics) || arr[0] : null;
      }
      if (j && (j.syncedLyrics || j.plainLyrics)) {
        res = { ok: true, synced: parseLrc(j.syncedLyrics), plain: j.plainLyrics || '' };
        if (!res.synced.length && !res.plain) res = { ok: false, error: 'Paroles introuvables' };
      }
    } catch (e) { log('[spotify] paroles', String(e)); res = { ok: false, error: 'Service de paroles indisponible' }; }
    if (lyCache.size > 40) lyCache.delete(lyCache.keys().next().value);
    if (res.ok) lyCache.set(key, res);
    return res;
  }

  return { status, setup, login, logout, state, cmd, devices, playlists, art, liked, like, queue, lyrics };
};
