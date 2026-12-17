/* Signaling: how browsers find each other and swap WebRTC offers/answers/ICE candidates.
   - ServerSignal: Socket.io through the Express server (works across computers).
   - LocalSignal: demo mode, uses localStorage events so tabs of the same browser can call each other. */
const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load Socket.io from the server.')); document.head.appendChild(s); });

class ServerSignal {
  constructor(origin, token) { this.origin = origin; this.token = token; this.h = {}; }
  on(ev, fn) { this.h[ev] = fn; }
  async connect() {
    await loadScript(this.origin + '/socket.io/socket.io.js');
    this.socket = io(this.origin, { auth: { token: this.token } });
    await new Promise((res, rej) => {
      this.socket.once('connect', res);
      this.socket.once('connect_error', e => rej(new Error(e.message === 'unauthorized' ? 'Please log in again.' : 'Could not reach the meeting server.')));
    });
    ['peer-joined', 'peer-left', 'signal'].forEach(ev => this.socket.on(ev, d => this.h[ev] && this.h[ev](d)));
    this.id = this.socket.id;
  }
  join(roomId, name) {
    return new Promise((res, rej) => this.socket.emit('join', { roomId, name }, r => (r && r.error) ? rej(new Error(r.error)) : res({ id: this.id, peers: r.peers })));
  }
  send(to, data) { this.socket.emit('signal', { to, data }); }
  leave() { if (this.socket) { this.socket.emit('leave'); this.socket.close(); } }
}

class LocalSignal {
  constructor() {
    this.id = 'l' + Math.random().toString(36).slice(2, 12); this.h = {}; this.room = null;
    window.addEventListener('storage', e => this._store(e));
    window.addEventListener('pagehide', () => this.leave());
  }
  on(ev, fn) { this.h[ev] = fn; }
  async connect() {}
  _emit(m) { try { localStorage.setItem('hd_sig', JSON.stringify(Object.assign({ n: Math.random(), from: this.id, room: this.room }, m))); } catch {} }
  join(roomId, name) {
    this.room = roomId; this.name = name; this.found = []; this.collecting = true;
    this._emit({ t: 'join', name });
    return new Promise(res => setTimeout(() => { this.collecting = false; res({ id: this.id, peers: this.found }); }, 600));
  }
  _store(e) {
    if (e.key !== 'hd_sig' || !e.newValue || !this.room) return;
    let m; try { m = JSON.parse(e.newValue); } catch { return; }
    if (m.from === this.id || m.room !== this.room || (m.to && m.to !== this.id)) return;
    if (m.t === 'join') { this.h['peer-joined'] && this.h['peer-joined']({ id: m.from, name: m.name }); this._emit({ t: 'here', to: m.from, name: this.name }); }
    else if (m.t === 'here') { if (this.collecting) this.found.push({ id: m.from, name: m.name }); }
    else if (m.t === 'left') { this.h['peer-left'] && this.h['peer-left']({ id: m.from }); }
    else if (m.t === 'signal') { this.h['signal'] && this.h['signal']({ from: m.from, data: m.data }); }
  }
  send(to, data) { this._emit({ t: 'signal', to, data }); }
  leave() { if (this.room) { this._emit({ t: 'left' }); this.room = null; } }
}
