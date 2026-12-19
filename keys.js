'use strict';
// Raccourcis clavier + exécution de macros à étapes (commande, raccourci, app/lien, pause)
const { execFile, exec } = require('child_process');

const VK = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5B, windows: 0x5B, meta: 0x5B, super: 0x5B,
  esc: 0x1B, escape: 0x1B, enter: 0x0D, return: 0x0D, tab: 0x09, space: 0x20, backspace: 0x08, delete: 0x2E, del: 0x2E, insert: 0x2D,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  printscreen: 0x2C, prtsc: 0x2C, pause: 0x13, capslock: 0x14,
  volup: 0xAF, voldown: 0xAE, mute: 0xAD, next: 0xB0, prev: 0xB1, previous: 0xB1, stop: 0xB2, playpause: 0xB3, play: 0xB3,
  ',': 0xBC, '.': 0xBE, ';': 0xBA, '=': 0xBB, '-': 0xBD, '/': 0xBF, '`': 0xC0, '[': 0xDB, ']': 0xDD, '\\': 0xDC, "'": 0xDE
};
const EXT = new Set([0x5B, 0x2D, 0x2E, 0x24, 0x23, 0x21, 0x22, 0x26, 0x28, 0x25, 0x27, 0x2C]);  // touches « étendues »

// "ctrl+shift+esc" -> [0x11, 0x10, 0x1B] ; null si une touche est inconnue
function parseKeys(combo) {
  const out = [];
  for (const raw of String(combo || '').toLowerCase().split('+').map(s => s.trim()).filter(Boolean)) {
    let c = VK[raw];
    if (c == null && /^f([1-9]|1\d|2[0-4])$/.test(raw)) c = 0x6F + parseInt(raw.slice(1), 10);
    if (c == null && /^[a-z]$/.test(raw)) c = raw.toUpperCase().charCodeAt(0);
    if (c == null && /^[0-9]$/.test(raw)) c = raw.charCodeAt(0);
    if (c == null) return null;
    out.push(c);
  }
  return out.length ? out : null;
}

function sendKeys(combo) {
  return new Promise((resolve) => {
    const codes = parseKeys(combo);
    if (!codes) return resolve(false);
    const ev = (c, f) => `[W.U]::keybd_event(${c},0,${f},[UIntPtr]::Zero)`;
    const down = codes.map(c => ev(c, EXT.has(c) ? 1 : 0)).join(';');
    const up = codes.slice().reverse().map(c => ev(c, EXT.has(c) ? 3 : 2)).join(';');
    const script = `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte b,byte s,uint f,UIntPtr e);'; ${down}; Start-Sleep -Milliseconds 40; ${up}`;
    execFile('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 10000 }, (err) => resolve(!err));
  });
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// steps : [{t:'cmd'|'keys'|'app'|'wait', v}]
async function runSteps(steps, { launch, log }) {
  if (!Array.isArray(steps)) return false;
  for (const s of steps.slice(0, 40)) {
    if (!s || typeof s !== 'object') continue;
    const v = String(s.v == null ? '' : s.v).trim();
    try {
      if (s.t === 'wait') await sleep(Math.min(30000, Math.max(0, parseFloat(v.replace(',', '.')) * 1000 || 0)));
      else if (s.t === 'keys') await sendKeys(v);
      else if (s.t === 'app') { if (v) launch(v); }
      else if (v) exec(v, { windowsHide: true });
    } catch (e) { if (log) log('macro', String(e)); }
    if (s.t !== 'wait') await sleep(120);
  }
  return true;
}

module.exports = { parseKeys, sendKeys, runSteps };
