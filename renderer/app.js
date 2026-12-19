'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

let config = { apps: [], macros: [] };
let editing = false;
let statsTimer = null, mixTimer = null;

/* ---------- Horloge ---------- */
function tick() {
  $('#clock').textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
setInterval(tick, 10000); tick();

/* ---------- Navigation ---------- */
let lastTab = 'launcher';
function showTab(name) {
  if (name !== 'system') lastTab = name;
  $('#btnSys').classList.toggle('on', name === 'system');
  $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name));
  $$('.navbtn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  clearInterval(statsTimer); clearInterval(mixTimer);
  if (name === 'mixer') { refreshMixer(); mixTimer = setInterval(refreshMixer, 1000); }
  if (name === 'monitor') { refreshStats(); statsTimer = setInterval(refreshStats, 2000); }
  if (name === 'macros') renderPages('macros');
  setTimeout(buildFocusList, 0);
}
$$('.navbtn').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('#btnSys').addEventListener('click', () => showTab($('#tab-system').classList.contains('active') ? lastTab : 'system'));

/* ---------- Tuiles (apps + macros) ---------- */
const COLORS = ['', '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#06b6d4', '#64748b'];
const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };

const PGK = {
  apps: { list: 'apps', pages: 'pages', box: '#pages', bar: '#pagebar', dots: '#pagedots', cur: null, lastCols: 0, defId: 'p1', defName: 'Accueil', defIcon: '🏠' },
  macros: { list: 'macros', pages: 'mpages', box: '#mpages', bar: '#mpagebar', dots: '#mpagedots', cur: null, lastCols: 0, defId: 'm1', defName: 'Macros', defIcon: '⚡' }
};
const pgs = (k) => config[PGK[k].pages];
function ensurePages(kind = 'apps') {
  const K = PGK[kind];
  if (!Array.isArray(config[K.pages]) || !config[K.pages].length) config[K.pages] = [{ id: K.defId, name: K.defName, icon: K.defIcon }];
  if (kind === 'apps') {
    const n0 = config.apps.length;
    config.apps = config.apps.filter(a => !a.spacer);   // les « espaces vides » n'existent plus : le placement est libre
    if (config.apps.length !== n0) save();
  }
  const ids = new Set(config[K.pages].map(p => p.id));
  config[kind].forEach(a => { if (!ids.has(a.page)) a.page = config[K.pages][0].id; });
}
const pageIdx = (kind = 'apps') => Math.max(0, pgs(kind).findIndex(p => p.id === PGK[kind].cur));

function renderGrid(kind) { renderPages(kind); }

function makeTile(kind, item, i, grid) {
  const b = document.createElement('div');
  b.className = 'tile';
  b.tabIndex = 0;
  b.setAttribute('role', 'button');
  b.dataset.idx = i;
  const [w, h] = (item.size || '1x1').split('x').map(Number);
  if (w > 1) b.style.gridColumn = 'span ' + w;
  if (h > 1) b.style.gridRow = 'span ' + h;
  if (w > 1 || h > 1) b.classList.add('big-tile');
  if (item.spacer) b.classList.add('spacer');
  if (item.color && !item.spacer) {
    const [r, g, bl] = hexToRgb(item.color);
    b.style.setProperty('--tc', item.color);
    b.style.background = `linear-gradient(145deg, rgba(${r},${g},${bl},calc(.55 * var(--tk, 1))), rgba(${r},${g},${bl},calc(.18 * var(--tk, 1)))), var(--tile-bg, var(--tile))`;
    b.classList.add('colored');
  }
  const wt = item.widget;
  if (wt) { b.classList.add('widget', 'w-' + wt); }
  b._item = item;
  b.innerHTML = `<span class="ico"></span><span class="nm"></span>
    <button class="edit" type="button" aria-label="Modifier">✎</button>
    <button class="del" type="button" aria-label="Supprimer">✕</button>
    <span class="grip">⠿</span><span class="rdot"></span>`;
  $('.ico', b).textContent = item.spacer ? '' : (item.icon || '⭐');
  if (item.folder) {
    b.classList.add('folder');
    const ic = $('.ico', b); ic.textContent = ''; ic.className = 'fgrid';
    item.items.slice(0, 4).forEach(ch => { const i = document.createElement('i'); i.textContent = ch.icon || '⭐'; ic.appendChild(i); fillMini(i, ch); });
  }
  $('.nm', b).textContent = item.spacer ? 'Espace vide' : item.name;
  if (wt) {
    $('.ico', b).remove(); $('.nm', b).remove();
    const body = document.createElement('div'); body.className = 'wbody'; b.prepend(body);
    b._size = [w, h]; b._item = item;
    initWidget(b, body, item, w, h);
  }
  b.addEventListener('click', (e) => {
    if (b._justDragged || b._lp) return;
    if (e.target.closest('.del')) { removeTile(kind, i); return; }
    if (e.target.closest('.edit')) { item.folder ? openFolderForm(i) : openForm(kind, i); return; }
    if (editing || wt || item.spacer) return;
    if (item.folder) { openFolder(i); return; }
    kind === 'apps' ? launchApp(item.target) : runMacro(item);
  });
  attachLongPress(b, () => tileMenu(b, i, item, kind), wt ? 'button, input, a, select, .sp-track, .sp-vol, .sp-btn, .sp-ico, .md-ctl, [role=slider]' : '');
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } });
  attachFreeDrag(b, kind);
  if (kind === 'apps' && !wt && !item.spacer && item.official !== false && (item.iconFrom || item.target)) applyIcon(b, item.iconFrom || item.target);
  return b;
}

/* ---------- Apps ouvertes, appui long, dossiers ---------- */
const running = new Map();   // target -> 0 | 1 | 2
function launchApp(target) {
  if (running.get(target) === 2) {
    window.deck.focusApp(target).then(r => { if (!r || !r.ok) window.deck.launch(target); }).catch(() => window.deck.launch(target));
  } else window.deck.launch(target);
}
function allApps() { return config.apps.flatMap(a => a.folder ? a.items : [a]); }
function runTargets() { return [...new Set(allApps().map(a => a.target).filter(t => t && !/^https?:/i.test(t)))]; }
let runBusy = false;
async function pollRun() {
  if (runBusy || document.hidden || !$('#tab-launcher').classList.contains('active')) return;
  runBusy = true;
  try {
    const st = await window.deck.runState(runTargets());
    running.clear(); Object.keys(st || {}).forEach(t => running.set(t, st[t]));
    paintRunning();
  } catch (_) {} finally { runBusy = false; }
}
function paintRunning() {
  $$('#pages .tile').forEach(t => {
    const it = t._item; if (!it) return;
    const on = it.folder ? it.items.some(c => running.get(c.target)) : !!running.get(it.target);
    t.classList.toggle('running', on);
  });
  $$('.fdview .tile').forEach(t => t.classList.toggle('running', !!(t._item && running.get(t._item.target))));
}
setInterval(pollRun, 3000);

function fillMini(el, item) {
  if (!item.target || item.official === false) return;
  window.deck.icon(item.iconFrom || item.target).then(r => {
    if (!r || !r.url || !el.isConnected) return;
    el.textContent = ''; el.style.backgroundImage = `url("${r.url}")`; el.classList.add('img');
  }).catch(() => {});
}

function removeTile(kind, i) {
  const it = config[kind][i];
  if (it && it.folder) config[kind].splice(i, 1, ...it.items.map(c => ({ ...c, page: it.page })));   // dissoudre : rien n'est perdu
  else config[kind].splice(i, 1);
  save(); renderGrid(kind);
}

/* Appui long (sans passer par le mode Éditer) */
function attachLongPress(el, fn, ignoreSel) {
  let t = 0, sx = 0, sy = 0;
  const cancel = () => { clearTimeout(t); t = 0; if (el._lp) setTimeout(() => { el._lp = false; }, 80); };
  el.addEventListener('pointerdown', (e) => {
    if (editing || e.button > 0 || (ignoreSel && e.target.closest(ignoreSel))) return;
    sx = e.clientX; sy = e.clientY; cancel();
    t = setTimeout(() => { t = 0; el._lp = true; fn(e); }, 550);
  });
  el.addEventListener('pointermove', (e) => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 12) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => el.addEventListener(ev, cancel));
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!editing) { el._lp = true; setTimeout(() => { el._lp = false; }, 400); fn(e); } });
}
function showMenu(anchor, entries) {
  closeMenu();
  const m = document.createElement('div'); m.id = 'ctx'; m.className = 'ctxmenu';
  entries.forEach(([label, fn, danger]) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (danger) b.classList.add('danger');
    b.addEventListener('click', (e) => { e.stopPropagation(); if (danger && !b._ok) { b._ok = true; b.textContent = 'Confirmer : ' + label.replace(/^\S+\s/, ''); return; } closeMenu(); fn(); });
    m.appendChild(b);
  });
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), mr = m.getBoundingClientRect();
  let x = r.left + r.width / 2 - mr.width / 2, y = r.bottom + 8;
  if (y + mr.height > window.innerHeight - 8) y = Math.max(8, r.top - mr.height - 8);
  m.style.left = Math.max(8, Math.min(window.innerWidth - mr.width - 8, x)) + 'px'; m.style.top = y + 'px';
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  function outside(e) { if (!m.contains(e.target)) { closeMenu(); e.stopPropagation(); } }
  m._outside = outside;
}
function closeMenu() { const m = $('#ctx'); if (m) { document.removeEventListener('pointerdown', m._outside, true); m.remove(); } }
function tileMenu(tile, i, item, kind = 'apps') {
  const e = [];
  if (!item.folder && running.get(item.target)) e.push(['↻ Nouvelle instance', () => window.deck.launch(item.target)]);
  e.push(['✏️ Modifier', () => item.folder ? openFolderForm(i) : openForm(kind, i)]);
  e.push(['↔ Déplacer', () => { if (!editing) $('#btnEdit').click(); }]);
  e.push([item.folder ? '🗑 Dissoudre le dossier' : '🗑 Supprimer', () => removeTile(kind, i), true]);
  showMenu(tile, e);
}

/* Dossiers */
let fdOpen = null;
function openFolder(i) {
  const it = config.apps[i]; if (!it || !it.folder) return;
  fdOpen = it;
  $('#fdTitle').textContent = it.name;
  const g = $('#fdGrid'); g.innerHTML = '';
  it.items.forEach((ch, k) => {
    const t = document.createElement('div'); t.className = 'tile'; t.tabIndex = 0; t._item = ch;
    t.innerHTML = '<span class="ico"></span><span class="nm"></span><span class="rdot"></span>';
    $('.ico', t).textContent = ch.icon || '⭐'; $('.nm', t).textContent = ch.name;
    if (ch.color) { const [r, gg, bl] = hexToRgb(ch.color); t.style.background = `linear-gradient(145deg, rgba(${r},${gg},${bl},.55), rgba(${r},${gg},${bl},.18)), var(--tile)`; t.classList.add('colored'); }
    if (ch.official !== false && (ch.iconFrom || ch.target)) applyIcon(t, ch.iconFrom || ch.target);
    t.addEventListener('click', () => { if (t._lp) return; closeFolder(); launchApp(ch.target); });
    attachLongPress(t, () => showMenu(t, [
      ['↗ Sortir du dossier', () => { it.items.splice(k, 1); const o = { ...ch, page: it.page }; delete o.col; delete o.row; config.apps.push(o); if (!it.items.length) config.apps.splice(config.apps.indexOf(it), 1); save(); closeFolder(); renderPages(); }],
      ['🗑 Supprimer', () => { it.items.splice(k, 1); if (!it.items.length) config.apps.splice(config.apps.indexOf(it), 1); save(); closeFolder(); renderPages(); }, true]
    ]));
    g.appendChild(t);
  });
  $('#fdView').classList.remove('hidden'); paintRunning();
}
function closeFolder() { $('#fdView').classList.add('hidden'); fdOpen = null; }
$('#fdClose').addEventListener('click', closeFolder);
$('#fdView').addEventListener('pointerdown', (e) => { if (e.target.id === 'fdView') closeFolder(); });
let fdEditing = -1;
function openFolderForm(i) { fdEditing = i; $('#fdName').value = config.apps[i].name || 'Dossier'; $('#fdModal').classList.remove('hidden'); $('#fdName').focus(); $('#fdName').select(); }
$('#fdCancel').addEventListener('click', () => $('#fdModal').classList.add('hidden'));
$('#fdForm').addEventListener('submit', (e) => {
  e.preventDefault(); const it = config.apps[fdEditing]; if (it) { it.name = $('#fdName').value.trim() || 'Dossier'; save(); renderPages(); }
  $('#fdModal').classList.add('hidden');
});
$('#fdDissolve').addEventListener('click', () => { removeTile('apps', fdEditing); $('#fdModal').classList.add('hidden'); });

function addTile(cls, ico, label, fn) {
  const t = document.createElement('button');
  t.className = 'tile add ' + cls;
  t.innerHTML = `<span class="ico">${ico}</span><span>${label}</span>`;
  t.addEventListener('click', fn);
  return t;
}

/* Placement libre façon icônes Windows : chaque tuile a une case (col, row) et une taille (span) */
function gridCols(kind = 'apps') {
  const w = Math.max($(PGK[kind].box).clientWidth, window.innerWidth - 48) - 8;
  return Math.max(1, Math.floor((w + 16) / (190 + 16)));
}
function layoutPage(entries, cols) {
  const occ = new Set(), out = new Map();
  const dims = ([it]) => { const [w, h] = (it.size || '1x1').split('x').map(Number); return [Math.min(w || 1, cols), h || 1]; };
  const free = (c, r, w, h) => {
    if (c < 1 || r < 1 || c + w - 1 > cols) return false;
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (occ.has(y + ',' + x)) return false;
    return true;
  };
  const take = (c, r, w, h, i) => { for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) occ.add(y + ',' + x); out.set(i, { col: c, row: r, w, h }); };
  const pending = [];
  entries.forEach((e) => {
    const [it, i] = e, [w, h] = dims(e);
    if (Number.isInteger(it.col) && Number.isInteger(it.row) && free(it.col, it.row, w, h)) take(it.col, it.row, w, h, i); else pending.push(e);
  });
  pending.forEach((e) => {
    const [, i] = e, [w, h] = dims(e);
    for (let r = 1; ; r++) {
      let done = false;
      for (let c = 1; c + w - 1 <= cols; c++) if (free(c, r, w, h)) { take(c, r, w, h, i); done = true; break; }
      if (done) break;
    }
  });
  return out;
}

