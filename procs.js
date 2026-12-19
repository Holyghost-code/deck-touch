'use strict';
// Applications en cours d'exécution : repère quelles tuiles correspondent à un programme ouvert, et remet sa fenêtre au premier plan.
const { execFile } = require('child_process');
const { shell } = require('electron');
const fs = require('fs');
const path = require('path');

module.exports = function makeProcs(log, scanner) {
  let cache = { t: 0, list: [] }, busy = null;
  const specs = new Map();
  const low = (s) => String(s || '').toLowerCase();
  const expand = (s) => String(s || '').replace(/%([^%]+)%/g, (_, v) => process.env[v] || '');

  const LIST_PS = `$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
$o = Get-Process | ForEach-Object { [pscustomobject]@{ pid=$_.Id; name=$_.ProcessName; path=$_.Path; hwnd=[int64]$_.MainWindowHandle } }
ConvertTo-Json -InputObject @($o) -Compress`;

  const runPs = (script, timeout) => new Promise((resolve) => {
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
      { windowsHide: true, timeout: timeout || 15000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => resolve({ err, out: String(out || '') }));
  });

  function list() {
    if (Date.now() - cache.t < 2500) return Promise.resolve(cache.list);
    if (busy) return busy;
    busy = runPs(LIST_PS).then(({ err, out }) => {
      try { const a = JSON.parse(out.trim() || '[]'); cache = { t: Date.now(), list: Array.isArray(a) ? a : [a] }; }
      catch (e) { if (err) log('[run] liste', String(err)); }
      return cache.list;
    }).finally(() => { busy = null; });
    return busy;
  }

  async function makeSpec(target) {
    let m;
    if ((m = target.match(/^steam:\/\/rungameid\/(\d+)/i))) {
      const dir = await scanner.steamInstallDir(m[1]).catch(() => null);
      return dir ? { dir } : null;
    }
    if (/^shell:AppsFolder\\/i.test(target)) {
      const pfn = target.split('\\').pop().split('!')[0], i = pfn.lastIndexOf('_');
      return i > 0 ? { pkgName: low(pfn.slice(0, i)), pkgPub: low(pfn.slice(i + 1)) } : null;
    }
    if (/^https?:\/\//i.test(target)) return null;
    if ((m = target.match(/^([a-z][a-z0-9+.-]*):\/\//i)) && m[1].length > 1) return { names: [low(m[1])] };
    let p = target.replace(/^"|"$/g, '');
    const names = [];
    if (/\.lnk$/i.test(p)) {
      try {
        const l = shell.readShortcutLink(p);
        const t = expand(l.target);
        // raccourcis vers un lanceur (Update.exe --processStart Discord.exe) : on retient aussi l'exe cité dans les arguments
        const a = String(l.args || '').match(/([^\\/\s"]+)\.exe/i); if (a) names.push(low(a[1]));
        p = t;
      } catch (e) { return null; }
    }
    if (!/\.exe$/i.test(p)) return null;
    return { exe: path.isAbsolute(p) ? low(p) : '', base: low(path.basename(p, '.exe')), names };
  }
  async function spec(target) {
    if (!specs.has(target)) specs.set(target, await makeSpec(target).catch(() => null));
    return specs.get(target);
  }
  function matches(s, pr) {
    const pp = low(pr.path), nm = low(pr.name);
    if ('base' in s) {
      if (s.exe && pp) { if (pp === s.exe) return true; } else if (nm === s.base) return true;
      if (s.names && s.names.includes(nm)) return true;
      return false;
    }
    if (s.dir) return !!pp && pp.startsWith(low(s.dir) + '\\');
    if (s.pkgName) return !!pp && pp.includes('\\windowsapps\\' + s.pkgName + '_') && pp.includes('__' + s.pkgPub);
    if (s.names) return s.names.includes(nm);
    return false;
  }

  async function state(targets) {
    const procs = await list(), out = {};
    for (const t of (Array.isArray(targets) ? targets : []).slice(0, 400)) {
      if (typeof t !== 'string') continue;
      const s = await spec(t); if (!s) continue;
      const hit = procs.filter(p => matches(s, p));
      if (hit.length) out[t] = hit.some(p => p.hwnd) ? 2 : 1;   // 2 = fenêtre repérable, 1 = en cours sans fenêtre
    }
    return out;
  }

  async function focus(target) {
    const s = await spec(target); if (!s) return { ok: false };
    const procs = await list();
    const hit = procs.find(p => p.hwnd && matches(s, p)); if (!hit) return { ok: false };
    const ps = `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e);'
$h=[IntPtr]${Math.trunc(hit.hwnd)}
if([W.U]::IsIconic($h)){[W.U]::ShowWindowAsync($h,9)|Out-Null}
[W.U]::keybd_event(0x12,0,0,[UIntPtr]::Zero); [W.U]::keybd_event(0x12,0,2,[UIntPtr]::Zero)
[W.U]::SetForegroundWindow($h)|Out-Null`;
    const { err } = await runPs(ps, 8000);
    if (err) { log('[run] focus', target, String(err)); return { ok: false }; }
    return { ok: true };
  }
  return { state, focus };
};
