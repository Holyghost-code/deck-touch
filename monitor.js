// Collecte des mesures système en arrière-plan (cache lu instantanément par l'interface).
const si = require('systeminformation');
const { execFile, spawn } = require('child_process');
const path = require('path');
const http = require('http');

const wt = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))]);

const PS_SCRIPT = `
$ErrorActionPreference='SilentlyContinue'
$e = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Select-Object Name,UtilizationPercentage
$m = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | Select-Object Name,DedicatedUsage
$d = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" | Select-Object DiskReadBytesPersec,DiskWriteBytesPersec,PercentDiskTime
[pscustomobject]@{e=@($e);m=@($m);d=$d} | ConvertTo-Json -Compress -Depth 4
`;

class Monitor {
  constructor(log, lhmDir) {
    this.log = log || (() => {});
    this.lhmDir = lhmDir;
    this.sens = false; this.sensRetries = 0;
    this.started = false;
    this.d = { cpu: {}, ram: {}, gpu: {}, disks: [], io: {}, net: {}, procs: { cpu: [], mem: [] }, sys: {} };
    this.gfx = null;
    this.perfBusy = false;
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.loadStatic();
    this.fast(); setInterval(() => this.fast(), 1000);
    this.perf(); setInterval(() => this.perf(), 2000);
    this.slow(); setInterval(() => this.slow(), 8000);
    this.startSensors();
  }

  stop() { try { if (this.ps) this.ps.kill(); } catch {} }