/* Glisser-déposer libre (apps) : la tuile se pose où on veut, sur la case libre la plus proche */
function attachFreeDrag(tile, kind) {
  tile.addEventListener('pointerdown', (e) => {
    if (!editing || e.button > 0 || e.target.closest('.del, .edit') || !tile._span) return;
    const sx = e.clientX, sy = e.clientY, pid = e.pointerId, [w, h] = tile._span;
    let started = false, ghost = null, ox = 0, oy = 0, raf = 0, lastX = sx, lastY = sy;
    let cur = tile.parentNode, ph = null, target = null, edgeT = 0, edgeDir = 0;

    const begin = () => {
      started = true;
      const r = tile.getBoundingClientRect();
      ox = sx - r.left; oy = sy - r.top;
      ghost = tile.cloneNode(true); ghost.classList.add('ghost');
      ghost.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:999;pointer-events:none`;
      document.body.appendChild(ghost);
      tile.classList.add('dragging');
      try { tile.setPointerCapture(pid); } catch (_) {}
      ph = document.createElement('div'); ph.className = 'dropph'; cur.appendChild(ph);
      loop();
    };
    const place = () => {
      const cols = +cur.dataset.cols, cs = getComputedStyle(cur);
      const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0, padT = parseFloat(cs.paddingTop) || 0, gap = parseFloat(cs.columnGap) || 16;
      const rect = cur.getBoundingClientRect();
      const cw = (cur.clientWidth - padL - padR - gap * (cols - 1)) / cols;
      const x = lastX - ox - rect.left - padL, y = lastY - oy - rect.top - padT + cur.scrollTop;
      let c = Math.round(x / (cw + gap)) + 1, r = Math.round(y / (160 + gap)) + 1;
      c = Math.max(1, Math.min(cols - w + 1, c)); r = Math.max(1, r);
      const occ = new Set(); let maxRow = 0;
      $$('.tile:not(.add):not(.dragging)', cur).forEach(t => {
        if (!t._pos) return; const [tw, th] = t._span;
        for (let yy = t._pos.row; yy < t._pos.row + th; yy++) for (let xx = t._pos.col; xx < t._pos.col + tw; xx++) occ.add(yy + ',' + xx);
        maxRow = Math.max(maxRow, t._pos.row + th - 1);
      });
      const free = (cc, rr) => { for (let yy = rr; yy < rr + h; yy++) for (let xx = cc; xx < cc + w; xx++) if (occ.has(yy + ',' + xx)) return false; return true; };
      let best = null;
      if (free(c, r)) best = { col: c, row: r };
      else {
        let bd = Infinity;
        for (let rr = 1; rr <= maxRow + h + 1; rr++) for (let cc = 1; cc + w - 1 <= cols; cc++) {
          if (!free(cc, rr)) continue; const d = (cc - c) ** 2 + (rr - r) ** 2; if (d < bd) { bd = d; best = { col: cc, row: rr }; }
        }
      }
      // déposé au centre d'une autre tuile : on crée un dossier (ou on l'ajoute à un dossier existant)
      $$('.mergehl').forEach(n => n.classList.remove('mergehl'));
      const me = tile._item, under = (kind === 'apps' && me && !me.widget && !me.folder) ? document.elementsFromPoint(lastX, lastY).find(el =>
        el.classList && el.classList.contains('tile') && !el.classList.contains('add') && !el.classList.contains('ghost') && el !== tile && el.parentNode === cur && el._item && !el._item.widget && (el._item.folder || (el._span && el._span[0] === 1 && el._span[1] === 1))) : null;
      if (under) {
        const ur = under.getBoundingClientRect(), fx = (lastX - ur.left) / ur.width, fy = (lastY - ur.top) / ur.height;
        if (fx > .2 && fx < .8 && fy > .2 && fy < .8) {
          under.classList.add('mergehl'); ph.style.display = 'none';
          target = { merge: under, grid: cur }; return;
        }
      }
      ph.style.display = '';
      if (!best) return;
      target = { col: best.col, row: best.row, grid: cur };
      ph.style.gridColumn = `${best.col} / span ${w}`; ph.style.gridRow = `${best.row} / span ${h}`;
    };
    const loop = () => {
      if (!started) return;
      ghost.style.left = (lastX - ox) + 'px'; ghost.style.top = (lastY - oy) + 'px';
      const pr = cur.getBoundingClientRect();
      if (lastY < pr.top + 70) cur.scrollTop -= 14; else if (lastY > pr.bottom - 70) cur.scrollTop += 14;
      const dir = lastX < 60 ? -1 : lastX > window.innerWidth - 60 ? 1 : 0;
      if (dir !== edgeDir) {
        clearTimeout(edgeT); edgeDir = dir;
        if (dir) edgeT = setTimeout(() => {
          const PL = pgs(kind), i = pageIdx(kind) + dir; if (i < 0 || i >= PL.length) return;
          const nid = PL[i].id, ng = $(`${PGK[kind].box} .grid[data-page="${nid}"]`);
          goPage(nid, true, kind); ph.remove(); cur = ng; cur.appendChild(ph); edgeDir = 0;
        }, 700);
      }
      place();
      raf = requestAnimationFrame(loop);
    };
    const onMove = (ev) => {
      if (ev.pointerId !== pid) return;
      lastX = ev.clientX; lastY = ev.clientY;
      if (!started && Math.hypot(lastX - sx, lastY - sy) > 10) begin();
      if (started) ev.preventDefault();
    };
    const finish = (ev) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', finish);
      cancelAnimationFrame(raf); clearTimeout(edgeT);
      if (!started) return;
      started = false; ghost.remove(); if (ph) ph.remove(); tile.classList.remove('dragging');
      tile._justDragged = true; setTimeout(() => { tile._justDragged = false; }, 50);
      // on mémorise la position de toutes les tuiles (celles posées automatiquement deviennent fixes)
      $$(`${PGK[kind].box} .grid`).forEach(g => $$('.tile:not(.add)', g).forEach(t => {
        const it = config[kind][+t.dataset.idx]; if (!it || !t._pos) return;
        it.page = g.dataset.page; it.col = t._pos.col; it.row = t._pos.row;
      }));
      $$('.mergehl').forEach(n => n.classList.remove('mergehl'));
      let newFolder = null;
      if (target && target.merge) {
        const me = config.apps[+tile.dataset.idx], un = config.apps[+target.merge.dataset.idx];
        if (me && un && me !== un) {
          const strip = (o) => { const c = { ...o }; delete c.page; delete c.col; delete c.row; return c; };
          if (un.folder) un.items.push(strip(me));
          else { newFolder = { folder: true, name: 'Dossier', page: un.page, col: un.col, row: un.row, items: [strip(un), strip(me)] }; config.apps[config.apps.indexOf(un)] = newFolder; }
          config.apps = config.apps.filter(x => x !== me);
          PGK.apps.cur = un.page;
        }
      } else if (target) { const it = config[kind][+tile.dataset.idx]; it.page = target.grid.dataset.page; it.col = target.col; it.row = target.row; PGK[kind].cur = it.page; }
      save(); renderPages(kind);
      if (newFolder) openFolderForm(config.apps.indexOf(newFolder));
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  });
}

/* ---------- Pages (Lanceur et Macros) ---------- */
function renderPages(kind = 'apps') {
  ensurePages(kind);
  const K = PGK[kind], L = pgs(kind);
  if (!L.some(p => p.id === K.cur)) K.cur = L[0].id;
  const box = $(K.box);
  const keep = box.scrollLeft;
  const cols = gridCols(kind); K.lastCols = cols;
  box.innerHTML = '';
  L.forEach(pg => {
    const grid = document.createElement('div');
    grid.className = 'grid page';
    grid.dataset.kind = kind; grid.dataset.page = pg.id;
    grid.dataset.cols = cols;
    grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    const entries = config[kind].map((it, i) => [it, i]).filter(([it]) => it.page === pg.id);
    const lay = layoutPage(entries, cols);
    let maxRow = 0;
    entries.forEach(([item, i]) => {
      const t = makeTile(kind, item, i, grid), p = lay.get(i);
      t._pos = { col: p.col, row: p.row }; t._span = [p.w, p.h];
      t.style.gridColumn = `${p.col} / span ${p.w}`; t.style.gridRow = `${p.row} / span ${p.h}`;
      maxRow = Math.max(maxRow, p.row + p.h - 1);
      grid.appendChild(t);
    });
    grid.style.setProperty('--xr', maxRow + 1);
    box.appendChild(grid);
  });
  box.scrollLeft = keep;
  requestAnimationFrame(() => { goPage(K.cur, false, kind); });
  paintPageBar(kind);
  buildFocusList();
}
function paintPageBar(kind = 'apps') {
  const K = PGK[kind], L = pgs(kind);
  const bar = $(K.bar); bar.innerHTML = '';
  L.forEach(pg => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pgchip' + (pg.id === K.cur ? ' on' : '');
    b.dataset.page = pg.id;
    b.innerHTML = `<span class="pi"></span><span class="pn"></span>`;
    $('.pi', b).textContent = pg.icon || '📄'; $('.pn', b).textContent = pg.name;
    b.addEventListener('click', () => { if (pg.id === K.cur && editing) openPageForm(pg.id, kind); else goPage(pg.id, true, kind); });
    bar.appendChild(b);
  });
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'pgchip pgadd'; add.textContent = '＋ Page';
  add.addEventListener('click', () => openPageForm(null, kind));
  bar.appendChild(add);
  const dots = $(K.dots); dots.innerHTML = '';
  if (L.length > 1) L.forEach(pg => { const d = document.createElement('i'); if (pg.id === K.cur) d.className = 'on'; dots.appendChild(d); });
}
function goPage(id, smooth, kind = 'apps') {
  const K = PGK[kind], L = pgs(kind), box = $(K.box);
  const i = Math.max(0, L.findIndex(p => p.id === id));
  K.cur = L[i].id;
  box.scrollTo({ left: i * box.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  $$(`${K.bar} .pgchip[data-page]`).forEach(c => c.classList.toggle('on', c.dataset.page === K.cur));
  $$(`${K.dots} i`).forEach((d, k) => d.classList.toggle('on', k === i));
}
Object.keys(PGK).forEach((kind) => {
  const K = PGK[kind], box = $(K.box);
  let t = 0;
  box.addEventListener('scroll', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (!box.clientWidth) return;
      const L = pgs(kind), i = Math.min(L.length - 1, Math.max(0, Math.round(box.scrollLeft / box.clientWidth)));
      if (L[i] && L[i].id !== K.cur) { K.cur = L[i].id; paintPageBar(kind); }
    }, 80);
  });
  // Glisser vers la gauche / la droite avec la souris aussi
  let sx = 0, sl = 0, pid = null, moved = false;
  box.addEventListener('pointerdown', (e) => {
    if (editing || e.pointerType === 'touch' || e.button > 0 || e.target.closest('input,button,.sp-track,.sp-vol,.widget')) return;
    sx = e.clientX; sl = box.scrollLeft; pid = e.pointerId; moved = false;
  });
  window.addEventListener('pointermove', (e) => {
    if (pid !== e.pointerId) return;
    if (Math.abs(e.clientX - sx) > 12) { moved = true; box.style.scrollSnapType = 'none'; box.scrollLeft = sl - (e.clientX - sx); }
  });
  const end = (e) => {
    if (pid !== e.pointerId) return; pid = null;
    box.style.scrollSnapType = '';
    if (moved) { const L = pgs(kind), i = Math.round(box.scrollLeft / box.clientWidth); goPage(L[Math.min(L.length - 1, Math.max(0, i))].id, true, kind); }
  };
  window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
});
window.addEventListener('resize', () => Object.keys(PGK).forEach(kind => {
  if (!$(PGK[kind].box).closest('.tab.active')) return;
  if (gridCols(kind) !== PGK[kind].lastCols) renderPages(kind); else goPage(PGK[kind].cur, false, kind);
}));
$('#ebAdd').addEventListener('click', () => openForm('apps'));
$('#ebDetect').addEventListener('click', () => openScan());
$('#mebAdd').addEventListener('click', () => openForm('macros'));

/* Formulaire de page */
const PAGE_PRESETS = [['🎮', 'Jeux'], ['💬', 'Social'], ['🛠️', 'Outils'], ['🎵', 'Média'], ['🌐', 'Web'], ['⭐', 'Favoris'], ['💼', 'Travail'], ['📺', 'Vidéo']];
let pgEditing = null, pgKind = 'apps';
function openPageForm(id, kind = 'apps') {
  pgEditing = id; pgKind = kind; const L = pgs(kind), pg = id ? L.find(p => p.id === id) : null;
  $('#pgTitle').textContent = pg ? 'Modifier la page' : 'Nouvelle page';
  $('#pgName').value = pg ? pg.name : ''; $('#pgIcon').value = pg ? pg.icon : '📄';
  $('#pgDel').style.display = pg && L.length > 1 ? '' : 'none';
  $('#pgLeft').style.display = pg && L.indexOf(pg) > 0 ? '' : 'none';
  $('#pgRight').style.display = pg && L.indexOf(pg) < L.length - 1 ? '' : 'none';
  $('#pgPresets').style.display = pg ? 'none' : '';
  $('#pgModal').classList.remove('hidden'); $('#pgName').focus();
}
PAGE_PRESETS.forEach(([ic, nm]) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = ic + ' ' + nm;
  b.addEventListener('click', () => { $('#pgName').value = nm; $('#pgIcon').value = ic; });
  $('#pgPresets').appendChild(b);
});
$('#pgCancel').addEventListener('click', () => $('#pgModal').classList.add('hidden'));
$('#pgForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const L = pgs(pgKind), name = $('#pgName').value.trim() || 'Page', icon = $('#pgIcon').value.trim() || '📄';
  if (pgEditing) { const pg = L.find(p => p.id === pgEditing); pg.name = name; pg.icon = icon; }
  else { const pg = { id: (pgKind === 'macros' ? 'm' : 'p') + Date.now().toString(36), name, icon }; L.push(pg); PGK[pgKind].cur = pg.id; }
  save(); renderPages(pgKind); $('#pgModal').classList.add('hidden');
});
$('#pgDel').addEventListener('click', () => {
  const L = pgs(pgKind); if (!pgEditing || L.length < 2) return;
  const i = L.findIndex(p => p.id === pgEditing), dest = L[i === 0 ? 1 : i - 1].id;
  config[pgKind].forEach(a => { if (a.page === pgEditing) a.page = dest; });   // les tuiles ne sont pas perdues : elles passent à la page voisine
  L.splice(i, 1); PGK[pgKind].cur = dest; save(); renderPages(pgKind); $('#pgModal').classList.add('hidden');
});
const movePage = (d) => {
  const L = pgs(pgKind), i = L.findIndex(p => p.id === pgEditing), j = i + d;
  if (j < 0 || j >= L.length) return;
  [L[i], L[j]] = [L[j], L[i]];
  save(); renderPages(pgKind); $('#pgModal').classList.add('hidden');
};
$('#pgLeft').addEventListener('click', () => movePage(-1));
$('#pgRight').addEventListener('click', () => movePage(1));

const save = () => window.deck.setConfig(config);

/* Icônes officielles (exe, protocole, jeu Steam, site) */
const iconCache = new Map();
function applyIcon(tile, target) {
  const show = (r) => {
    if (!r || !tile.isConnected) return;
    if (r.kind === 'cover') {
      tile.classList.add('cover');
      tile.style.background = `linear-gradient(to top, rgba(0,0,0,.8), rgba(0,0,0,.05) 65%), url("${r.url}") center/cover`;
    } else {
      const img = new Image(); img.className = 'appico'; img.src = r.url; img.alt = '';
      const ico = $('.ico', tile); ico.replaceWith(img);
    }
  };
  if (iconCache.has(target)) return iconCache.get(target).then(show);
  const p = window.deck.icon(target).catch(() => null);
  iconCache.set(target, p);
  p.then(show);
}


/* ---------- Widgets : météo + musique ---------- */
const WMO = (c, day = 1) => {
  if (c === 0) return day ? ['☀️', 'Dégagé'] : ['🌙', 'Dégagé'];
  if (c === 1) return day ? ['🌤️', 'Plutôt dégagé'] : ['🌙', 'Plutôt dégagé'];
  if (c === 2) return ['⛅', 'Éclaircies'];
  if (c === 3) return ['☁️', 'Couvert'];
  if (c === 45 || c === 48) return ['🌫️', 'Brouillard'];
  if (c >= 51 && c <= 57) return ['🌦️', 'Bruine'];
  if ((c >= 61 && c <= 65) || c === 66 || c === 67) return ['🌧️', 'Pluie'];
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ['❄️', 'Neige'];
  if (c >= 80 && c <= 82) return ['🌦️', 'Averses'];
  if (c >= 95) return ['⛈️', 'Orage'];
  return ['🌡️', '—'];
};
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function initWidget(tile, body, item, w, h) {
  if (item.widget === 'weather') {
    body.innerHTML = '<div class="wx-load">Météo…</div>';
    tile._refresh = async () => {
      let r; try { r = await window.deck.weather(item.city || ''); } catch { r = { ok: false, error: 'indisponible' }; }
      if (!tile.isConnected) return;
      if (!r || !r.ok) { body.innerHTML = `<div class="wx-load">☁️ Météo indisponible<small>${esc(r && r.error || '')}</small></div>`; return; }
      const c = r.cur, [ico, desc] = WMO(c.weather_code, c.is_day);
      const big = h >= 2 || w >= 2;
      let days = '';
      if (h >= 2 || w >= 3) {
        const names = r.daily.time.map(t => new Date(t + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short' }));
        days = '<div class="wx-days">' + [1, 2, 3].map(i => `<div class="wx-day"><span>${names[i]}</span><span class="e">${WMO(r.daily.weather_code[i])[0]}</span><b>${Math.round(r.daily.temperature_2m_max[i])}°</b><small>${Math.round(r.daily.temperature_2m_min[i])}°</small></div>`).join('') + '</div>';
      }
      body.innerHTML = `<div class="wx-main"><span class="wx-ico">${ico}</span><div><div class="wx-temp">${Math.round(c.temperature_2m)}°</div><div class="wx-desc">${desc}</div></div></div>
        <div class="wx-city">📍 ${esc(r.city)}</div>
        ${big ? `<div class="wx-meta">Ressenti ${Math.round(c.apparent_temperature)}° · 💨 ${Math.round(c.wind_speed_10m)} km/h · 💧 ${Math.round(c.relative_humidity_2m)} %${r.daily.precipitation_probability_max ? ' · ☔ ' + r.daily.precipitation_probability_max[0] + ' %' : ''}</div>` : ''}${days}`;
    };
    tile._refresh();
  } else if (item.widget === 'spotify') {
    initSpotify(tile, body, w, h);
  } else if (item.widget === 'media') {
    body.innerHTML = `<img class="md-art" alt="" hidden><div class="md-art ph">🎵</div>
      <div class="md-right"><div class="md-info"><div class="md-title">Aucune lecture</div><div class="md-artist">Lance Spotify ou une vidéo</div></div>
      <div class="md-ctl"><button type="button" data-c="prev">⏮</button><button type="button" data-c="playpause" class="pp">▶</button><button type="button" data-c="next">⏭</button></div></div>`;
    $$('.md-ctl button', body).forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (editing) return;
      window.deck.mediaCmd(btn.dataset.c);
      setTimeout(() => tile._refresh && tile._refresh(), 700);
    }));
    tile._refresh = async () => {
      let r; try { r = await window.deck.mediaState(); } catch { r = { ok: false }; }
      if (!tile.isConnected) return;
      const img = $('img.md-art', body), ph = $('div.md-art', body), pp = $('.pp', body);
      if (!r || !r.ok || !r.title) {
        $('.md-title', body).textContent = 'Aucune lecture';
        $('.md-artist', body).textContent = 'Lance Spotify ou une vidéo';
        img.hidden = true; ph.hidden = false; pp.textContent = '▶'; return;
      }
      $('.md-title', body).textContent = r.title;
      $('.md-artist', body).textContent = [r.artist, r.album].filter(Boolean).join(' · ');
      if (r.thumb) { if (img.src !== r.thumb) img.src = r.thumb; img.hidden = false; ph.hidden = true; } else { img.hidden = true; ph.hidden = false; }
      pp.textContent = r.status === 'Playing' ? '⏸' : '▶';
    };
    tile._refresh();
  } else if (item.widget === 'monitor') {
    const rows = [['cpu', 'CPU'], ['gpu', 'GPU'], ['ram', 'RAM']];
    body.innerHTML = '<div class="wmon">' + rows.map(([k, l]) => `<div class="mrow" data-k="${k}"><span>${l}</span><div class="mbar"><i></i></div><b>…</b></div>`).join('') + '</div>';
    const paint = (k, pct, txt) => {
      const row = $(`[data-k=${k}]`, body); if (!row) return;
      const i = $('i', row); i.style.width = (pct || 0) + '%'; i.className = pct >= 90 ? 'hot' : pct >= 70 ? 'warn' : '';
      $('b', row).textContent = txt;
    };
    tile._refresh = async () => {
      const s = await sharedStats(); if (!tile.isConnected || !s) return;
      const c = s.cpu || {}, g = s.gpu || {}, r = s.ram || {};
      const wide = w >= 2;
      paint('cpu', c.load, c.load != null ? c.load + ' %' + (wide && c.temp != null ? ' · ' + c.temp + '°' : !wide && c.temp != null ? ' ' + c.temp + '°' : '') : 'n/d');
      paint('gpu', g.load, g.load != null ? g.load + ' %' + (g.temp != null ? (wide ? ' · ' : ' ') + g.temp + '°' : '') : 'n/d');
      const rp = r.total ? Math.round(r.used / r.total * 100) : null;
      paint('ram', rp, rp != null ? rp + ' %' + (wide ? ' · ' + fmtB(r.used) : '') : 'n/d');
    };
    tile._refresh();
  } else if (item.widget === 'clock') {
    body.innerHTML = '<div class="wclk' + (w >= 2 && h >= 2 || w >= 3 ? ' big' : '') + '"><div class="t"></div><div class="d"></div></div>';
    tile._refresh = () => {
      const n = new Date(), big = $('.wclk', body).classList.contains('big');
      $('.t', body).textContent = n.toLocaleTimeString('fr-FR', big ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
      $('.d', body).textContent = n.toLocaleDateString('fr-FR', w >= 2 ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
    };
    tile._refresh();
  } else if (item.widget === 'calendar') {
    tile._refresh = () => {
      const n = new Date(), y = n.getFullYear(), m = n.getMonth();
      const first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, dim = new Date(y, m + 1, 0).getDate(), prev = new Date(y, m, 0).getDate();
      const key = y + '-' + m + '-' + n.getDate();
      if (tile._ck === key) return; tile._ck = key;
      let cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<span class="h">${d}</span>`).join('');
      const total = Math.ceil((lead + dim) / 7) * 7;
      for (let i = 0; i < total; i++) {
        const d = i - lead + 1;
        if (d < 1) cells += `<span class="o">${prev + d}</span>`;
        else if (d > dim) cells += `<span class="o">${d - dim}</span>`;
        else cells += `<span class="${d === n.getDate() ? 'today' : ''}">${d}</span>`;
      }
      body.innerHTML = `<div class="wcal"><div class="ch">${n.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</div><div class="cg">${cells}</div></div>`;
    };
    tile._refresh();
  } else if (item.widget === 'volume') {
    body.innerHTML = `<div class="wvol">
      <div class="vr"><button type="button" data-m="out">🔊</button><input type="range" min="0" max="100" data-k="out"><span class="n">–</span></div>
      ${h >= 2 ? '<div class="vr"><button type="button" data-m="mic">🎙️</button><input type="range" min="0" max="100" data-k="mic"><span class="n">–</span></div>' : ''}</div>`;
    const hold = {};
    $$('input[type=range]', body).forEach(sl => {
      const k = sl.dataset.k; let t;
      sl.addEventListener('pointerdown', () => { hold[k] = true; });
      const rel = () => setTimeout(() => { hold[k] = false; }, 800);
      sl.addEventListener('pointerup', rel); sl.addEventListener('pointercancel', rel);
      sl.addEventListener('input', () => { $('.n', sl.parentNode).textContent = sl.value; clearTimeout(t); t = setTimeout(() => window.deck.audioVolume(k, sl.value), 150); });
    });
    $$('button[data-m]', body).forEach(b => b.addEventListener('click', async (e) => { e.stopPropagation(); if (editing) return; await window.deck.audioMute(b.dataset.m); setTimeout(() => tile._refresh(), 300); }));
    tile._refresh = async () => {
      let r; try { r = await window.deck.audioState(); } catch { r = null; }
      if (!tile.isConnected) return;
      const sl = $('input[data-k=out]', body), n = $('.n', sl.parentNode), mb = $('button[data-m=out]', body);
      if (!r || !r.ok) { n.textContent = '?'; return; }
      if (!hold.out) { sl.value = r.vol; n.textContent = r.vol; }
      mb.textContent = r.muted ? '🔇' : '🔊'; mb.classList.toggle('off', !!r.muted);
    };
    tile._refresh();
  } else if (item.widget === 'wavelink') {
    body.innerHTML = '<div class="wwl"><div class="wx-load">Wave Link…</div></div>';
    const holdW = new Set(); let sig = '', last = null;
    const build = (st) => {
      const box = $('.wwl', body); box.innerHTML = '';
      st.inputs.filter(i => i.available !== false).forEach(inp => {
        const col = document.createElement('div'); col.className = 'wc';
        const nm = document.createElement('div'); nm.className = 'nm2'; nm.textContent = inp.name; nm.style.color = inp.color || '';
        const sl = document.createElement('input'); sl.type = 'range'; sl.min = 0; sl.max = 100; sl.dataset.id = inp.id;
        let t;
        sl.addEventListener('pointerdown', () => holdW.add(inp.id));
        const rel = () => setTimeout(() => holdW.delete(inp.id), 800);
        sl.addEventListener('pointerup', rel); sl.addEventListener('pointercancel', rel);
        sl.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => window.deck.wlSet({ type: 'inputVolume', id: inp.id, mix: 'local', value: +sl.value }), 60); });
        const mb = document.createElement('button'); mb.type = 'button'; mb.dataset.id = inp.id; mb.textContent = '🎧';
        mb.addEventListener('click', (e) => { e.stopPropagation(); if (editing) return; const cur = last.inputs.find(x => x.id === inp.id); window.deck.wlSet({ type: 'inputMute', id: inp.id, mix: 'local', value: !(cur && cur.local.muted) }).then(() => tile._refresh()); });
        col.append(nm, sl, mb); box.appendChild(col);
      });
    };
    tile._refresh = async () => {
      let r; try { r = await window.deck.wlState(); } catch { r = { ok: false }; }
      if (!tile.isConnected) return;
      if (!r || !r.ok) { $('.wwl', body).innerHTML = `<div class="wx-load">🎚️ Wave Link indisponible<small>${esc(r && r.error || '')}</small></div>`; sig = ''; return; }
      last = r.state;
      const s2 = r.state.inputs.map(i => i.id).join('|');
      if (s2 !== sig || !$('.wc', body)) { sig = s2; build(r.state); }
      r.state.inputs.forEach(inp => {
        const sl = $(`input[data-id="${inp.id}"]`, body), mb = $(`button[data-id="${inp.id}"]`, body); if (!sl) return;
        if (!holdW.has(inp.id)) sl.value = inp.local.vol;
        mb.textContent = inp.local.muted ? '🔇' : '🎧'; mb.classList.toggle('off', !!inp.local.muted);
      });
    };
    tile._refresh();
  }
}
// stats partagées (une seule requête pour tous les widgets)
let ssCache = null, ssAt = 0, ssBusy = null;
async function sharedStats() {
  if (ssCache && Date.now() - ssAt < 1500) return ssCache;
  if (ssBusy) return ssBusy;
  ssBusy = (async () => { try { ssCache = await window.deck.stats(); ssAt = Date.now(); } catch {} ssBusy = null; return ssCache; })();
  return ssBusy;
}
const launcherLive = () => !document.hidden && $('#tab-launcher').classList.contains('active');
setInterval(() => { if (launcherLive()) $$('.widget.w-clock').forEach(t => t._refresh && t._refresh()); }, 1000);
setInterval(() => { if (launcherLive()) $$('.widget.w-calendar').forEach(t => t._refresh && t._refresh()); }, 60000);
setInterval(() => { if (launcherLive()) $$('.widget.w-monitor').forEach(t => t._refresh && t._refresh()); }, 2000);
setInterval(() => { if (launcherLive()) $$('.widget.w-wavelink').forEach(t => t._refresh && t._refresh()); }, 1500);
setInterval(() => { if (launcherLive()) $$('.widget.w-volume').forEach(t => t._refresh && t._refresh()); }, 4000);
// rafraîchissements : musique toutes les 2 s (onglet Lanceur visible), météo toutes les 10 min
setInterval(() => {
  if (document.hidden || !$('#tab-launcher').classList.contains('active')) return;
  $$('.widget.w-media').forEach(t => t._refresh && t._refresh());
}, 2000);
setInterval(() => { $$('.widget.w-weather').forEach(t => t._refresh && t._refresh()); }, 600000);


