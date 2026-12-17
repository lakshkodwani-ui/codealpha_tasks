/* Shared whiteboard. Strokes use coordinates from 0 to 1 so every screen size agrees. */
class Whiteboard {
  constructor(canvas, cb) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.cb = cb;
    this.W = canvas.width = 1280; this.H = canvas.height = 720;
    this.strokes = []; this.byId = new Map(); this.color = '#111827'; this.size = 4; this.erase = false;
    this.cur = null; this.pending = []; this.timer = null;
    this.redraw(); this._bind();
  }
  _pt(e) { const r = this.c.getBoundingClientRect(); return [+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4)]; }
  _bind() {
    const c = this.c;
    c.onpointerdown = e => {
      e.preventDefault(); c.setPointerCapture(e.pointerId);
      const p = this._pt(e), s = { id: E2E.rand(10), color: this.color, size: this.size, erase: this.erase, pts: [p] };
      this.strokes.push(s); this.byId.set(s.id, s); this.cur = s; this.pending = [p]; this._seg(s, 0); this._flushSoon();
    };
    c.onpointermove = e => {
      if (!this.cur) return;
      const p = this._pt(e), s = this.cur, from = s.pts.length - 1;
      s.pts.push(p); this.pending.push(p); this._seg(s, from); this._flushSoon();
    };
    const end = () => { if (this.cur) { this._flush(); this.cur = null; } };
    c.onpointerup = end; c.onpointercancel = end;
  }
  _flushSoon() { if (!this.timer) this.timer = setTimeout(() => this._flush(), 50); }
  _flush() {
    clearTimeout(this.timer); this.timer = null;
    if (!this.cur || !this.pending.length) return;
    const s = this.cur; this.cb.onStroke({ t: 'wb', id: s.id, color: s.color, size: s.size, erase: s.erase, pts: this.pending }); this.pending = [];
  }
  _seg(s, from) {
    const x = this.ctx, w = s.size * (s.erase ? 5 : 1.6);
    x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = s.erase ? '#ffffff' : s.color; x.fillStyle = x.strokeStyle; x.lineWidth = w;
    const P = s.pts;
    if (P.length === 1) { x.beginPath(); x.arc(P[0][0] * this.W, P[0][1] * this.H, w / 2, 0, 7); x.fill(); return; }
    x.beginPath(); x.moveTo(P[from][0] * this.W, P[from][1] * this.H);
    for (let i = from + 1; i < P.length; i++) x.lineTo(P[i][0] * this.W, P[i][1] * this.H);
    x.stroke();
  }
  redraw() { this.ctx.fillStyle = '#fff'; this.ctx.fillRect(0, 0, this.W, this.H); this.strokes.forEach(s => this._seg(s, 0)); }
  remote(m) {
    let s = this.byId.get(m.id);
    if (!s) { s = { id: String(m.id), color: String(m.color), size: Math.min(40, +m.size || 4), erase: !!m.erase, pts: [] }; this.strokes.push(s); this.byId.set(s.id, s); }
    const from = Math.max(0, s.pts.length - 1);
    m.pts.forEach(p => s.pts.push([+p[0], +p[1]]));
    if (s.pts.length) this._seg(s, from);
  }
  clear() { this.strokes = []; this.byId.clear(); this.redraw(); }
  merge(list) {
    list.forEach(s => { if (!this.byId.has(s.id)) { this.strokes.push(s); this.byId.set(s.id, s); } });
    this.redraw();
  }
  batches() {
    const out = []; let cur = [], size = 0;
    this.strokes.forEach(s => { const n = JSON.stringify(s).length; if (size + n > 90000 && cur.length) { out.push(cur); cur = []; size = 0; } cur.push(s); size += n; });
    if (cur.length) out.push(cur);
    return out;
  }
  png() { return this.c.toDataURL('image/png'); }
}
