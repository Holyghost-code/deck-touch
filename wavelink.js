// Client pour l'API locale (non officielle) d'Elgato Wave Link 2 (interfaceRevision 7), JSON-RPC sur WebSocket.
const WebSocket = require('ws');

const MIX = { local: 'com.elgato.mix.local', stream: 'com.elgato.mix.stream' };

class WaveLink {
  constructor(log) {
    this.log = log || (() => {});
    this.ws = null; this.port = null; this.id = 0; this.pending = new Map();
    this.prefs = {};          // noms de propriétés qui ont fonctionné
    this.firstStateLogged = false;
    this.connecting = null;
  }

  async connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return true;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const ports = this.port ? [this.port] : [];
      for (let p = 1824; p <= 1834; p++) if (!ports.includes(p)) ports.push(p);
      for (const port of ports) {
        const ws = await new Promise((resolve) => {
          const w = new WebSocket(`ws://127.0.0.1:${port}`, { origin: 'streamdeck://', handshakeTimeout: 1500 });
          const t = setTimeout(() => { try { w.terminate(); } catch {} resolve(null); }, 2000);
          w.once('open', () => { clearTimeout(t); resolve(w); });
          w.once('error', () => { clearTimeout(t); resolve(null); });
        });
        if (!ws) continue;
        ws.on('message', (data) => {
          let m; try { m = JSON.parse(data.toString()); } catch { return; }
          if (m.id != null && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); }
          else if (m.method && m.method !== 'realTimeChanges' && m.method !== 'inputVolumeChanged') {
            const k = m.method; this.evCount = this.evCount || {};
            if ((this.evCount[k] = (this.evCount[k] || 0) + 1) <= 5) this.log('EVENT', JSON.stringify(m).slice(0, 600));
          }
        });
        ws.on('close', () => { if (this.ws === ws) this.ws = null; });
        ws.on('error', () => {});
        this.ws = ws; this.port = port;
        this.log('Wave Link connecté, port', port);
        return true;
      }
      return false;
    })();
    try { return await this.connecting; } finally { this.connecting = null; }
  }

  rpc(method, params, timeout = 2500) {
    return new Promise((resolve) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return resolve({ error: { message: 'non connecté' } });
      const id = ++this.id;
      const t = setTimeout(() => { this.pending.delete(id); resolve({ timeout: true }); }, timeout);
      this.pending.set(id, (m) => { clearTimeout(t); resolve(m); });
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params: params || {} }));
    });
  }

  async getState() {
    if (!(await this.connect())) return { ok: false, error: 'Wave Link est introuvable : est-il lancé ?' };
    const [inp, out, outs, mic] = await Promise.all([
      this.rpc('getInputConfigs'), this.rpc('getOutputConfig'), this.rpc('getOutputs'), this.rpc('getMicrophoneConfig')
    ]);
    if (!inp.result) return { ok: false, error: 'Réponse inattendue de Wave Link' };

    const mixArr = (a) => ({ muted: !!(a && a[0]), vol: a && a[1] != null ? Number(a[1]) : 0 });
    const inputs = inp.result.map((i) => ({
      id: i.identifier, name: i.name || i.identifier, color: i.bgColor || '#444',
      isMic: !!i.isWaveMicInput, available: i.isAvailable !== false,
      local: mixArr(i.localMixer), stream: mixArr(i.streamMixer),
      raw: { local: i.localMixer, stream: i.streamMixer }
    }));
    const o = out.result || {};
    const outputs = { local: mixArr(o.localMixer), stream: mixArr(o.streamMixer) };
    const m = Array.isArray(mic.result) ? mic.result[0] : mic.result;
    const micState = m ? {
      name: m.name, gain: m.gain, outputVolume: m.outputVolume, balance: m.balance, muted: !!m.isMicMuted
    } : null;
    const ro = outs.result || {};
    const dev = (a) => (a || []).map((d) => ({ id: d.identifier, name: d.name }));
    const devices = ro.outputs ? { local: dev(ro.outputs.localMixer), stream: dev(ro.outputs.streamMixer) } : null;
    const selected = { local: (ro.selectedOutput && ro.selectedOutput.localMixer) || '', stream: (ro.selectedOutput && ro.selectedOutput.streamMixer) || '' };

    if (!this.firstStateLogged) {
      this.firstStateLogged = true;
      this.log('état initial', JSON.stringify({ inputs: inputs.map((i) => ({ n: i.name, ...i.raw })), outputs: o, mic: micState }));
      this.log('getOutputs (brut)', JSON.stringify(outs.result).slice(0, 3000));
    }
    return { ok: true, state: { inputs, outputs, mic: micState, devices, selected } };
  }

  same(a, b) {
    if (typeof a === 'boolean' || typeof b === 'boolean') return !!a === !!b;
    return Math.abs(Number(a) - Number(b)) <= (Math.abs(Number(b)) <= 1.0001 ? 0.02 : 1.5);
  }

  // Envoie une écriture ; vérifie par relecture la première fois, mémorise le nom de propriété qui marche.
  async setProp(key, method, candidates, mk, read, expected) {
    const known = this.prefs[key];
    const list = known ? [known] : candidates;
    for (const prop of list) {
      const r = await this.rpc(method, mk(prop), 300);
      if (known) { this.log('set', key, prop, '=>', JSON.stringify(r).slice(0, 200)); return { ok: !r.error }; }
      await new Promise((res) => setTimeout(res, 250));
      const st = await this.getState();
      const v = st.ok ? read(st.state) : undefined;
      this.log('essai', key, prop, '=>', JSON.stringify(r).slice(0, 200), 'relu', v, 'attendu', expected);
      if (v !== undefined && this.same(v, expected)) { this.prefs[key] = prop; return { ok: true, prop }; }
    }
    return { ok: false, error: 'Aucun nom de propriété accepté pour ' + key };
  }

  async setDevice(cmd) {
    const mixer = MIX[cmd.mix], mk = cmd.mix === 'local' ? 'localMixer' : 'streamMixer', id = cmd.id;
    const combos = [
      ['setSelectedOutput', { mixerID: mixer, identifier: id }],
      ['setSelectedOutput', { mixerID: mixer, value: id }],
      ['setSelectedOutput', { mixer: mk, identifier: id }],
      ['setSelectedOutput', { selectedOutput: { [mk]: id } }],
      ['setMonitorMixOutput', { identifier: id }],
      ['setMonitorMixOutput', { mixerID: mixer, identifier: id }],
      ['setOutput', { mixerID: mixer, identifier: id }],
      ['setOutputs', { mixerID: mixer, identifier: id }],
      ['setOutputDevice', { mixerID: mixer, identifier: id }],
      ['setOutputConfig', { property: 'Selected Output', mixerID: mixer, value: id }],
      ['setOutputConfig', { property: 'Output', mixerID: mixer, value: id }],
      ['setOutputConfig', { property: 'Output Device', mixerID: mixer, value: id }],
      ['setOutputConfig', { property: 'Device', mixerID: mixer, value: id }],
      ['setOutputConfig', { property: 'Selected Output', mixerID: mk, value: id }]
    ];
    const check = async () => {
      await new Promise((r) => setTimeout(r, 350));
      const st = await this.getState();
      return st.ok && st.state.selected[cmd.mix] === id;
    };
    const known = this.prefs['outDev'];
    const order = known != null ? [known] : combos.map((_, i) => i);
    for (const i of order) {
      const [method, p] = combos[i];
      const r = await this.rpc(method, p, 400);
      const ok = await check();
      this.log('essai appareil', i, method, JSON.stringify(p).slice(0, 160), '=>', JSON.stringify(r).slice(0, 120), ok ? 'OK' : 'non');
      if (ok) { this.prefs['outDev'] = i; return { ok: true }; }
    }
    return { ok: false, error: "Wave Link n'a pas accepté le changement d'appareil" };
  }

  async set(cmd) {
    if (!(await this.connect())) return { ok: false, error: 'Wave Link introuvable' };
    const mixer = MIX[cmd.mix];
    switch (cmd.type) {
      case 'inputVolume': {
        const r = await this.rpc('setInputConfig', { property: 'Volume', identifier: cmd.id, mixerID: mixer, value: Math.round(cmd.value), forceLink: false }, 100);
        return { ok: !r.error };
      }
      case 'inputMute':
        return this.setProp('inputMute', 'setInputConfig', ['Mute', 'Muted', 'IsMuted'],
          (p) => ({ property: p, identifier: cmd.id, mixerID: mixer, value: !!cmd.value, forceLink: false }),
          (s) => { const i = s.inputs.find((x) => x.id === cmd.id); return i ? i[cmd.mix].muted : undefined; }, !!cmd.value);
      case 'outputVolume':
        return this.setProp('outputVolume', 'setOutputConfig', ['Output Level', 'Output Volume', 'Volume', 'Level'],
          (p) => ({ property: p, mixerID: mixer, value: Math.round(cmd.value) }),
          (s) => s.outputs[cmd.mix].vol, Math.round(cmd.value));
      case 'outputMute':
        return this.setProp('outputMute', 'setOutputConfig', ['Output Mute', 'Mute', 'Muted'],
          (p) => ({ property: p, mixerID: mixer, value: !!cmd.value }),
          (s) => s.outputs[cmd.mix].muted, !!cmd.value);
      case 'outputDevice': return this.setDevice(cmd);
      case 'micGain':
        return this.setProp('micGain', 'setMicrophoneConfig', ['Microphone Gain', 'Gain'],
          (p) => ({ property: p, value: cmd.value }), (s) => s.mic && s.mic.gain, cmd.value);
      case 'micOutput':
        return this.setProp('micOutput', 'setMicrophoneConfig', ['Microphone Output Volume', 'Output Volume', 'Headphone Volume'],
          (p) => ({ property: p, value: cmd.value }), (s) => s.mic && s.mic.outputVolume, cmd.value);
      case 'micBalance':
        return this.setProp('micBalance', 'setMicrophoneConfig', ['Balance', 'Microphone Balance', 'Mic/PC Mix'],
          (p) => ({ property: p, value: cmd.value }), (s) => s.mic && s.mic.balance, cmd.value);
      case 'micMute':
        return this.setProp('micMute', 'setMicrophoneConfig', ['Microphone Mute', 'Mute', 'Muted', 'Microphone Muted'],
          (p) => ({ property: p, value: !!cmd.value }), (s) => s.mic && s.mic.muted, !!cmd.value);
      default: return { ok: false, error: 'commande inconnue' };
    }
  }
}

module.exports = { WaveLink };