/* ---------- Widget Spotify (API officielle) ---------- */
const fmtT = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
let spBusyUntil = 0;

// pochette + couleur dominante (mises en cache)
const artCache = new Map();
function dominantColor(dataUrl) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 24;
        const x = c.getContext('2d'); x.drawImage(im, 0, 0, 24, 24);
        const d = x.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i], G = d[i + 1], B = d[i + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B);
          const sat = (mx - mn) / (mx || 1), lum = (R + G + B) / 3;
          const wt = 0.1 + sat * sat * 3 + (lum > 40 && lum < 210 ? 0.5 : 0);
          r += R * wt; g += G * wt; b += B * wt; w += wt;
        }
        r /= w; g /= w; b /= w;
        const mx = Math.max(r, g, b) || 1, k = mx < 110 ? 110 / mx : mx > 210 ? 210 / mx : 1;
        res([Math.round(r * k), Math.round(g * k), Math.round(b * k)]);
      } catch { res(null); }
    };
    im.onerror = () => res(null); im.src = dataUrl;
  });
}
function getArt(url) {
  if (!url) return Promise.resolve(null);
  if (!artCache.has(url)) {
    if (artCache.size > 24) artCache.delete(artCache.keys().next().value);
    artCache.set(url, window.deck.sp.art(url).then(async (d) => d ? { data: d, rgb: await dominantColor(d) } : null).catch(() => null));
  }
  return artCache.get(url);
}
const lyCache = new Map();
function getLyrics(st) {
  const key = [st.artist, st.title, st.duration].join('|');
  if (!lyCache.has(key)) {
    if (lyCache.size > 30) lyCache.delete(lyCache.keys().next().value);
    lyCache.set(key, window.deck.sp.lyrics({ title: st.title, artist: st.artist, album: st.album, duration: st.duration }).catch(() => ({ ok: false })));
  }
  return lyCache.get(key);
}
const lyIndex = (lines, ms) => { let k = -1; for (let i = 0; i < lines.length; i++) { if (lines[i].ms <= ms + 150) k = i; else break; } return k; };