  startSensors() {
    if (!this.lhmDir) return;
    const script = path.join(this.lhmDir, 'sensors.ps1');
    try {
      const ps = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Dir', this.lhmDir], { windowsHide: true });
      this.ps = ps;
      let buf = '', errLogged = 0;
      ps.stdout.on('data', (c) => {
        buf += c.toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          try { this.applySensors(JSON.parse(line).s || []); } catch (e) { if (errLogged++ < 3) this.log('[sensors] ligne illisible', line.slice(0, 200)); }
        }
      });
      ps.stderr.on('data', (c) => { if (errLogged++ < 5) this.log('[sensors] stderr', c.toString().slice(0, 400)); });
      ps.on('exit', (code) => {
        this.log('[sensors] arrêt code', code);
        if (this.sensRetries++ < 3) setTimeout(() => this.startSensors(), 10000);
      });
      this.log('[sensors] démarré', this.lhmDir);
    } catch (e) { this.log('[sensors] échec', String(e)); }
  }

  applySensors(list) {
    const isGpu = (x) => /^Gpu/i.test(x.k);
    const cpu = list.filter((x) => x.k === 'Cpu');
    const gpu = list.filter(isGpu);
    const best = (arr, re) => { const m = arr.find((x) => re.test(x.n)); return m ? m.v : null; };
    const maxv = (arr) => (arr.length ? Math.max(...arr.map((x) => x.v)) : null);

    const ct = cpu.filter((x) => x.t === 'Temperature');
    const cpuT = best(ct, /Package|Tctl|Tdie|Average/i);
    this.d.cpu.temp = cpuT != null ? Math.round(cpuT) : (ct.length ? Math.round(maxv(ct)) : null);
    const cp = cpu.filter((x) => x.t === 'Power');
    this.d.cpu.power = best(cp, /Package/i) ?? (cp.length ? maxv(cp) : null);

    const gt = gpu.filter((x) => x.t === 'Temperature');
    const core = best(gt, /GPU Core|^GPU$/i);
    this.d.gpu.temp = core != null ? Math.round(core) : (gt.length ? Math.round(maxv(gt)) : null);
    const hot = best(gt, /Hot ?Spot|Junction/i); this.d.gpu.tempHot = hot != null ? Math.round(hot) : null;
    const mt = best(gt, /Memory/i); this.d.gpu.tempMem = mt != null ? Math.round(mt) : null;
    const gp = gpu.filter((x) => x.t === 'Power');
    this.d.gpu.power = best(gp, /Package|PPT|Core/i) ?? (gp.length ? maxv(gp) : null);
    const gc = gpu.filter((x) => x.t === 'Clock');
    this.d.gpu.clock = best(gc, /GPU Core|Core/i);
    this.d.gpu.memClock = best(gc, /Memory/i);
    const gf = gpu.filter((x) => x.t === 'Fan');
    this.d.gpu.fan = gf.length ? Math.round(maxv(gf)) : null;

    // Autres matériels (carte mère, mémoire, stockage, contrôleurs…)
    const groups = {};
    list.filter((x) => x.k !== 'Cpu' && !isGpu(x)).forEach((x) => {
      const key = x.k + '|' + (x.h || '');
      const g = groups[key] || (groups[key] = { kind: x.k, title: x.h || x.k, items: [] });
      if (g.items.length < 16) g.items.push({ n: x.n, t: x.t, v: x.v });
    });
    this.d.hw = Object.values(groups);
    if (!this.hwLogged && this.d.hw.length) { this.hwLogged = true; this.log('[sensors] matériels', JSON.stringify(this.d.hw.map((g) => g.kind + ':' + g.title + ' (' + g.items.length + ')'))); }

    if (!this.sens) { this.sens = true; this.log('[sensors] OK', list.length, 'capteurs', JSON.stringify(list).slice(0, 1500)); }
    this.d.sys.sensors = true; this.d.sys.cpuSensor = ct.length > 0;
  }

  get() { return this.d; }

  async loadStatic() {
    const [cpu, os, gfx] = await Promise.all([wt(si.cpu(), 8000), wt(si.osInfo(), 8000), wt(si.graphics(), 30000)]);
    if (cpu) { this.d.cpu.model = `${cpu.manufacturer} ${cpu.brand}`.trim(); this.d.cpu.cores = cpu.physicalCores; this.d.cpu.threads = cpu.cores; }
    if (os) this.d.sys.os = `${os.distro || os.platform} ${os.release || ''}`.trim(), this.d.sys.host = os.hostname;
    if (gfx && gfx.controllers && gfx.controllers.length) {
      const c = gfx.controllers.slice().sort((a, b) => (b.vram || 0) - (a.vram || 0))[0];
      this.gfx = c;
      this.d.gpu.name = c.model; this.d.gpu.vramTotal = c.vram || null;
      this.log('[monitor] GPU', c.model, 'vram', c.vram);
    }
  }

  async fast() {
    const [load, mem, speed, net] = await Promise.all([
      wt(si.currentLoad(), 2500), wt(si.mem(), 2500), wt(si.cpuCurrentSpeed(), 2500), wt(si.networkStats('*'), 2500)
    ]);
    if (load) { this.d.cpu.load = Math.round(load.currentLoad); this.d.cpu.perCore = (load.cpus || []).map((c) => Math.round(c.load)); }
    if (speed) this.d.cpu.speed = speed.avg;
    if (mem) this.d.ram = { used: mem.active, total: mem.total, swapUsed: mem.swapused, swapTotal: mem.swaptotal };
    if (net) {
      const up = net.filter((n) => n.operstate === 'up');
      this.d.net = { rx: up.reduce((a, n) => a + (n.rx_sec || 0), 0), tx: up.reduce((a, n) => a + (n.tx_sec || 0), 0) };
    }
    this.d.ts = Date.now();
  }

  perf() {
    if (this.perfBusy) return;
    this.perfBusy = true;
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', PS_SCRIPT], { windowsHide: true, timeout: 12000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      this.perfBusy = false;
      if (err || !out) { if (!this.perfErrLogged) { this.perfErrLogged = true; this.log('[monitor] perf PowerShell erreur', String(err)); } return; }
      try {
        const j = JSON.parse(out);
        // GPU : somme par moteur (tous processus), puis maximum entre moteurs
        const engines = {};
        (j.e || []).forEach((x) => {
          const key = String(x.Name || '').replace(/^pid_\d+_/, '');
          engines[key] = (engines[key] || 0) + (Number(x.UtilizationPercentage) || 0);
        });
        const vals = Object.values(engines);
        this.d.gpu.load = vals.length ? Math.min(100, Math.round(Math.max(...vals))) : null;
        const mems = (j.m || []).map((x) => Number(x.DedicatedUsage) || 0);
        this.d.gpu.vramUsed = mems.length ? Math.max(...mems) : null;
        if (j.d) this.d.io = { read: j.d.DiskReadBytesPersec, write: j.d.DiskWriteBytesPersec, busy: j.d.PercentDiskTime };
        if (!this.perfOkLogged) { this.perfOkLogged = true; this.log('[monitor] perf OK', JSON.stringify({ gpu: this.d.gpu, io: this.d.io })); }
      } catch (e) { if (!this.perfErrLogged) { this.perfErrLogged = true; this.log('[monitor] perf parse', String(e), String(out).slice(0, 300)); } }
    });
  }

  lhm() {
    return new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port: 8085, path: '/data.json', timeout: 800 }, (res) => {
        let b = ''; res.on('data', (c) => (b += c));
        res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } });
      });
      req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
    });
  }

  parseLhm(tree) {
    const temps = [];
    const walk = (n, path) => {
      const p = path + '/' + (n.Text || '');
      if (typeof n.Value === 'string' && /°C/.test(n.Value)) temps.push({ path: p, v: parseFloat(n.Value.replace(',', '.')) });
      (n.Children || []).forEach((c) => walk(c, p));
    };
    walk(tree, '');
    const pick = (re, prefer) => {
      const l = temps.filter((t) => re.test(t.path) && !isNaN(t.v));
      if (!l.length) return null;
      const pf = l.find((t) => prefer.test(t.path));
      return Math.round((pf || l[0]).v);
    };
    return {
      cpu: pick(/cpu|ryzen|intel|core i|processor/i, /package|tctl|tdie|cpu core/i),
      gpu: pick(/gpu|radeon|nvidia|geforce|arc/i, /core|edge|gpu temp/i),
      gpuHot: pick(/gpu|radeon|nvidia|geforce|arc/i, /hot ?spot|junction/i)
    };
  }

  async slow() {
    const [fs, time, procs, cpuT, lhm] = await Promise.all([
      wt(si.fsSize(), 6000), wt(si.time(), 3000), wt(si.processes(), 9000), wt(si.cpuTemperature(), 4000), wt(this.lhm(), 1500)
    ]);
    if (fs) this.d.disks = fs.filter((f) => f.size > 0 && /^[A-Za-z]:/.test(f.mount)).map((f) => ({ mount: f.mount, used: f.used, total: f.size }));
    if (time) this.d.sys.uptime = time.uptime;
    if (procs && procs.list) {
      const agg = {};
      procs.list.forEach((p) => {
        const n = (p.name || '?').replace(/\.exe$/i, '');
        const a = agg[n] || (agg[n] = { name: n, cpu: 0, mem: 0, n: 0 });
        a.cpu += p.cpu || 0; a.mem += (p.memRss || 0) / 1024; a.n++;
      });
      const arr = Object.values(agg).filter((a) => a.name !== 'System Idle Process' && a.name !== 'Idle');
      this.d.procs = {
        cpu: arr.slice().sort((a, b) => b.cpu - a.cpu).slice(0, 5).map((a) => ({ name: a.name, v: Math.min(100, Math.round(a.cpu * 10) / 10), n: a.n })),
        mem: arr.slice().sort((a, b) => b.mem - a.mem).slice(0, 5).map((a) => ({ name: a.name, v: Math.round(a.mem), n: a.n }))
      };
      this.d.sys.procCount = procs.all;
    }
    if (!this.sens) {
      const L = lhm ? this.parseLhm(lhm) : null;
      this.d.cpu.temp = (L && L.cpu) || (cpuT && cpuT.main ? Math.round(cpuT.main) : null);
      this.d.gpu.temp = L ? L.gpu : null;
      this.d.gpu.tempHot = L ? L.gpuHot : null;
    }
    this.d.sys.lhm = !!lhm;
  }
}

module.exports = { Monitor };
