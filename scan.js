'use strict';
// Détection des apps installées : raccourcis du menu Démarrer, jeux Steam, applications du Microsoft Store.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const JUNK = /uninstall|désinstall|desinstall|readme|lisez-moi|licen[cs]e|documentation|release notes|changelog|manual|manuel|\bhelp\b|\baide\b|support|site web|website|visit |^visiter|^configure |^repair|^réparer/i;
const JUNK_STEAM = /steamworks|redistributable|proton|steam linux runtime|steamvr performance/i;

function walk(dir, depth, out) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) walk(p, depth - 1, out); }
    else if (/\.lnk$/i.test(e.name)) out.push(p);
  }
}

// Raccourcis du menu Démarrer (système + utilisateur)
function startMenuApps(roots) {
  const files = [];
  roots.filter(Boolean).forEach(r => walk(r, 4, files));
  const seen = new Set(), out = [];
  for (const f of files) {
    const name = path.basename(f).replace(/\.lnk$/i, '').trim();
    if (!name || JUNK.test(name)) continue;
    const key = name.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
    out.push({ name, target: f, kind: 'app' });
  }
  return out;
}

function runPs(script, timeout) {
  return new Promise((resolve) => {
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
      { windowsHide: true, timeout: timeout || 60000, maxBuffer: 16 * 1024 * 1024 }, (err, out) => resolve({ err, out: String(out || '') }));
  });
}

// Applications du Microsoft Store (UWP) avec leur logo
const UWP_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$apps = Get-StartApps | Where-Object { $_.AppID -match '!' }
$loc = @{}
Get-AppxPackage | ForEach-Object { $loc[$_.PackageFamilyName] = $_.InstallLocation }
$suffix = @('.targetsize-256','.targetsize-96','.targetsize-64','.targetsize-48','.scale-400','.scale-200','.scale-100','')
$out = foreach ($a in $apps) {
  $fam = $a.AppID.Split('!')[0]; $l = $loc[$fam]; $logo = ''
  if ($l) {
    try {
      [xml]$m = Get-Content -LiteralPath (Join-Path $l 'AppxManifest.xml') -Raw
      $ve = $m.SelectNodes("//*[local-name()='VisualElements']") | Select-Object -First 1
      $rel = $ve.Square44x44Logo; if (-not $rel) { $rel = $ve.Logo }
      if ($rel) {
        $p = Join-Path $l $rel; $dir = Split-Path $p; $base = [IO.Path]::GetFileNameWithoutExtension($p); $ext = [IO.Path]::GetExtension($p)
        foreach ($s in $suffix) { $c = Join-Path $dir ($base + $s + $ext); if (Test-Path -LiteralPath $c) { $logo = $c; break } }
      }
    } catch {}
  }
  [pscustomobject]@{ name = $a.Name; id = $a.AppID; logo = $logo }
}
ConvertTo-Json -InputObject @($out) -Compress
`;
async function storeApps(log) {
  const { err, out } = await runPs(UWP_SCRIPT, 90000);
  if (err && !out) { log('[scan] store', String(err)); return []; }
  try {
    const arr = JSON.parse(out.trim() || '[]');
    return (Array.isArray(arr) ? arr : [arr]).filter(a => a && a.name && !JUNK.test(a.name))
      .map(a => ({ name: a.name, target: 'shell:AppsFolder\\' + a.id, kind: 'store', iconFrom: a.logo || '' }));
  } catch (e) { log('[scan] store json', String(e), out.slice(0, 200)); return []; }
}

// Jeux Steam installés (toutes les bibliothèques)
function steamRoot() {
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 5000 }, (err, out) => {
      const m = !err && String(out).match(/SteamPath\s+REG_SZ\s+(.+)/i);
      resolve(m ? path.normalize(m[1].trim()) : null);
    });
  });
}
function steamGames(root, extraRoots) {
  const libs = new Set();
  [root, ...(extraRoots || [])].filter(Boolean).forEach(r => libs.add(path.normalize(r)));
  for (const r of [...libs]) {
    try {
      const t = fs.readFileSync(path.join(r, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of t.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.normalize(m[1].replace(/\\\\/g, '\\')));
    } catch {}
  }
  const out = [], seen = new Set();
  for (const lib of libs) {
    let files = []; try { files = fs.readdirSync(path.join(lib, 'steamapps')).filter(f => /^appmanifest_\d+\.acf$/.test(f)); } catch { continue; }
    for (const f of files) {
      try {
        const t = fs.readFileSync(path.join(lib, 'steamapps', f), 'utf8');
        const id = (t.match(/"appid"\s+"(\d+)"/) || [])[1], name = (t.match(/"name"\s+"([^"]+)"/) || [])[1];
        if (!id || !name || seen.has(id) || JUNK_STEAM.test(name)) continue; seen.add(id);
        out.push({ name, target: 'steam://rungameid/' + id, kind: 'steam' });
      } catch {}
    }
  }
  return out;
}

async function run(log) {
  const env = process.env;
  const roots = [path.join(env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), path.join(env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
  const [store, sroot] = await Promise.all([storeApps(log), steamRoot()]);
  const steam = steamGames(sroot, ['C:\\Program Files (x86)\\Steam']);
  let apps = startMenuApps(roots);
  // les raccourcis Steam des jeux (ex. « Skyrim ») font doublon avec les jeux détectés
  const steamNames = new Set(steam.map(g => g.name.toLowerCase()));
  apps = apps.filter(a => !steamNames.has(a.name.toLowerCase()));
  const seen = new Set(apps.map(a => a.name.toLowerCase()));
  const items = [...steam, ...apps, ...store.filter(a => !seen.has(a.name.toLowerCase()))];
  items.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  log('[scan]', 'steam', steam.length, 'apps', apps.length, 'store', store.length);
  return { ok: true, items };
}

// Dossier d'installation d'un jeu Steam (pour savoir si le jeu tourne)
async function steamInstallDir(id) {
  const root = await steamRoot();
  const libs = new Set([root, 'C:\\Program Files (x86)\\Steam'].filter(Boolean).map(r => path.normalize(r)));
  for (const r of [...libs]) {
    try { const t = fs.readFileSync(path.join(r, 'steamapps', 'libraryfolders.vdf'), 'utf8'); for (const m of t.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.normalize(m[1].replace(/\\\\/g, '\\'))); } catch {}
  }
  for (const lib of libs) {
    try {
      const t = fs.readFileSync(path.join(lib, 'steamapps', 'appmanifest_' + id + '.acf'), 'utf8');
      const d = (t.match(/"installdir"\s+"([^"]+)"/) || [])[1];
      if (d) return path.join(lib, 'steamapps', 'common', d);
    } catch {}
  }
  return null;
}

module.exports = { run, startMenuApps, steamGames, steamInstallDir };