function initSpotify(tile, body, w, h) {
  const hero = w >= 3 && h >= 2, big = h >= 2;
  tile.classList.add(hero ? 'sp-hero' : big ? 'sp-big' : 'sp-compact');
  let st = null, lyr = null, lastTrack = '', lastArt = '', likedState = null;
  const render = (html) => { body.innerHTML = html; };
  const pos = () => st ? Math.min(st.duration || 0, st.progress + (st.playing ? Date.now() - st.ts : 0)) : 0;
  tile._pos = pos; tile._st = () => st; tile._lyr = () => lyr;

  const showSetup = (msg) => {
    tile.classList.remove('has-art'); tile.style.removeProperty('--spc'); tile.style.removeProperty('--art');
    render(`<div class="sp-setup"><div class="sp-logo">🟢</div><div><b>Spotify</b><div class="md-artist">${esc(msg || 'Non connecté')}</div></div>
      <button type="button" class="sp-btn" data-a="setup">Configurer</button></div>`);
    $('[data-a=setup]', body).addEventListener('click', (e) => { e.stopPropagation(); if (!editing) openSpotifySetup(() => tile._refresh()); });
  };

  const build = () => {
    render(`<div class="sp-main">
      <div class="sp-artbox"><img class="md-art sp-art" alt="" hidden><div class="md-art ph sp-art">🎵</div></div>
      <div class="sp-right">
        <div class="md-info"><div class="md-title">—</div><div class="md-artist"></div></div>
        ${hero ? '<div class="sp-lyric" data-a="lyrics"></div>' : ''}
        <div class="sp-ctl">
          <button type="button" data-a="shuffle" title="Aléatoire">🔀</button>
          <button type="button" data-a="prev">⏮</button>
          <button type="button" data-a="pp" class="pp">▶</button>
          <button type="button" data-a="next">⏭</button>
          <button type="button" data-a="repeat" title="Répéter">🔁</button>
        </div>
      </div></div>
      <div class="sp-bar"><span class="t0">0:00</span><div class="sp-track"><div class="sp-fill"></div></div><span class="t1">0:00</span></div>
      ${big ? (() => {
        const like = '<button type="button" data-a="like" class="sp-ico" title="J\'aime">🤍</button>';
        const vol = '<span class="vi">🔈</span><input type="range" min="0" max="100" value="50" class="sp-v"><span class="vv">50</span>';
        const btns = '<button type="button" data-a="devices" class="sp-btn dev" title="Appareil">📻<span class="lbl dn">Appareil</span></button><button type="button" data-a="lists" class="sp-btn" title="Playlists">📚</button><button type="button" data-a="lyrics" class="sp-btn" title="Paroles">🎤</button><button type="button" data-a="queue" class="sp-btn" title="File d\'attente">☰</button>';
        return hero ? `<div class="sp-vol">${like}${vol}${btns}</div>` : `<div class="sp-vol">${like}${vol}</div><div class="sp-foot">${btns}</div>`;
      })() : ''}`);
    wire();
  };

  const flash = (m) => { const el = $('.md-artist', body); if (el && m) { el.textContent = m; el.classList.add('warn'); setTimeout(() => el && el.classList.remove('warn'), 4000); } };
  const send = async (c) => {
    spBusyUntil = Date.now() + 900;
    const r = await window.deck.sp.cmd(c);
    if (r && !r.ok) { flash(r.error || 'Erreur'); if (r.noDevice) pickSpDevice(tile); }
    setTimeout(() => tile._refresh(), 350);
    return r;
  };

  function wire() {
    const on = (a, fn) => $$(`[data-a=${a}]`, body).forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); if (editing) return; fn(e); }));
    on('pp', () => { const play = !(st && st.active && st.playing); if (st && st.active) { st.progress = pos(); st.playing = play; st.ts = Date.now(); paint(); } send({ type: play ? 'play' : 'pause' }); });
    on('next', () => send({ type: 'next' }));
    on('prev', () => send({ type: 'prev' }));
    on('shuffle', () => send({ type: 'shuffle', value: !(st && st.shuffle) }));
    on('repeat', () => send({ type: 'repeat', value: !st || st.repeat === 'off' ? 'context' : st.repeat === 'context' ? 'track' : 'off' }));
    on('devices', () => pickSpDevice(tile));
    on('lists', () => pickSpPlaylist(tile));
    on('queue', () => pickSpQueue());
    on('lyrics', () => openLyrics(tile));
    on('like', async () => {
      if (!st || !st.uri) return;
      const want = !likedState; likedState = want; paintLike();
      const r = await window.deck.sp.like(st.uri, want);
      if (!r.ok) { likedState = !want; paintLike(); flash(r.error); }
    });
    // barre de progression : toucher ou glisser pour se déplacer dans le morceau
    const track = $('.sp-track', body); let scrub = false;
    const frac = (e) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    track.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (editing || !st || !st.duration) return; scrub = true; track.setPointerCapture(e.pointerId); $('.sp-fill', body).style.width = frac(e) * 100 + '%'; });
    track.addEventListener('pointermove', (e) => { if (scrub) { $('.sp-fill', body).style.width = frac(e) * 100 + '%'; $('.t0', body).textContent = fmtT(frac(e) * st.duration); } });
    track.addEventListener('pointerup', (e) => { if (!scrub) return; scrub = false; const ms = frac(e) * st.duration; st.progress = ms; st.ts = Date.now(); paint(); send({ type: 'seek', ms }); });
    track.addEventListener('pointercancel', () => { scrub = false; });
    track._scrub = () => scrub;
    const v = $('input.sp-v', body);
    if (v) {
      let t; v.addEventListener('pointerdown', (e) => e.stopPropagation());
      v.addEventListener('input', () => { $('.vv', body).textContent = v.value; spBusyUntil = Date.now() + 1500; clearTimeout(t); t = setTimeout(() => send({ type: 'volume', value: +v.value }), 120); });
    }
  }

  function paintLike() { const b = $('[data-a=like]', body); if (b) { b.textContent = likedState ? '💚' : '🤍'; b.classList.toggle('on', !!likedState); } }

  async function onTrackChange() {
    const key = st.uri + '|' + st.title;
    if (key === lastTrack) return; lastTrack = key; lyr = null; likedState = null; paintLike();
    const myKey = key;
    window.deck.sp.liked(st.uri).then(r => { if (lastTrack === myKey && r && r.ok) { likedState = r.liked; paintLike(); } }).catch(() => {});
    if (hero) { const l = $('.sp-lyric', body); if (l) l.textContent = ''; }
    if (st.type === 'track' && st.title) getLyrics(st).then(r => { if (lastTrack === myKey) lyr = r && r.ok ? r : { ok: false }; });
  }

  async function applyArt() {
    const url = st && st.artUrl; if (url === lastArt) return; lastArt = url;
    const a = await getArt(url); if (url !== lastArt || !tile.isConnected) return;
    const img = $('img.sp-art', body), ph = $('div.sp-art', body); if (!img) return;
    if (a) {
      img.src = a.data; img.hidden = false; ph.hidden = true;
      tile.style.setProperty('--art', `url("${a.data}")`);
      if (a.rgb) tile.style.setProperty('--spc', a.rgb.join(','));
      tile.classList.add('has-art');
    } else { img.hidden = true; ph.hidden = false; tile.classList.remove('has-art'); }
  }

  function paint() {
    if (!st || !tile.isConnected || !$('.sp-main', body)) return;
    if (!st.active) {
      $('.md-title', body).textContent = 'Spotify';
      $('.md-artist', body).textContent = 'Aucune lecture active — choisis un appareil (📻) ou une playlist';
      $('img.sp-art', body).hidden = true; $('div.sp-art', body).hidden = false; $('.pp', body).textContent = '▶';
      $('.sp-fill', body).style.width = '0%'; tile.classList.remove('has-art'); lastArt = ''; lastTrack = ''; return;
    }
    $('.md-title', body).textContent = st.title || '—';
    if (!$('.md-artist.warn', body)) $('.md-artist', body).textContent = [st.artist, st.album].filter(Boolean).join(' · ');
    applyArt(); onTrackChange();
    $('.pp', body).textContent = st.playing ? '⏸' : '▶';
    $('[data-a=shuffle]', body).classList.toggle('on', st.shuffle);
    const rp = $('[data-a=repeat]', body); rp.classList.toggle('on', st.repeat !== 'off'); rp.textContent = st.repeat === 'track' ? '🔂' : '🔁';
    const track = $('.sp-track', body);
    if (!(track._scrub && track._scrub())) {
      const p = pos();
      $('.t0', body).textContent = fmtT(p); $('.sp-fill', body).style.width = (st.duration ? p / st.duration * 100 : 0) + '%';
    }
    $('.t1', body).textContent = fmtT(st.duration);
    const v = $('input.sp-v', body);
    if (v && st.volume != null && Date.now() > spBusyUntil) { v.value = st.volume; $('.vv', body).textContent = st.volume; v.disabled = !st.volumeOk; }
    const dn = $('.dn', body); if (dn) dn.textContent = st.device ? st.device.name : 'Appareil';
    if (hero) {
      const l = $('.sp-lyric', body);
      if (l) {
        if (lyr && lyr.ok && lyr.synced && lyr.synced.length) { const k = lyIndex(lyr.synced, pos()); l.textContent = k >= 0 ? (lyr.synced[k].text || '♪') : ''; }
        else l.textContent = lyr && lyr.ok ? 'Touche pour lire les paroles' : '';
      }
    }
  }
  tile._paint = paint;

  tile._refresh = async () => {
    if (Date.now() < spBusyUntil && st) return;
    let status; try { status = await window.deck.sp.status(); } catch { status = null; }
    if (!tile.isConnected) return;
    if (!status || !status.configured) { st = null; showSetup('Configuration requise'); return; }
    if (!status.connected) { st = null; showSetup('Clique pour te connecter'); return; }
    const r = await window.deck.sp.state();
    if (!tile.isConnected) return;
    if (!r.ok) {
      if (r.auth) { st = null; showSetup(r.error); return; }
      if (!$('.sp-main', body)) build();
      flash(r.error); return;
    }
    if (!$('.sp-main', body)) build();
    st = r; paint();
  };
  tile._tick = paint;
  showSetup('Chargement…');
  tile._refresh();
}

