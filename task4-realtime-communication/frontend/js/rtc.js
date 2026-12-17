/* WebRTC mesh call: video/audio + an encrypted data channel for chat, files and whiteboard. */
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const CHUNK = 15000, MAX_FILE = 25 * 1024 * 1024;

class Call {
  constructor(o) {
    this.signal = o.signal; this.roomId = o.roomId; this.name = o.name; this.key = o.key;
    this.peers = new Map(); this.h = {};
    this.audio = null; this.camVideo = null; this.video = null; this.screenTrack = null; this.sharing = false;
    this.syncAsked = false; this.warned = false;
  }
  on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); return this; }
  emit(ev, ...a) { (this.h[ev] || []).forEach(fn => { try { fn(...a); } catch (e) { console.error(e); } }); }

  async join(stream) {
    if (stream) { this.audio = stream.getAudioTracks()[0] || null; this.camVideo = stream.getVideoTracks()[0] || null; this.video = this.camVideo; }
    this.signal.on('peer-joined', p => this._peer(p.id, p.name, false));
    this.signal.on('peer-left', p => this._drop(p.id));
    this.signal.on('signal', m => this._onSignal(m));
    const r = await this.signal.join(this.roomId, this.name);
    this.myId = r.id;
    r.peers.forEach(p => this._peer(p.id, p.name, true));
  }

  _peer(id, name, initiator) {
    let p = this.peers.get(id);
    if (p) { if (name) p.name = name; return p; }
    const pc = new RTCPeerConnection(ICE);
    p = { id, name: name || 'Guest', pc, dc: null, open: false, pendingIce: [], remoteSet: false, stream: null, files: new Map(), media: null };
    this.peers.set(id, p);
    pc.onicecandidate = e => { if (e.candidate) this.signal.send(id, { type: 'ice', candidate: e.candidate }); };
    pc.ontrack = e => {
      p.stream = p.stream || new MediaStream();
      if (!p.stream.getTracks().includes(e.track)) p.stream.addTrack(e.track);
      this.emit('stream', id, p.stream);
    };
    pc.onconnectionstatechange = () => this.emit('state', id, pc.connectionState);
    pc.ondatachannel = e => this._channel(p, e.channel);
    this.emit('peer', id, p.name);
    if (initiator) { this._channel(p, pc.createDataChannel('data')); this._attach(p); this._offer(p); }
    return p;
  }
  _attach(p) {
    ['audio', 'video'].forEach(kind => {
      let t = p.pc.getTransceivers().find(t => t.receiver.track && t.receiver.track.kind === kind);
      if (!t) t = p.pc.addTransceiver(kind, { direction: 'sendrecv' });
      t.direction = 'sendrecv';
      const track = kind === 'audio' ? this.audio : this.video;
      if (track) t.sender.replaceTrack(track);
    });
  }
  async _offer(p) {
    await p.pc.setLocalDescription(await p.pc.createOffer());
    this.signal.send(p.id, { type: 'offer', sdp: p.pc.localDescription });
  }
  async _flushIce(p) { for (const c of p.pendingIce.splice(0)) { try { await p.pc.addIceCandidate(c); } catch {} } }
  async _onSignal({ from, data }) {
    const p = this.peers.get(from) || this._peer(from, 'Guest', false), pc = p.pc;
    try {
      if (data.type === 'offer') {
        if (pc.signalingState !== 'stable') { if (this.myId < from) return; await pc.setLocalDescription({ type: 'rollback' }); }
        await pc.setRemoteDescription(data.sdp); p.remoteSet = true;
        this._attach(p);
        await pc.setLocalDescription(await pc.createAnswer());
        this.signal.send(from, { type: 'answer', sdp: pc.localDescription });
        await this._flushIce(p);
      } else if (data.type === 'answer') {
        if (pc.signalingState === 'have-local-offer') { await pc.setRemoteDescription(data.sdp); p.remoteSet = true; await this._flushIce(p); }
      } else if (data.type === 'ice') {
        if (p.remoteSet) { try { await pc.addIceCandidate(data.candidate); } catch {} } else p.pendingIce.push(data.candidate);
      }
    } catch (e) { console.error('signal error', e); }
  }
  _drop(id) {
    const p = this.peers.get(id); if (!p) return;
    try { p.pc.close(); } catch {}
    this.peers.delete(id); this.emit('peer-left', id, p.name);
  }

  /* ----- encrypted data channel ----- */
  _channel(p, dc) {
    dc.binaryType = 'arraybuffer'; p.dc = dc;
    dc.onopen = () => {
      p.open = true; this.emit('ready', p.id);
      this.send(this._mediaMsg(), p.id);
      if (!this.syncAsked) { this.syncAsked = true; this.send({ t: 'wb-req' }, p.id); }
    };
    dc.onclose = () => { p.open = false; };
    dc.onmessage = e => this._msg(p, e.data);
  }
  async send(obj, onlyId) {
    const data = await E2E.encryptJSON(this.key, obj);
    this.peers.forEach(p => { if (p.open && p.dc.readyState === 'open' && (!onlyId || p.id === onlyId)) p.dc.send(data); });
  }
  async _msg(p, data) {
    if (typeof data !== 'string') return this._chunk(p, data);
    let m;
    try { m = await E2E.decryptJSON(this.key, data); }
    catch { if (!this.warned) { this.warned = true; this.emit('decrypt-fail', p.id); } return; }
    switch (m.t) {
      case 'chat': this.emit('chat', { from: p.id, name: p.name, text: String(m.text).slice(0, 2000), ts: m.ts }); break;
      case 'media': p.name = String(m.name || p.name).slice(0, 40); p.media = m; this.emit('media', p.id, m); break;
      case 'wb': this.emit('wb', m); break;
      case 'wb-clear': this.emit('wb-clear'); break;
      case 'wb-req': this.emit('wb-req', p.id); break;
      case 'wb-sync': this.emit('wb-sync', m); break;
      case 'file':
        p.files.set(m.fid, { meta: m, parts: new Array(m.chunks), got: 0 });
        this.emit('progress', { fid: m.fid, from: p.id, name: p.name, fname: m.name, size: m.size, done: 0, total: m.chunks, dir: 'in' });
        break;
    }
  }
  async _chunk(p, buf) {
    if (buf.byteLength < 9) return;
    const dv = new DataView(buf), fid = dv.getUint32(0), idx = dv.getUint32(4), f = p.files.get(fid);
    if (!f || idx >= f.meta.chunks || f.parts[idx]) return;
    try { f.parts[idx] = await E2E.decryptBytes(this.key, new Uint8Array(buf, 8)); f.got++; } catch { return; }
    const info = { fid, from: p.id, name: p.name, fname: f.meta.name, size: f.meta.size, done: f.got, total: f.meta.chunks, dir: 'in' };
    this.emit('progress', info);
    if (f.got === f.meta.chunks) {
      p.files.delete(fid);
      const url = URL.createObjectURL(new Blob(f.parts, { type: f.meta.type || 'application/octet-stream' }));
      this.emit('file', Object.assign(info, { url }));
    }
  }
  async sendFile(file, cb) {
    if (file.size === 0) throw new Error('That file is empty.');
    if (file.size > MAX_FILE) throw new Error('Files can be up to 25 MB.');
    const targets = [...this.peers.values()].filter(p => p.open);
    if (!targets.length) throw new Error('Nobody else is connected yet.');
    const fid = crypto.getRandomValues(new Uint32Array(1))[0], chunks = Math.ceil(file.size / CHUNK);
    await this.send({ t: 'file', fid, name: file.name.slice(0, 120), size: file.size, type: file.type, chunks });
    for (let i = 0; i < chunks; i++) {
      const plain = new Uint8Array(await file.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer());
      const ct = await E2E.encryptBytes(this.key, plain);
      const out = new Uint8Array(8 + ct.length), dv = new DataView(out.buffer);
      dv.setUint32(0, fid); dv.setUint32(4, i); out.set(ct, 8);
      for (const p of targets) {
        while (p.dc.readyState === 'open' && p.dc.bufferedAmount > (1 << 20)) await new Promise(r => setTimeout(r, 25));
        if (p.dc.readyState === 'open') p.dc.send(out);
      }
      if (cb) cb(i + 1, chunks);
    }
  }

  /* ----- local media controls ----- */
  _mediaMsg() { return { t: 'media', name: this.name, audio: !!(this.audio && this.audio.enabled), video: !!(this.video && this.video.enabled), sharing: this.sharing }; }
  announce() { return this.send(this._mediaMsg()); }
  toggle(kind) {
    const t = kind === 'audio' ? this.audio : this.camVideo;
    if (!t) return null;
    t.enabled = !t.enabled; this.announce(); return t.enabled;
  }
  _swapVideo(track) {
    this.peers.forEach(p => {
      const t = p.pc.getTransceivers().find(t => t.receiver.track && t.receiver.track.kind === 'video');
      if (t) t.sender.replaceTrack(track);
    });
  }
  async shareScreen() {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true });
    this.screenTrack = s.getVideoTracks()[0]; this.sharing = true; this.video = this.screenTrack;
    this.screenTrack.onended = () => this.stopShare();
    this._swapVideo(this.screenTrack); this.announce(); this.emit('local-video');
  }
  stopShare() {
    if (!this.sharing) return;
    this.screenTrack.stop(); this.sharing = false; this.video = this.camVideo;
    this._swapVideo(this.camVideo); this.announce(); this.emit('local-video');
  }
  leave() {
    this.signal.leave();
    this.peers.forEach(p => { try { p.pc.close(); } catch {} });
    this.peers.clear();
    [this.audio, this.camVideo, this.screenTrack].forEach(t => { if (t) t.stop(); });
  }
}
