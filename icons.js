'use strict';
// Récupération des icônes « officielles » : exe/raccourci (icône du fichier), protocole (steam://, discord://…),
// jeu Steam (bannière), site web (favicon). Résultats mis en cache dans userData/icons.
const { app, nativeImage, net, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

module.exports = function makeIcons(log) {
  const dir = path.join(app.getPath('userData'), 'icons');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  const mem = new Map();      // target -> résultat
  const failed = new Map();   // target -> timestamp du dernier échec

  const keyOf = (t) => crypto.createHash('sha1').update('v2|' + t).digest('hex').slice(0, 20);

  async function fetchData(url, mime) {
    const res = await net.fetch(url, { headers: { 'User-Agent': 'DeckPC' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 200) throw new Error('image vide');
    return 'data:' + (res.headers.get('content-type') || mime) + ';base64,' + buf.toString('base64');
  }

  async function rawIcon(p) {
    let img = null;
    if (/\.(ico|png)$/i.test(p)) { try { img = nativeImage.createFromPath(p); } catch {} if (img && !img.isEmpty()) return img; }
    try { img = await app.getFileIcon(p, { size: 'large' }); } catch {}
    if (!img || img.isEmpty()) { try { img = await nativeImage.createThumbnailFromPath(p, { width: 256, height: 256 }); } catch {} }
    return img && !img.isEmpty() ? img : null;
  }
  const expand = (s) => (s || '').replace(/%([^%]+)%/g, (_, v) => process.env[v] || '');

  async function fileIcon(p) {
    // Raccourci .lnk : on prend l'icône de sa cible (sinon Windows renvoie l'icône générique « document + flèche »)
    if (/\.lnk$/i.test(p)) {
      try {
        const l = shell.readShortcutLink(p);
        for (const c of [expand(l.icon), expand(l.target)]) {
          if (!c || !fs.existsSync(c) || /\.lnk$/i.test(c)) continue;
          try { if (fs.statSync(c).isDirectory()) continue; } catch { continue; }
          const img = await rawIcon(c);
          if (img) return { kind: 'icon', url: img.toDataURL() };
        }
      } catch (e) { log('[icon] lnk', p, String(e)); }
    }
    let img = null;
    try { img = await nativeImage.createThumbnailFromPath(p, { width: 256, height: 256 }); } catch {}
    if (!img || img.isEmpty()) { try { img = await app.getFileIcon(p, { size: 'large' }); } catch {} }
    if (!img || img.isEmpty()) return null;
    return { kind: 'icon', url: img.toDataURL() };
  }

  function resolveExe(name) {
    if (path.isAbsolute(name)) return fs.existsSync(name) ? name : null;
    const roots = [process.env.SystemRoot, path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')].filter(Boolean);
    for (const r of roots) { const c = path.join(r, name); if (fs.existsSync(c)) return c; }
    for (const r of (process.env.PATH || '').split(';')) { if (!r) continue; const c = path.join(r, name); if (fs.existsSync(c)) return c; }
    return null;
  }

  // Programme associé à un protocole (HKCR\<scheme>\shell\open\command)
  function protocolExe(scheme) {
    return new Promise((res) => {
      execFile('reg', ['query', `HKCR\\${scheme}\\shell\\open\\command`, '/ve'], { windowsHide: true, timeout: 5000 }, (err, out) => {
        if (err || !out) return res(null);
        const m = out.match(/REG_(?:EXPAND_)?SZ\s+(.+)/);
        if (!m) return res(null);
        let cmd = m[1].trim();
        let exe = null;
        const q = cmd.match(/^"([^"]+)"/);
        if (q) exe = q[1]; else { const e = cmd.match(/^(.+?\.exe)/i); exe = e ? e[1] : null; }
        if (exe) exe = exe.replace(/%([^%]+)%/g, (_, v) => process.env[v] || '');
        res(exe && fs.existsSync(exe) ? exe : null);
      });
    });
  }

  async function compute(target) {
    let m;
    if ((m = target.match(/^steam:\/\/rungameid\/(\d+)/i))) {
      const id = m[1];
      for (const u of [`https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`, `https://cdn.akamai.steamstatic.com/steam/apps/${id}/header.jpg`,
                       `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_616x353.jpg`, `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`]) {
        try { return { kind: 'cover', url: await fetchData(u, 'image/jpeg') }; } catch (e) { log('[icon] steam', id, String(e)); }
      }
      // Jeux récents : les images ont un nom à hash, on passe par l'API du magasin Steam
      try {
        const r = await net.fetch(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic`, { headers: { 'User-Agent': 'DeckPC' } });
        const j = await r.json(); const u = j && j[id] && j[id].data && (j[id].data.header_image || j[id].data.capsule_image);
        if (u) return { kind: 'cover', url: await fetchData(u, 'image/jpeg') };
      } catch (e) { log('[icon] steam api', id, String(e)); }
      // Cache local de Steam (bibliothèque)
      try {
        const root = await new Promise((res) => execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 5000 }, (e, o) => { const m = !e && String(o).match(/SteamPath\s+REG_SZ\s+(.+)/i); res(m ? path.normalize(m[1].trim()) : null); }));
        if (root) {
          const base = path.join(root, 'appcache', 'librarycache');
          for (const f of [`${id}_header.jpg`, `${id}_library_600x900.jpg`, `${id}_icon.jpg`]) {
            const fp = path.join(base, f);
            if (fs.existsSync(fp)) { const b = fs.readFileSync(fp); return { kind: f.includes('600x900') ? 'icon' : 'cover', url: 'data:image/jpeg;base64,' + b.toString('base64') }; }
          }
        }
      } catch (e) { log('[icon] steam cache', id, String(e)); }
      return null;
    }
    if (/^https?:\/\//i.test(target)) {
      let host; try { host = new URL(target).hostname; } catch { return null; }
      try { return { kind: 'icon', url: await fetchData(`https://www.google.com/s2/favicons?domain=${host}&sz=128`, 'image/png') }; }
      catch (e) { log('[icon] favicon', host, String(e)); return null; }
    }
    if (/^shell:/i.test(target)) return fileIcon(target);
    if ((m = target.match(/^([a-z][a-z0-9+.-]*):(?:\/\/)?/i)) && m[1].length > 1) {
      const exe = await protocolExe(m[1]);
      return exe ? fileIcon(exe) : null;
    }
    const p = resolveExe(target.replace(/^"|"$/g, ''));
    return p ? fileIcon(p) : null;
  }

  async function get(target) {
    if (typeof target !== 'string' || !target.trim()) return null;
    target = target.trim();
    if (mem.has(target)) return mem.get(target);
    const f = path.join(dir, keyOf(target) + '.json');
    try { const r = JSON.parse(fs.readFileSync(f, 'utf8')); mem.set(target, r); return r; } catch {}
    if (failed.get(target) && Date.now() - failed.get(target) < 300000) return null;
    let r = null;
    try { r = await compute(target); } catch (e) { log('[icon] erreur', target, String(e && e.stack || e)); }
    if (r) { mem.set(target, r); try { fs.writeFileSync(f, JSON.stringify(r)); } catch {} }
    else failed.set(target, Date.now());
    log('[icon]', target, r ? r.kind : 'aucune');
    return r;
  }

  function clear() { mem.clear(); failed.clear(); try { for (const n of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, n)); } catch {} }
  return { get, clear };
};