// fenêtre des paroles (synchronisées si disponibles)
let lyTile = null, lyTimer = null, lyLastIdx = -2, lyKey = '';
async function openLyrics(tile) {
  const st = tile._st && tile._st();
  if (!st || !st.active) return;
  lyTile = tile; lyLastIdx = -2; lyKey = '';
  $('#lyTitle').textContent = st.title; $('#lyArtist').textContent = st.artist;
  $('#lyBody').innerHTML = '<div class="ly-msg">Recherche des paroles…</div>';
  $('#lyModal').classList.remove('hidden');
  const r = await getLyrics(st);
  if (!lyTile) return;
  const body = $('#lyBody');
  if (!r || !r.ok) { body.innerHTML = `<div class="ly-msg">${esc((r && r.error) || 'Paroles introuvables')}</div>`; return; }
  if (r.synced && r.synced.length) {
    body.innerHTML = r.synced.map((l, i) => `<div class="ly-l" data-i="${i}">${esc(l.text || '♪')}</div>`).join('');
  } else {
    body.innerHTML = r.plain.split(/\r?\n/).map(l => `<div class="ly-p">${esc(l) || '&nbsp;'}</div>`).join('');
  }
  clearInterval(lyTimer);
  lyTimer = setInterval(() => {
    const cur = lyTile && lyTile._st && lyTile._st(); if (!cur) return;
    if (cur.title !== st.title) { $('#lyTitle').textContent = cur.title; $('#lyArtist').textContent = cur.artist; return closeLyrics(); }
    if (!(r.synced && r.synced.length)) return;
    const k = lyIndex(r.synced, lyTile._pos());
    if (k === lyLastIdx) return; lyLastIdx = k;
    $$('.ly-l', body).forEach((el, i) => { el.classList.toggle('on', i === k); el.classList.toggle('past', i < k); });
    const el = $(`.ly-l[data-i="${k}"]`, body); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 250);
}
function closeLyrics() { clearInterval(lyTimer); lyTile = null; $('#lyModal').classList.add('hidden'); }
$('#lyClose').addEventListener('click', closeLyrics);

async function pickSpQueue() {
  const r = await window.deck.sp.queue();
  if (!r.ok) { openPicker('File d\'attente', [], () => {}); $('#pickList').innerHTML = `<div class="hint">${esc(r.error)}</div>`; return; }
  const rows = [];
  if (r.now) rows.push({ label: '▶ ' + r.now.title + ' — ' + r.now.artist, active: true });
  r.queue.forEach((q, i) => rows.push({ label: (i + 1) + '. ' + q.title + ' — ' + q.artist }));
  openPicker('File d\'attente', rows, () => {});
  if (!r.queue.length) $('#pickList').insertAdjacentHTML('beforeend', '<div class="hint">La file d\'attente est vide.</div>');
}

// sélection d'un appareil / d'une playlist (réutilise la fenêtre de choix)
function openPicker(title, rows, onPick) {
  $('#pickTitle').textContent = title;
  const list = $('#pickList'); list.innerHTML = '';
  if (!rows.length) list.innerHTML = '<div class="hint">Rien à afficher.</div>';
  rows.forEach(r => {
    const b = document.createElement('button');
    b.className = 'big' + (r.active ? ' primary' : ''); b.textContent = (r.active ? '✔ ' : '') + r.label;
    b.addEventListener('click', () => { $('#pick').classList.add('hidden'); onPick(r); });
    list.appendChild(b);
  });
  $('#pick').classList.remove('hidden');
}
async function pickSpDevice(tile) {
  const r = await window.deck.sp.devices();
  if (!r.ok) { openPicker('Appareils Spotify', [], () => {}); $('#pickList').innerHTML = `<div class="hint">${esc(r.error)}</div>`; return; }
  const ico = { Computer: '💻', Smartphone: '📱', Speaker: '🔊', TV: '📺' };
  openPicker('Lire sur… (⭐ = appareil par défaut)', r.devices.map(d => ({ id: d.id, name: d.name, label: (ico[d.type] || '🎧') + ' ' + d.name + (d.pref ? '  ⭐' : ''), active: d.active })), async (d) => {
    await window.deck.sp.cmd({ type: 'transfer', id: d.id, name: d.name, play: true });
    setTimeout(() => tile._refresh && tile._refresh(), 600);
  });
  if (!r.devices.length) $('#pickList').innerHTML = '<div class="hint">Aucun appareil détecté. Ouvre l\'app Spotify sur ce PC, puis réessaie.</div>';
}
async function pickSpPlaylist(tile) {
  const r = await window.deck.sp.playlists();
  if (!r.ok) { openPicker('Playlists', [], () => {}); $('#pickList').innerHTML = `<div class="hint">${esc(r.error)}</div>`; return; }
  openPicker('Lancer une playlist', r.playlists.map(p => ({ uri: p.uri, label: p.name + (p.owner ? '  ·  ' + p.owner : '') })), async (p) => {
    const res = await window.deck.sp.cmd({ type: 'play', context: p.uri });
    if (res && res.noDevice) pickSpDevice(tile);
    setTimeout(() => tile._refresh && tile._refresh(), 700);
  });
}

// fenêtre de connexion
let spAfter = null;
async function openSpotifySetup(after) {
  spAfter = after;
  const st = await window.deck.sp.status();
  $('#spClientId').value = st.clientId || '';
  $('#spRedirect').textContent = st.redirect;
  $('#spMsg').textContent = st.connected ? '✅ Connecté à Spotify.' : '';
  $('#spLogout').style.display = st.connected ? '' : 'none';
  $('#spLogin').textContent = st.connected ? 'Se reconnecter' : 'Se connecter';
  $('#spModal').classList.remove('hidden');
}
$('#spClose').addEventListener('click', () => { $('#spModal').classList.add('hidden'); if (spAfter) spAfter(); });
$('#spLogout').addEventListener('click', async () => { await window.deck.sp.logout(); $('#spModal').classList.add('hidden'); if (spAfter) spAfter(); });
$('#spLogin').addEventListener('click', async () => {
  const msg = $('#spMsg');
  const a = await window.deck.sp.setup($('#spClientId').value);
  if (!a.ok) { msg.textContent = '⚠️ ' + a.error; return; }
  msg.textContent = 'Le navigateur s\'ouvre : accepte l\'accès à Spotify…';
  const r = await window.deck.sp.login();
  if (r.ok) { msg.textContent = '✅ Connecté !'; setTimeout(() => { $('#spModal').classList.add('hidden'); if (spAfter) spAfter(); }, 700); }
  else msg.textContent = '⚠️ ' + (r.error || 'Échec de la connexion');
});
// rafraîchissement : état toutes les 2,5 s, barre de progression chaque seconde
setInterval(() => {
  if (document.hidden || !$('#tab-launcher').classList.contains('active')) return;
  $$('.widget.w-spotify').forEach(t => t._refresh && t._refresh());
}, 2500);
setInterval(() => { if (!document.hidden) $$('.widget.w-spotify').forEach(t => t._tick && t._tick()); }, 1000);

/* Glisser-déposer (souris et tactile) : uniquement en mode édition */
function attachDrag(tile, grid, kind) {
  tile.addEventListener('pointerdown', (e) => {
    if (!editing || e.button > 0 || e.target.closest('.del, .edit')) return;
    const sx = e.clientX, sy = e.clientY, pid = e.pointerId;
    let started = false, ghost = null, ox = 0, oy = 0, raf = 0, lastX = sx, lastY = sy;
    const main = $('main');
    let cur = grid, edgeT = 0, edgeDir = 0;
    const pagesBox = $('#pages');

    const begin = () => {
      started = true;
      const r = tile.getBoundingClientRect();
      ox = sx - r.left; oy = sy - r.top;
      ghost = tile.cloneNode(true);
      ghost.classList.add('ghost');
      ghost.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:999;pointer-events:none`;
      document.body.appendChild(ghost);
      tile.classList.add('dragging');
      try { tile.setPointerCapture(pid); } catch (_) {}
      loop();
    };

    const flipMove = (fn) => {
      const tiles = $$('.tile:not(.add):not(.dragging)', cur);
      const before = new Map(tiles.map(t => [t, t.getBoundingClientRect()]));
      fn();
      tiles.forEach(t => {
        const a = before.get(t), n = t.getBoundingClientRect();
        const dx = a.left - n.left, dy = a.top - n.top;
        if (dx || dy) {
          t.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
        }
      });
    };

    const loop = () => {
      if (!started) return;
      ghost.style.left = (lastX - ox) + 'px';
      ghost.style.top = (lastY - oy) + 'px';
      // défilement automatique près des bords (haut/bas de la page)
      const pr = (kind === 'apps' ? cur : main).getBoundingClientRect();
      const sc = kind === 'apps' ? cur : main;
      if (lastY < pr.top + 70) sc.scrollTop -= 14;
      else if (lastY > pr.bottom - 70) sc.scrollTop += 14;
      // bords gauche / droite : changer de page en gardant la tuile
      if (kind === 'apps') {
        const dir = lastX < 60 ? -1 : lastX > window.innerWidth - 60 ? 1 : 0;
        if (dir !== edgeDir) { clearTimeout(edgeT); edgeDir = dir; if (dir) edgeT = setTimeout(() => {
          const i = pageIdx() + dir; if (i < 0 || i >= config.pages.length) return;
          const nid = config.pages[i].id, ng = $(`#pages .grid[data-page="${nid}"]`);
          goPage(nid, true); const add = $('.tile.add', ng); ng.insertBefore(tile, add); cur = ng; edgeDir = 0; edgeT = 0;
        }, 700); }
      }
      // tuile survolée
      const under = document.elementsFromPoint(lastX, lastY).find(el => el.classList && el.classList.contains('tile') && el !== tile && !el.classList.contains('ghost') && el.parentNode === cur);
      if (under) {
        const addBtn = under.classList.contains('add');
        const r = under.getBoundingClientRect();
        const after = !addBtn && (lastX > r.left + r.width / 2) && (lastY > r.top);
        flipMove(() => {
          if (addBtn) cur.insertBefore(tile, $('.tile.add', cur));
          else if (after) cur.insertBefore(tile, under.nextSibling);
          else cur.insertBefore(tile, under);
        });
      }
      raf = requestAnimationFrame(loop);
    };

    const onMove = (ev) => {
      if (ev.pointerId !== pid) return;
      lastX = ev.clientX; lastY = ev.clientY;
      if (!started && Math.hypot(lastX - sx, lastY - sy) > 10) begin();
      if (started) ev.preventDefault();
    };
    const finish = (ev) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      cancelAnimationFrame(raf);
      if (!started) return;
      started = false;
      ghost.remove();
      tile.classList.remove('dragging');
      tile._justDragged = true; setTimeout(() => { tile._justDragged = false; }, 50);
      clearTimeout(edgeT);
      const old = config[kind];
      if (kind === 'apps') {
        const out = [];
        $$('#pages .grid').forEach(g => $$('.tile:not(.add)', g).forEach(t => { const it = old[+t.dataset.idx]; it.page = g.dataset.page; out.push(it); }));
        config.apps = out;
      } else {
        config[kind] = $$('.tile:not(.add)', grid).map(t => old[+t.dataset.idx]);
      }
      save(); renderGrid(kind);
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  });
}

$('#btnEdit').addEventListener('click', () => {
  editing = !editing;
  document.body.classList.toggle('editing', editing);
  $('#btnEdit').classList.toggle('on', editing);
  $('#btnEdit').textContent = editing ? '✔ Terminé' : '✏️ Éditer';
  $$('.pages').forEach(p => { p.style.overflowX = editing ? 'hidden' : ''; });
});

/* ---------- Formulaire d'ajout / modification ---------- */
let formKind = 'apps', formIndex = -1, formColor = '', formSize = '1x1', formType = 'app';
/* Étapes d'une macro */
let formSteps = [];
const STEP_INFO = { cmd: ['⌨️', 'Commande (ex : start ms-settings:)'], keys: ['🎹', 'Raccourci (ex : ctrl+shift+esc, win+d, alt+f4)'], app: ['🎮', 'App, chemin ou lien'], wait: ['⏱️', 'Secondes (ex : 1.5)'] };
function paintSteps() {
  const box = $('#fSteps'); box.innerHTML = '';
  if (!formSteps.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'Aucune étape : ajoute-en une ci-dessous.'; box.appendChild(p); }
  formSteps.forEach((s, i) => {
    const row = document.createElement('div'); row.className = 'step';
    const k = document.createElement('span'); k.className = 'sk'; k.textContent = STEP_INFO[s.t][0];
    const inp = document.createElement('input'); inp.value = s.v || ''; inp.placeholder = STEP_INFO[s.t][1];
    inp.addEventListener('input', () => { s.v = inp.value; });
    const mk = (txt, fn, cls) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; if (cls) b.className = cls; b.addEventListener('click', fn); return b; };
    row.append(k, inp,
      mk('↑', () => { if (i > 0) { [formSteps[i - 1], formSteps[i]] = [formSteps[i], formSteps[i - 1]]; paintSteps(); } }),
      mk('↓', () => { if (i < formSteps.length - 1) { [formSteps[i + 1], formSteps[i]] = [formSteps[i], formSteps[i + 1]]; paintSteps(); } }),
      mk('✕', () => { formSteps.splice(i, 1); paintSteps(); }, 'x'));
    box.appendChild(row);
  });
}
$$('#fStepAdd button').forEach(b => b.addEventListener('click', () => { formSteps.push({ t: b.dataset.add, v: b.dataset.add === 'wait' ? '1' : '' }); paintSteps(); const l = $$('#fSteps input'); if (l.length) l[l.length - 1].focus(); }));
const runMacro = (item) => {
  const steps = Array.isArray(item.steps) && item.steps.length ? item.steps : (item.command ? [{ t: 'cmd', v: item.command }] : []);
  if (steps.length) window.deck.runMacro(steps);
};

function paintType() {
  const w = formType !== 'app';
  const isMacro = formKind === 'macros';
  $('#fStepsRow').style.display = isMacro ? '' : 'none';
  $$('#fType button').forEach(b => b.classList.toggle('on', b.dataset.type === formType));
  const nameRow = $('#fName').closest('label'), iconRow = $('#fIcon').closest('label'), tgtRow = $('#fTarget').closest('label');
  nameRow.style.display = w ? 'none' : ''; iconRow.style.display = w ? 'none' : '';
  $('#fName').required = !w;
  $('#fOfficialRow').style.display = (!w && formKind === 'apps') ? '' : 'none';
  const noTarget = ['media', 'spotify', 'monitor', 'clock', 'calendar', 'volume', 'wavelink'].includes(formType);
  tgtRow.style.display = (noTarget || isMacro) ? 'none' : '';
  $('#fHint').style.display = (noTarget || isMacro) ? 'none' : '';
  $('#fTarget').required = formType === 'app' && !isMacro;
  if (formType === 'weather') {
    $('#fTargetLabel').textContent = 'Ville (vide = automatique)';
    $('#fHint').textContent = 'Ex : Lille  ·  Laisse vide pour utiliser ta position approximative.';
  } else if (formType === 'app') {
    $('#fTargetLabel').textContent = formKind === 'apps' ? 'Chemin ou lien' : 'Commande';
    $('#fHint').textContent = formKind === 'apps'
      ? 'Ex : C:\\Games\\jeu.exe  ·  steam://rungameid/1245620  ·  https://youtube.com'
      : 'Ex : start ms-settings:  ·  powershell -c "..."  ·  mon-script.bat';
  }
}
$$('#fType button').forEach(b => b.addEventListener('click', () => {
  formType = b.dataset.type;
  if (formType !== 'app' && formSize === '1x1') formSize = { spotify: '2x2', monitor: '1x1', clock: '2x1', calendar: '2x2', volume: '2x1', wavelink: '3x2' }[formType] || '2x1';
  if (formType === 'app' && formSize === '2x1' && formIndex < 0) formSize = '1x1';
  paintType(); paintForm();
}));

function paintForm() {
  $('#fColors').innerHTML = '';
  COLORS.forEach(c => {
    const sw = document.createElement('button');
    sw.type = 'button'; sw.className = 'sw' + (c === formColor ? ' on' : '');
    sw.style.background = c || 'var(--tile-hi)';
    if (!c) sw.textContent = '∅';
    sw.addEventListener('click', () => { formColor = c; paintForm(); });
    $('#fColors').appendChild(sw);
  });
  $$('#fSizes button').forEach(b => b.classList.toggle('on', b.dataset.size === formSize));
}
$$('#fSizes button').forEach(b => b.addEventListener('click', () => { formSize = b.dataset.size; paintForm(); }));

function openForm(kind, index = -1) {
  formKind = kind; formIndex = index;
  const isApp = kind === 'apps';
  const it = index >= 0 ? config[kind][index] : null;
  $('#modalTitle').textContent = it ? 'Modifier la tuile' : (isApp ? 'Ajouter une app / un jeu' : 'Ajouter une macro');
  $('#fTargetLabel').textContent = isApp ? 'Chemin ou lien' : 'Commande';
  $('#fHint').textContent = isApp
    ? 'Ex : C:\\Games\\jeu.exe  ·  steam://rungameid/1245620  ·  https://youtube.com'
    : 'Ex : start ms-settings:  ·  powershell -c "..."  ·  mon-script.bat';
  $('#modalForm').reset();
  formType = it && it.widget ? it.widget : 'app';
  $('#fTypeRow').style.display = isApp ? '' : 'none';
  $('#fName').value = it ? it.name : '';
  $('#fIcon').value = it ? (it.icon || '⭐') : (isApp ? '🎮' : '⚡');
  $('#fTarget').value = it ? (it.widget === 'weather' ? (it.city || '') : (isApp ? it.target : it.command) || '') : '';
  $('#fOfficial').checked = it ? it.official !== false : true;
  $('#fOfficialRow').style.display = isApp ? '' : 'none';
  formColor = it ? (it.color || '') : '';
  formSize = it ? (it.size || '1x1') : '1x1';
  formSteps = !isApp ? ((it && Array.isArray(it.steps) && it.steps.length) ? it.steps.map(s => ({ ...s })) : (it && it.command ? [{ t: 'cmd', v: it.command }] : [])) : [];
  paintType(); paintForm(); paintSteps();
  $('#modal').classList.remove('hidden');
  if (formType === 'app') $('#fName').focus();
}
$('#fCancel').addEventListener('click', () => $('#modal').classList.add('hidden'));
$('#modalForm').addEventListener('submit', (e) => {
  e.preventDefault();
  let item;
  if (formKind === 'apps' && formType !== 'app') {
    item = { widget: formType, name: { weather: 'Météo', spotify: 'Spotify', media: 'Musique', monitor: 'Monitoring', clock: 'Horloge', calendar: 'Calendrier', volume: 'Volume', wavelink: 'Wave Link' }[formType] };
    if (formType === 'weather' && $('#fTarget').value.trim()) item.city = $('#fTarget').value.trim();
  } else {
    item = { name: $('#fName').value.trim(), icon: $('#fIcon').value.trim() || '⭐' };
  }
  if (formColor) item.color = formColor;
  if (formSize !== '1x1') item.size = formSize;
  if (!item.widget) {
    if (formKind === 'apps' && !$('#fOfficial').checked) item.official = false;
    if (formKind === 'apps') item.target = $('#fTarget').value.trim();
    else item.steps = formSteps.filter(s => s.t === 'wait' || String(s.v || '').trim()).map(s => ({ t: s.t, v: String(s.v || '').trim() }));
  }
  item.page = formIndex >= 0 ? (config[formKind][formIndex].page || PGK[formKind].cur) : PGK[formKind].cur;
  if (formIndex >= 0) { const o = config[formKind][formIndex]; if (o.col != null) { item.col = o.col; item.row = o.row; } }
  if (formIndex >= 0) config[formKind][formIndex] = item; else config[formKind].push(item);
  save(); renderGrid(formKind);
  $('#modal').classList.add('hidden');
});


/* ---------- Arrière-plan (couleur ou image) ---------- */
let bgState = { color: '', dim: 35, image: false, url: '', tileColor: '', tileOp: 100, tileBlur: 0 };
function applyBg() {
  const b = document.body;
  const dim = bgState.dim / 100;
  if (bgState.image && bgState.url) {
    b.style.background = `linear-gradient(rgba(0,0,0,${dim}), rgba(0,0,0,${dim})), url("${bgState.url}") center / cover no-repeat fixed`;
    b.classList.add('has-bg');
  } else {
    b.style.background = bgState.color || '';
    b.classList.toggle('has-bg', false);
  }
  $('#bgDimRow').style.display = bgState.image ? '' : 'none';
  $('#bgDim').value = bgState.dim; $('#bgDimVal').textContent = bgState.dim;
  $$('#bgColors .sw').forEach(sw => sw.classList.toggle('on', !bgState.image && (sw.dataset.c || '') === (bgState.color || '')));
  applyTiles();
}
function applyTiles() {
  const root = document.documentElement.style;
  const op = Math.max(0, Math.min(100, bgState.tileOp == null ? 100 : bgState.tileOp)) / 100;
  const blur = Math.max(0, Math.min(30, +bgState.tileBlur || 0));
  const hex = /^#[0-9a-f]{6}$/i.test(bgState.tileColor || '') ? bgState.tileColor : '#1f2633';
  const [r, g, b] = hexToRgb(hex);
  if (op >= 1 && !bgState.tileColor) root.removeProperty('--tile-bg'); else root.setProperty('--tile-bg', `rgba(${r},${g},${b},${op})`);
  root.setProperty('--tk', op); root.setProperty('--tile-blur', blur + 'px');
  $('#tlOp').value = Math.round(op * 100); $('#tlOpVal').textContent = Math.round(op * 100);
  $('#tlBlur').value = blur; $('#tlBlurVal').textContent = blur;
  $$('#tlColors .sw').forEach(sw => sw.classList.toggle('on', (sw.dataset.c || '') === (bgState.tileColor || '')));
}
const BG_COLORS = ['', '#05070b', '#101a33', '#1a1030', '#2a0f1a', '#0f2a22', '#2b2110', '#2f3338',
  'linear-gradient(135deg,#0f2027,#203a43,#2c5364)', 'linear-gradient(135deg,#1f1c2c,#928dab)', 'linear-gradient(135deg,#200122,#6f0000)', 'linear-gradient(135deg,#0f0c29,#302b63,#24243e)'];
const saveBg = (img) => window.deck.bgSet({ color: bgState.color, dim: bgState.dim, image: bgState.image, tileColor: bgState.tileColor, tileOp: bgState.tileOp, tileBlur: bgState.tileBlur }, img);
const saveBgKeep = () => window.deck.bgSet({ color: bgState.color, dim: bgState.dim, image: bgState.image, tileColor: bgState.tileColor, tileOp: bgState.tileOp, tileBlur: bgState.tileBlur }, undefined);
BG_COLORS.forEach(c => {
  const sw = document.createElement('button');
  sw.type = 'button'; sw.className = 'sw'; sw.dataset.c = c;
  sw.style.background = c || '#0e1117';
  if (!c) sw.textContent = '∅';
  sw.addEventListener('click', () => { bgState.color = c; bgState.image = false; applyBg(); saveBg(null); });
  $('#bgColors').appendChild(sw);
});
$('#bgCustom').addEventListener('input', (e) => { bgState.color = e.target.value; bgState.image = false; applyBg(); });
$('#bgCustom').addEventListener('change', () => saveBg(null));
$('#bgPick').addEventListener('click', () => $('#bgFile').click());
$('#bgFile').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => {
    const k = Math.min(1, 2560 / img.width, 1440 / img.height);
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    bgState.url = c.toDataURL('image/jpeg', 0.88); bgState.image = true;
    applyBg(); saveBg(bgState.url);
  };
  img.onerror = () => { URL.revokeObjectURL(url); };
  img.src = url; e.target.value = '';
});
$('#bgNoImg').addEventListener('click', () => { bgState.image = false; bgState.url = ''; applyBg(); saveBg(null); });
let bgDimTimer;
$('#bgDim').addEventListener('input', (e) => { bgState.dim = +e.target.value; applyBg(); clearTimeout(bgDimTimer); bgDimTimer = setTimeout(() => saveBg(), 300); });
$('#bgReset').addEventListener('click', () => { bgState = { color: '', dim: 35, image: false, url: '', tileColor: '', tileOp: 100, tileBlur: 0 }; applyBg(); saveBg(null); });
const TILE_COLORS = ['', '#0b1220', '#000000', '#1d3550', '#2a1740', '#3b1220', '#12301f', '#ffffff'];
TILE_COLORS.forEach(c => {
  const sw = document.createElement('button');
  sw.type = 'button'; sw.className = 'sw'; sw.dataset.c = c;
  sw.style.background = c || '#1f2633'; sw.style.borderColor = c === '#ffffff' ? '#888' : '';
  if (!c) sw.textContent = '∅';
  sw.addEventListener('click', () => { bgState.tileColor = c; applyTiles(); saveBgKeep(); });
  $('#tlColors').appendChild(sw);
});
let tlTimer;
const tlSave = () => { clearTimeout(tlTimer); tlTimer = setTimeout(saveBgKeep, 300); };
$('#tlOp').addEventListener('input', (e) => { bgState.tileOp = +e.target.value; applyTiles(); tlSave(); });
$('#tlBlur').addEventListener('input', (e) => { bgState.tileBlur = +e.target.value; applyTiles(); tlSave(); });
$('#bgClose').addEventListener('click', () => $('#bgModal').classList.add('hidden'));
$('#btnBg').addEventListener('click', () => { $('#bgModal').classList.remove('hidden'); applyBg(); });
window.deck.bgGet().then(r => { if (r) { bgState = Object.assign(bgState, r); } applyBg(); }).catch(() => {});


/* ---------- Détection des apps installées ---------- */
let scanItems = [], scanSel = new Set(), scanTab = 'all', scanTerm = '', scanIO = null;
const scanKey = (it) => it.target;
const scanKindLabel = { steam: 'Jeu Steam', app: 'Application', store: 'Microsoft Store' };
const alreadyAdded = (it) => allApps().some(a => a.target === it.target || (a.name || '').toLowerCase() === it.name.toLowerCase());

function scanVisible() {
  const q = scanTerm.trim().toLowerCase();
  return scanItems.filter(it => (scanTab === 'all' || it.kind === scanTab) && (!q || it.name.toLowerCase().includes(q)));
}
function scanCount() { $('#scanAdd').textContent = 'Ajouter (' + scanSel.size + ')'; $('#scanAdd').disabled = !scanSel.size; }
function scanRender() {
  const list = $('#scanList'); list.innerHTML = '';
  const vis = scanVisible();
  if (!vis.length) { list.innerHTML = '<div class="hint scan-empty">Aucune application à afficher.</div>'; scanCount(); return; }
  if (scanIO) scanIO.disconnect();
  scanIO = new IntersectionObserver((ents) => ents.forEach(en => {
    if (!en.isIntersecting) return; scanIO.unobserve(en.target);
    const it = en.target._it, box = $('.si', en.target);
    window.deck.icon(it.iconFrom || it.target).then(r => {
      if (!r || r.kind === 'cover' && !r.url) return;
      if (r.kind === 'cover') { box.style.background = `center / cover url("${r.url}")`; box.textContent = ''; }
      else { const im = new Image(); im.src = r.url; box.textContent = ''; box.appendChild(im); }
    }).catch(() => {});
  }), { root: list, rootMargin: '200px' });
  vis.forEach(it => {
    const added = alreadyAdded(it);
    const row = document.createElement('div');
    row._it = it;
    row.className = 'scan-row' + (added ? ' added' : '') + (scanSel.has(scanKey(it)) ? ' sel' : '');
    row.innerHTML = `<div class="si">${it.kind === 'steam' ? '🎮' : it.kind === 'store' ? '🛍️' : '💻'}</div>
      <div class="sn"><b></b><small></small></div><div class="sc">${added ? '✔' : ''}</div>`;
    $('b', row).textContent = it.name;
    $('small', row).textContent = added ? 'Déjà sur le deck' : scanKindLabel[it.kind];
    if (!added) row.addEventListener('click', () => {
      const k = scanKey(it);
      if (scanSel.has(k)) scanSel.delete(k); else scanSel.add(k);
      row.classList.toggle('sel', scanSel.has(k)); $('.sc', row).textContent = scanSel.has(k) ? '✔' : ''; scanCount();
    });
    else row.classList.add('sel-off');
    if (!added && scanSel.has(scanKey(it))) $('.sc', row).textContent = '✔';
    list.appendChild(row); scanIO.observe(row);
  });
  scanCount();
}
async function openScan() {
  scanSel = new Set(); scanTab = 'all'; scanTerm = ''; $('#scanQ').value = '';
  $$('#scanTabs .chip').forEach(c => c.classList.toggle('on', c.dataset.t === 'all'));
  $('#scanList').innerHTML = '<div class="hint scan-empty">🔍 Analyse du PC en cours… (quelques secondes)</div>';
  $('#scanModal').classList.remove('hidden'); scanCount();
  let r; try { r = await window.deck.scanApps(); } catch (e) { r = { ok: false, error: String(e) }; }
  if (!r || !r.ok) { $('#scanList').innerHTML = `<div class="hint scan-empty">Échec de l'analyse : ${esc((r && r.error) || 'inconnue')} (voir deckpc.log)</div>`; return; }
  scanItems = r.items; scanRender();
}
$('#scanTabs').addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  scanTab = b.dataset.t; $$('#scanTabs .chip').forEach(c => c.classList.toggle('on', c === b)); scanRender();
});
$('#scanQ').addEventListener('input', (e) => { scanTerm = e.target.value; scanRender(); });
$('#scanAll').addEventListener('click', () => { scanVisible().filter(it => !alreadyAdded(it)).forEach(it => scanSel.add(scanKey(it))); scanRender(); });
$('#scanNone').addEventListener('click', () => { scanSel.clear(); scanRender(); });
$('#scanClose').addEventListener('click', () => { $('#scanModal').classList.add('hidden'); });
$('#scanAdd').addEventListener('click', () => {
  const add = scanItems.filter(it => scanSel.has(scanKey(it)) && !alreadyAdded(it));
  add.forEach(it => {
    const o = { name: it.name, icon: it.kind === 'steam' ? '🎮' : it.kind === 'store' ? '🛍️' : '💻', target: it.target, page: PGK.apps.cur };
    if (it.iconFrom) o.iconFrom = it.iconFrom;
    config.apps.push(o);
  });
  if (add.length) { save(); renderGrid('apps'); }
  $('#scanModal').classList.add('hidden');
});

/* ---------- Actions système ---------- */
function askConfirm(text) {
  return new Promise(res => {
    $('#confirmText').textContent = text;
    $('#confirm').classList.remove('hidden');
    const done = (v) => { $('#confirm').classList.add('hidden'); res(v); };
    $('#confirmYes').onclick = () => done(true);
    $('#confirmNo').onclick = () => done(false);
  });
}
$$('[data-sys]').forEach(b => b.addEventListener('click', async () => {
  if (b.dataset.confirm && !(await askConfirm(b.dataset.confirm))) return;
  window.deck.system(b.dataset.sys);
}));
let brightTimer;
$('#bright').addEventListener('input', (e) => {
  clearTimeout(brightTimer);
  brightTimer = setTimeout(() => window.deck.brightness(e.target.value), 150);
});

/* ---------- Mixeur Wave Link ---------- */
const dragging = new Set();
const sendTimers = {};
const mixRefs = { inputs: {}, outputs: {}, mic: {} };
let mixSig = '';
let mixLast = null;

function sendLater(key, cmd) {
  clearTimeout(sendTimers[key]);
  sendTimers[key] = setTimeout(() => window.deck.wlSet(cmd), 60);
}
function bindDrag(el, key) {
  el.addEventListener('pointerdown', () => dragging.add(key));
  const end = () => setTimeout(() => dragging.delete(key), 600);
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('change', end);
}
function mkSlider(cls, key, min, max, onInput) {
  const el = document.createElement('input');
  el.type = 'range'; el.min = min; el.max = max; el.className = cls || '';
  bindDrag(el, key);
  el.addEventListener('input', () => onInput(Number(el.value)));
  return el;
}
function mkMute(label, onClick) {
  const b = document.createElement('button');
  b.className = 'mbtn'; b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function buildMixer(st) {
  const strips = $('#strips'); strips.innerHTML = '';
  mixRefs.inputs = {};
  st.inputs.filter(i => i.available !== false).forEach(inp => {
    const strip = document.createElement('div'); strip.className = 'strip';
    const head = document.createElement('div'); head.className = 'head'; head.style.background = inp.color; head.textContent = inp.name;
    const faders = document.createElement('div'); faders.className = 'faders';
    const refs = {};
    [['local', '🎧'], ['stream', '📡']].forEach(([mix, ico]) => {
      const col = document.createElement('div'); col.className = 'fcol';
      const num = document.createElement('div'); num.className = 'num';
      const key = inp.id + '|' + mix;
      const sl = mkSlider('v', key, 0, 100, (v) => { num.textContent = v; sendLater(key, { type: 'inputVolume', id: inp.id, mix, value: v }); });
      const mb = mkMute(ico, () => {
        const cur = mixLast.inputs.find(x => x.id === inp.id)[mix].muted;
        window.deck.wlSet({ type: 'inputMute', id: inp.id, mix, value: !cur }).then(refreshMixer);
      });
      col.append(num, sl, mb); faders.appendChild(col);
      refs[mix] = { sl, num, mb, ico };
    });
    strip.append(head, faders); strips.appendChild(strip);
    mixRefs.inputs[inp.id] = refs;
  });

  const ex = $('#mixExtras'); ex.innerHTML = ''; mixRefs.outputs = {}; mixRefs.mic = {};
  // Sorties
  const pOut = document.createElement('div'); pOut.className = 'panel';
  pOut.innerHTML = '<h2>Sorties</h2>';
  [['local', 'Monitoring', '🎧'], ['stream', 'Streaming', '📡']].forEach(([mix, label, ico]) => {
    const row = document.createElement('div'); row.className = 'hrow';
    const lab = document.createElement('label'); lab.textContent = label;
    const num = document.createElement('span'); num.className = 'num';
    const key = 'out|' + mix;
    const sl = mkSlider('', key, 0, 100, (v) => { num.textContent = v; sendLater(key, { type: 'outputVolume', mix, value: v }); });
    const mb = mkMute(ico, () => {
      window.deck.wlSet({ type: 'outputMute', mix, value: !mixLast.outputs[mix].muted }).then(refreshMixer);
    });
    row.append(lab, sl, num, mb); pOut.appendChild(row);
    const drow = document.createElement('div'); drow.className = 'hrow';
    const dl = document.createElement('label'); dl.textContent = 'Appareil';
    const db = document.createElement('button'); db.className = 'devbtn'; db.textContent = '…';
    db.addEventListener('click', () => openDevicePicker(mix, label));
    drow.append(dl, db); pOut.appendChild(drow);
    mixRefs.outputs[mix] = { sl, num, mb, ico, db };
  });
  ex.appendChild(pOut);
  // Micro
  if (st.mic) {
    const pMic = document.createElement('div'); pMic.className = 'panel';
    pMic.innerHTML = '<h2></h2>'; $('h2', pMic).textContent = st.mic.name || 'Micro';
    [['gain', 'Gain', 'micGain'], ['outputVolume', 'Sortie casque', 'micOutput'], ['balance', 'Mix micro / PC', 'micBalance']].forEach(([field, label, type]) => {
      const row = document.createElement('div'); row.className = 'hrow';
      const lab = document.createElement('label'); lab.textContent = label;
      const num = document.createElement('span'); num.className = 'num';
      const key = 'mic|' + field;
      const sl = mkSlider('', key, 0, 100, (v) => { num.textContent = v; sendLater(key, { type, value: v / 100 }); });
      row.append(lab, sl, num); pMic.appendChild(row);
      mixRefs.mic[field] = { sl, num };
    });
    const mm = document.createElement('div'); mm.className = 'hrow';
    const mb = mkMute('🎙️', () => window.deck.wlSet({ type: 'micMute', value: !mixLast.mic.muted }).then(refreshMixer));
    const t = document.createElement('label'); t.textContent = 'Micro';
    mm.append(t, mb); pMic.appendChild(mm);
    mixRefs.mic.mute = mb;
    ex.appendChild(pMic);
  }
  buildFocusList();
}

function setMuteLook(btn, ico, muted) {
  btn.textContent = muted ? '🔇' : ico;
  btn.classList.toggle('off', muted);
}
function applyMixer(st) {
  mixLast = st;
  st.inputs.forEach(inp => {
    const refs = mixRefs.inputs[inp.id]; if (!refs) return;
    ['local', 'stream'].forEach(mix => {
      const r = refs[mix], v = inp[mix];
      if (!dragging.has(inp.id + '|' + mix)) { r.sl.value = v.vol; r.num.textContent = Math.round(v.vol); }
      setMuteLook(r.mb, r.ico, v.muted);
    });
  });
  ['local', 'stream'].forEach(mix => {
    const r = mixRefs.outputs[mix]; if (!r) return;
    if (!dragging.has('out|' + mix)) { r.sl.value = st.outputs[mix].vol; r.num.textContent = Math.round(st.outputs[mix].vol); }
    setMuteLook(r.mb, r.ico, st.outputs[mix].muted);
    const sel = st.selected && st.selected[mix];
    const dv = st.devices && st.devices[mix] && st.devices[mix].find(d => d.id === sel);
    r.db.textContent = '🔈 ' + (dv ? dv.name : 'Aucun appareil');
  });
  if (st.mic) {
    ['gain', 'outputVolume', 'balance'].forEach(f => {
      const r = mixRefs.mic[f]; if (!r || dragging.has('mic|' + f)) return;
      const v = Math.round((st.mic[f] || 0) * 100); r.sl.value = v; r.num.textContent = v;
    });
    if (mixRefs.mic.mute) setMuteLook(mixRefs.mic.mute, '🎙️', st.mic.muted);
  }
}

function openDevicePicker(mix, label) {
  const st = mixLast; if (!st || !st.devices) return;
  $('#pickTitle').textContent = 'Sortie ' + label;
  const list = $('#pickList'); list.innerHTML = '';
  st.devices[mix].forEach(d => {
    const b = document.createElement('button');
    b.className = 'big' + (d.id === st.selected[mix] ? ' primary' : '');
    b.textContent = (d.id === st.selected[mix] ? '✔ ' : '') + d.name;
    b.addEventListener('click', async () => {
      $('#pick').classList.add('hidden');
      if (d.id === st.selected[mix]) return;
      $('#mixMsg').textContent = 'Changement de sortie…';
      const r = await window.deck.wlSet({ type: 'outputDevice', mix, id: d.id });
      $('#mixMsg').textContent = r && r.ok ? '' : ((r && r.error) || 'Échec du changement de sortie') + ' (voir deckpc.log)';
      refreshMixer();
    });
    list.appendChild(b);
  });
  $('#pick').classList.remove('hidden');
}
$('#pickCancel').addEventListener('click', () => $('#pick').classList.add('hidden'));

let mixBusy = false, mixErr = false;
async function refreshMixer() {
  if (mixBusy) return;
  mixBusy = true;
  try {
    const r = await window.deck.wlState();
    const msg = $('#mixMsg');
    if (!r.ok) { msg.textContent = r.error || 'Wave Link indisponible'; mixErr = true; return; }
    if (mixErr) { msg.textContent = ''; mixErr = false; }
    const sig = r.state.inputs.map(i => i.id).join('|') + '|' + (r.state.mic ? 'm' : '');
    if (sig !== mixSig) { mixSig = sig; mixLast = r.state; buildMixer(r.state); }
    applyMixer(r.state);
  } catch (e) { $('#mixMsg').textContent = 'Erreur : ' + (e && e.message ? e.message : e); }
  finally { mixBusy = false; }
}

/* ---------- Choix de l'écran ---------- */
async function loadDisplays() {
  const list = await window.deck.displays();
  const box = $('#displays'); box.innerHTML = '';
  list.forEach(d => {
    const b = document.createElement('button');
    b.className = 'big' + (d.current ? ' primary' : '');
    b.textContent = '🖥️ ' + d.label + (d.touch ? ' · tactile' : '') + (d.primary ? ' · principal' : '');
    b.addEventListener('click', async () => { await window.deck.moveToDisplay(d.id); setTimeout(loadDisplays, 800); });
    box.appendChild(b);
  });
  buildFocusList();
}

$('#btnScreen').addEventListener('click', async () => {
  const list = await window.deck.displays();
  if (list.length < 2) return;
  const i = list.findIndex(d => d.current);
  await window.deck.moveToDisplay(list[(i + 1) % list.length].id);
  setTimeout(loadDisplays, 800);
});

/* ---------- Audio par périphérique ---------- */
async function loadAudio() {
  const box = $('#audioDevices'), msg = $('#audioMsg');
  const r = await window.deck.audioList();
  box.innerHTML = '';
  if (!r.ok) {
    msg.textContent = 'Module manquant : dans PowerShell, lance  Install-Module AudioDeviceCmdlets -Scope CurrentUser  puis clique sur Actualiser.';
    return;
  }
  msg.textContent = '';
  r.devices.forEach(d => {
    const b = document.createElement('button');
    b.className = 'big' + (d.Default ? ' primary' : '');
    b.textContent = (d.Type === 'Recording' ? '🎙️ ' : '🔊 ') + d.Name;
    b.addEventListener('click', async () => { await window.deck.audioDefault(d.ID); loadAudio(); });
    box.appendChild(b);
  });
  buildFocusList();
}
let volTimer;
const onVol = (kind) => (e) => { clearTimeout(volTimer); volTimer = setTimeout(() => window.deck.audioVolume(kind, e.target.value), 150); };
$('#volOut').addEventListener('input', onVol('out'));
$('#volMic').addEventListener('input', onVol('mic'));
$('#muteOut').addEventListener('click', () => window.deck.audioMute('out'));
$('#muteMic').addEventListener('click', () => window.deck.audioMute('mic'));
$('#audioRefresh').addEventListener('click', loadAudio);

/* ---------- Monitoring ---------- */
/* ---------- Monitoring détaillé ---------- */
const fmtB = (b) => b == null ? 'n/d' : b >= 1024 ** 3 ? (b / 1024 ** 3).toFixed(1) + ' Go' : b >= 1024 ** 2 ? Math.round(b / 1024 ** 2) + ' Mo' : Math.round(b / 1024) + ' Ko';
const fmtRate = (b) => b == null ? 'n/d' : b >= 1024 ** 2 ? (b / 1024 ** 2).toFixed(1) + ' Mo/s' : Math.round(b / 1024) + ' Ko/s';
const fmtUp = (s) => { if (s == null) return 'n/d'; const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return (d ? d + ' j ' : '') + h + ' h ' + m + ' min'; };
const cls = (p) => p >= 90 ? 'crit' : p >= 75 ? 'hot' : '';
const hist = { cpu: [], gpu: [], ram: [], rx: [], tx: [] };
const pushH = (k, v, n = 60) => { hist[k].push(v == null ? 0 : v); if (hist[k].length > n) hist[k].shift(); };

function sparkSVG(id) { return `<svg class="spark" id="${id}" viewBox="0 0 100 30" preserveAspectRatio="none"><path d=""></path><polyline points=""></polyline></svg>`; }
function drawSpark(id, arr, max) {
  const el = document.getElementById(id); if (!el || !arr.length) return;
  const m = max || Math.max(1, ...arr);
  const off = 60 - arr.length;
  const pts = arr.map((v, i) => [((off + i) / 59) * 100, 30 - Math.min(1, v / m) * 28 - 1]);
  const line = pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  $('polyline', el).setAttribute('points', line);
  $('path', el).setAttribute('d', 'M' + pts[0][0] + ',30 L' + line.replace(/ /g, ' L') + ' L' + pts[pts.length - 1][0] + ',30 Z');
}
const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
const bar = (id, pct) => { const e = document.getElementById(id); if (e) { e.style.width = Math.max(0, Math.min(100, pct || 0)) + '%'; e.className = cls(pct); } };

function buildMonitor() {
  $('#mon').innerHTML = `
  <div class="card"><h3>Processeur <small id="c-model"></small></h3>
    <div class="big-val" id="c-load">–</div>${sparkSVG('sp-cpu')}
    <div class="cores" id="c-cores"></div>
    <div class="kv"><span>Fréquence</span><b id="c-speed">–</b></div>
    <div class="kv"><span>Température</span><b id="c-temp">–</b></div>
    <div class="kv"><span>Puissance</span><b id="c-pow">–</b></div>
    <div class="kv"><span>Cœurs / threads</span><b id="c-ct">–</b></div></div>
  <div class="card"><h3>Carte graphique <small id="g-name"></small></h3>
    <div class="big-val" id="g-load">–</div>${sparkSVG('sp-gpu')}
    <div class="dline"><div class="top"><span>VRAM</span><b id="g-vram">–</b></div><div class="bar"><i id="g-vbar"></i></div></div>
    <div class="kv"><span>Température</span><b id="g-temp">–</b></div>
    <div class="kv"><span>Hot spot</span><b id="g-hot">–</b></div>
    <div class="kv"><span>Température mémoire</span><b id="g-tmem">–</b></div>
    <div class="kv"><span>Fréquence GPU / mémoire</span><b id="g-clk">–</b></div>
    <div class="kv"><span>Puissance</span><b id="g-pow">–</b></div>
    <div class="kv"><span>Ventilateur</span><b id="g-fan">–</b></div>
    <div class="note" id="g-note"></div></div>
  <div class="card"><h3>Mémoire</h3>
    <div class="big-val" id="r-pct">–</div>${sparkSVG('sp-ram')}
    <div class="dline"><div class="top"><span>Utilisée</span><b id="r-txt">–</b></div><div class="bar"><i id="r-bar"></i></div></div>
    <div class="dline"><div class="top"><span>Fichier d'échange</span><b id="r-swap">–</b></div><div class="bar"><i id="r-sbar"></i></div></div></div>
  <div class="card"><h3>Disques</h3><div id="disks"></div>
    <div class="kv"><span>Lecture</span><b id="io-r">–</b></div>
    <div class="kv"><span>Écriture</span><b id="io-w">–</b></div>
    <div class="kv"><span>Activité</span><b id="io-b">–</b></div></div>
  <div class="card"><h3>Réseau</h3>
    <div class="big-val"><small>↓</small> <span id="n-rx">–</span></div>${sparkSVG('sp-rx')}
    <div class="big-val"><small>↑</small> <span id="n-tx">–</span></div>${sparkSVG('sp-tx')}</div>
  <div class="card"><h3>Système</h3>
    <div class="kv"><span>Windows</span><b id="s-os">–</b></div>
    <div class="kv"><span>Allumé depuis</span><b id="s-up">–</b></div>
    <div class="kv"><span>Processus</span><b id="s-proc">–</b></div>
    <div class="note" id="s-note"></div></div>
  <div class="card wide"><h3>Capteurs matériel <small id="hw-count"></small></h3><div class="hwgrid" id="hw"></div></div>
  <div class="card plist"><h3>Top processus · CPU</h3><div id="p-cpu"></div></div>
  <div class="card plist"><h3>Top processus · Mémoire</h3><div id="p-mem"></div></div>`;
}

let statsBusy = false;
async function refreshStats() {
  if (statsBusy) return;
  statsBusy = true;
  try {
    if (!$('#c-load')) buildMonitor();
    const s = await window.deck.stats();
    const c = s.cpu || {}, g = s.gpu || {}, r = s.ram || {}, io = s.io || {}, n = s.net || {}, sy = s.sys || {};

    // CPU
    set('c-model', c.model || '');
    set('c-load', c.load != null ? c.load + ' %' : '…');
    pushH('cpu', c.load); drawSpark('sp-cpu', hist.cpu, 100);
    const cores = $('#c-cores');
    if (c.perCore) {
      if (cores.children.length !== c.perCore.length) cores.innerHTML = c.perCore.map(() => '<i><b></b></i>').join('');
      c.perCore.forEach((v, i) => { const b = cores.children[i].firstChild; b.style.height = v + '%'; b.className = cls(v); });
    }
    set('c-speed', c.speed ? c.speed.toFixed(2) + ' GHz' : 'n/d');
    set('c-temp', c.temp != null ? c.temp + ' °C' : 'n/d');
    set('c-ct', c.cores ? c.cores + ' / ' + c.threads : 'n/d');
    set('c-pow', c.power != null ? Math.round(c.power) + ' W' : 'n/d');

    // GPU
    set('g-name', g.name || '');
    set('g-load', g.load != null ? g.load + ' %' : 'n/d');
    pushH('gpu', g.load); drawSpark('sp-gpu', hist.gpu, 100);
    const vp = g.vramTotal && g.vramUsed != null ? g.vramUsed / (g.vramTotal * 1024 * 1024) * 100 : 0;
    set('g-vram', g.vramUsed != null ? fmtB(g.vramUsed) + (g.vramTotal ? ' / ' + fmtB(g.vramTotal * 1024 * 1024) : '') : 'n/d');
    bar('g-vbar', vp);
    set('g-temp', g.temp != null ? g.temp + ' °C' : 'n/d');
    set('g-hot', g.tempHot != null ? g.tempHot + ' °C' : 'n/d');
    set('g-tmem', g.tempMem != null ? g.tempMem + ' °C' : 'n/d');
    set('g-clk', g.clock != null ? Math.round(g.clock) + ' MHz' + (g.memClock != null ? ' / ' + Math.round(g.memClock) + ' MHz' : '') : 'n/d');
    set('g-pow', g.power != null ? Math.round(g.power) + ' W' : 'n/d');
    set('g-fan', g.fan != null ? g.fan + ' tr/min' : 'n/d');
    set('g-note', g.temp == null ? 'Capteurs GPU indisponibles (voir deckpc.log).' : '');

    // RAM
    const rp = r.total ? Math.round(r.used / r.total * 100) : null;
    set('r-pct', rp != null ? rp + ' %' : '…');
    pushH('ram', rp); drawSpark('sp-ram', hist.ram, 100);
    set('r-txt', r.total ? fmtB(r.used) + ' / ' + fmtB(r.total) : 'n/d'); bar('r-bar', rp);
    const sp = r.swapTotal ? Math.round(r.swapUsed / r.swapTotal * 100) : 0;
    set('r-swap', r.swapTotal ? fmtB(r.swapUsed) + ' / ' + fmtB(r.swapTotal) : 'n/d'); bar('r-sbar', sp);

    // Disques
    const dk = $('#disks');
    if (s.disks && s.disks.length) {
      if (dk.children.length !== s.disks.length) dk.innerHTML = s.disks.map((d, i) => `<div class="dline"><div class="top"><span>${d.mount}</span><b id="dk-t${i}"></b></div><div class="bar"><i id="dk-b${i}"></i></div></div>`).join('');
      s.disks.forEach((d, i) => { const p = Math.round(d.used / d.total * 100); set('dk-t' + i, fmtB(d.used) + ' / ' + fmtB(d.total) + ' · ' + p + ' %'); bar('dk-b' + i, p); });
    }
    set('io-r', fmtRate(io.read)); set('io-w', fmtRate(io.write)); set('io-b', io.busy != null ? Math.min(100, io.busy) + ' %' : 'n/d');

    // Réseau
    set('n-rx', fmtRate(n.rx)); set('n-tx', fmtRate(n.tx));
    pushH('rx', n.rx); pushH('tx', n.tx); drawSpark('sp-rx', hist.rx); drawSpark('sp-tx', hist.tx);

    // Système
    set('s-os', sy.os || 'n/d'); set('s-up', fmtUp(sy.uptime)); set('s-proc', sy.procCount != null ? sy.procCount : 'n/d');
    set('s-note', !sy.sensors ? 'Capteurs en cours de démarrage…' : (!sy.cpuSensor ? 'Température CPU indisponible : essaie de lancer Deck Touch en administrateur (clic droit, Exécuter en tant qu’administrateur).' : ''));

    // Capteurs matériel (carte mère, mémoire, stockage…)
    const KIND = { Motherboard: 'Carte mère', SuperIO: 'Carte mère', Memory: 'Mémoire', Storage: 'Stockage', Cooler: 'Refroidissement', Psu: 'Alimentation', Controller: 'Contrôleur' };
    const U = { Temperature: ' °C', Fan: ' tr/min', Power: ' W', Clock: ' MHz' };
    const NOISE = /limit|resolution|warning|critical|^Fan #\d+$/i;
    const clean = (t) => String(t).replace(/[^\x20-\x7E\u00C0-\u00FF]+/g, '').replace(/\s*-?\s*\(#\d+\)$/, '').trim();
    const hw = (s.hw || []).map(g => ({ kind: g.kind, title: clean(g.title), items: g.items.filter(i => !NOISE.test(i.n) || (/^Fan/i.test(i.n) && i.v > 0)) })).filter(g => g.items.length);
    set('hw-count', hw.length ? hw.length + ' matériels' : '');
    $('#hw').innerHTML = hw.length ? hw.map(g => `<div class="hwgrp"><h4>${(KIND[g.kind] || g.kind)} · ${g.title}</h4>` +
      g.items.map(i => `<div class="kv"><span>${i.n}</span><b>${Math.round(i.v * 10) / 10}${U[i.t] || ''}</b></div>`).join('') + '</div>').join('')
      : '<div class="note">Aucun capteur supplémentaire détecté pour le moment.</div>';

    // Processus
    const pl = (arr, f) => (arr || []).map(p => `<div class="kv"><span>${p.name}${p.n > 1 ? ' ×' + p.n : ''}</span><b>${f(p.v)}</b></div>`).join('');
    $('#p-cpu').innerHTML = pl(s.procs && s.procs.cpu, v => v + ' %');
    $('#p-mem').innerHTML = pl(s.procs && s.procs.mem, v => fmtB(v * 1024 * 1024));
  } catch (e) {
    const el = $('#c-load'); if (el) el.textContent = 'Erreur';
  } finally { statsBusy = false; }
}

/* ---------- Navigation à la manette (bonus) ---------- */
let focusables = [], focusIdx = 0, lastPad = 0;
function buildFocusList() {
  focusables = $$('.tab.active .tile, .tab.active .big, .tab.active input[type=range]');
  focusIdx = Math.min(focusIdx, Math.max(0, focusables.length - 1));
  paintFocus();
}
function paintFocus() {
  $$('.focus').forEach(e => e.classList.remove('focus'));
  const el = focusables[focusIdx];
  if (el && document.body.classList.contains('pad')) { el.classList.add('focus'); el.scrollIntoView({ block: 'nearest' }); }
}
function padLoop() {
  const gp = (navigator.getGamepads?.() || []).find(Boolean);
  const now = performance.now();
  if (gp && now - lastPad > 180) {
    const b = (i) => gp.buttons[i]?.pressed;
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const cols = Math.max(1, Math.floor($('.tab.active').clientWidth / 206));
    let move = 0;
    if (b(14) || ax < -.6) move = -1;
    else if (b(15) || ax > .6) move = 1;
    else if (b(12) || ay < -.6) move = -cols;
    else if (b(13) || ay > .6) move = cols;
    if (move) {
      document.body.classList.add('pad');
      focusIdx = Math.max(0, Math.min(focusables.length - 1, focusIdx + move));
      paintFocus(); lastPad = now;
    }
    if (b(0) && focusables[focusIdx]) { focusables[focusIdx].click(); lastPad = now; }       // A
    if (b(4) || b(5)) {                                                                         // LB / RB : onglet
      const tabs = $$('.navbtn'); const cur = tabs.findIndex(t => t.classList.contains('active'));
      tabs[(cur + (b(5) ? 1 : tabs.length - 1)) % tabs.length].click(); lastPad = now;
    }
  }
  requestAnimationFrame(padLoop);
}
document.addEventListener('pointerdown', () => { document.body.classList.remove('pad'); $$('.focus').forEach(e => e.classList.remove('focus')); });
requestAnimationFrame(padLoop);


/* ---------- Accent, veille, profils, export/import ---------- */
const ACCENTS = ['#1a9fff', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#06b6d4', '#e6ebf2'];
const SAVER_OPTS = [[0, 'Désactivée'], [1, '1 min'], [2, '2 min'], [5, '5 min'], [10, '10 min'], [15, '15 min']];
const ui = () => (config.ui = config.ui || { accent: '', saverMin: 0 });
function applyUi() {
  const ac = ui().accent;
  if (/^#[0-9a-f]{6}$/i.test(ac || '')) document.documentElement.style.setProperty('--accent', ac); else document.documentElement.style.removeProperty('--accent');
  $$('#acColors .sw').forEach(s => s.classList.toggle('on', (s.dataset.c || '') === (ui().accent || '')));
  $$('#svOpts button').forEach(b => b.classList.toggle('on', +b.dataset.m === (+ui().saverMin || 0)));
}
['', ...ACCENTS.slice(1)].forEach(c => {
  const sw = document.createElement('button'); sw.type = 'button'; sw.className = 'sw'; sw.dataset.c = c;
  sw.style.background = c || '#1a9fff';
  sw.addEventListener('click', () => { ui().accent = c; save(); applyUi(); });
  $('#acColors').appendChild(sw);
});
SAVER_OPTS.forEach(([m, l]) => {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.m = m; b.textContent = l;
  b.addEventListener('click', () => { ui().saverMin = m; save(); applyUi(); lastTouch = Date.now(); });
  $('#svOpts').appendChild(b);
});

// écran de veille
let lastTouch = Date.now(), saverOn = false, saverMove = 0;
function saverPaint() {
  const n = new Date();
  $('#saver .svt').textContent = n.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('#saver .svd').textContent = n.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}
function saverStart() {
  saverOn = true; saverPaint(); $('#saver').classList.remove('hidden'); saverShuffle();
}
function saverShuffle() { const b = $('#saver .svbox'); b.style.left = (5 + Math.random() * 45) + '%'; b.style.top = (10 + Math.random() * 55) + '%'; }
function saverStop(e) {
  if (!saverOn) return false;
  saverOn = false; $('#saver').classList.add('hidden');
  if (e) { e.preventDefault(); e.stopPropagation(); }
  lastTouch = Date.now(); return true;
}
['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'].forEach(ev => window.addEventListener(ev, (e) => {
  if (saverOn) { if (ev === 'pointerdown' || ev === 'keydown' || ev === 'touchstart') saverStop(e); return; }
  lastTouch = Date.now();
}, true));
setInterval(() => {
  const m = +ui().saverMin || 0;
  if (saverOn) { saverPaint(); if (++saverMove % 20 === 0) saverShuffle(); return; }
  if (m && Date.now() - lastTouch > m * 60000 && !document.hidden) saverStart();
}, 3000);

// profils
const profs = () => (config.profiles = config.profiles || []);
const snapProfile = (name) => ({
  id: 'pf' + Date.now().toString(36), name, icon: '🎭',
  bg: { color: bgState.color, dim: bgState.dim, image: !!bgState.image, tileColor: bgState.tileColor, tileOp: bgState.tileOp, tileBlur: bgState.tileBlur },
  accent: ui().accent || '', page: PGK.apps.cur, mpage: PGK.macros.cur
});
function applyProfile(p) {
  Object.assign(bgState, p.bg || {});
  if (bgState.image && !bgState.url) bgState.image = false;
  ui().accent = p.accent || ''; ui().profile = p.id;
  save(); saveBgKeep(); applyBg(); applyTiles(); applyUi();
  if (p.page && config.pages.some(x => x.id === p.page)) goPage(p.page, true, 'apps');
  if (p.mpage && config.mpages && config.mpages.some(x => x.id === p.mpage)) { PGK.macros.cur = p.mpage; }
  $('#btnProfile').textContent = '🎭 ' + p.name;
}
function paintProfiles() {
  const box = $('#pfList'); box.innerHTML = '';
  if (!profs().length) box.innerHTML = '<div class="hint">Aucun profil. Règle ton fond / accent / page, donne un nom, puis enregistre.</div>';
  profs().forEach((p, i) => {
    const row = document.createElement('div'); row.className = 'pfrow';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'big' + (ui().profile === p.id ? ' primary' : ''); b.textContent = p.name;
    b.addEventListener('click', () => { applyProfile(p); $('#pfModal').classList.add('hidden'); });
    const up = document.createElement('button'); up.type = 'button'; up.className = 'big sm'; up.textContent = '↻'; up.title = 'Mettre à jour avec l\'état actuel';
    up.addEventListener('click', () => { const n = snapProfile(p.name); n.id = p.id; profs()[i] = n; save(); paintProfiles(); });
    const del = document.createElement('button'); del.type = 'button'; del.className = 'big sm danger'; del.textContent = '✕';
    del.addEventListener('click', () => { profs().splice(i, 1); if (ui().profile === p.id) { delete ui().profile; $('#btnProfile').textContent = '🎭 Profils'; } save(); paintProfiles(); });
    row.append(b, up, del); box.appendChild(row);
  });
}
$('#btnProfile').addEventListener('click', () => { paintProfiles(); $('#pfModal').classList.remove('hidden'); });
$('#pfClose').addEventListener('click', () => $('#pfModal').classList.add('hidden'));
$('#pfSave').addEventListener('click', () => {
  const name = $('#pfName').value.trim(); if (!name) { $('#pfName').focus(); return; }
  const p = snapProfile(name); profs().push(p); ui().profile = p.id; $('#pfName').value = '';
  save(); paintProfiles(); $('#btnProfile').textContent = '🎭 ' + name;
});

// export / import
$('#cfgExport').addEventListener('click', () => {
  const data = { deckpc: 1, exported: new Date().toISOString(), config, bg: { color: bgState.color, dim: bgState.dim, tileColor: bgState.tileColor, tileOp: bgState.tileOp, tileBlur: bgState.tileBlur } };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'deckpc-config-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  $('#cfgMsg').textContent = 'Exporté : ' + a.download + ' (dossier Téléchargements). Il ne contient ni identifiants Spotify ni image de fond.';
});
$('#cfgImport').addEventListener('click', () => $('#cfgFile').click());
$('#cfgFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let d; try { d = JSON.parse(await f.text()); } catch { $('#cfgMsg').textContent = 'Fichier illisible.'; return; }
  const c = d && (d.config || d);
  if (!c || !Array.isArray(c.apps) || !Array.isArray(c.macros || [])) { $('#cfgMsg').textContent = 'Ce fichier n\'est pas une config Deck Touch.'; return; }
  if (!(await askConfirm('Remplacer toute la configuration actuelle par « ' + f.name + ' » ?'))) return;
  config = { macros: [], ...c }; ensurePages('apps'); ensurePages('macros');
  PGK.apps.cur = null; PGK.macros.cur = null;
  if (d.bg) Object.assign(bgState, d.bg, { image: bgState.image && bgState.url ? bgState.image : false });
  save(); saveBgKeep(); applyBg(); applyTiles(); applyUi();
  renderPages('apps'); renderPages('macros');
  $('#cfgMsg').textContent = 'Configuration importée.';
});

/* ---------- Démarrage ---------- */
(async () => {
  config = await window.deck.getConfig();
  renderGrid('apps'); renderGrid('macros');
  applyUi(); { const p = (config.profiles || []).find(x => x.id === (config.ui || {}).profile); if (p) $('#btnProfile').textContent = '🎭 ' + p.name; }
  loadAudio();
  loadDisplays();
})();
