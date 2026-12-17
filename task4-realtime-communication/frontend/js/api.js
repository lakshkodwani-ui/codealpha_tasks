/* Accounts. With the Express server running, accounts live in its database (bcrypt + JWT).
   Opened straight from disk, accounts are kept in this browser instead (demo mode). */
const API = (() => {
  const ORIGIN = location.protocol.startsWith('http') ? location.origin : 'http://localhost:3000';
  const BASE = ORIGIN + '/api', TK = 'hd_token', UK = 'hd_users';
  let mode = 'local';
  const ts = () => mode === 'server' ? localStorage : sessionStorage; // demo: per tab so two tabs can be two people
  const err = (m, s = 400) => { const e = new Error(m); e.status = s; return e; };
  function hash(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  const users = () => { try { return JSON.parse(localStorage.getItem(UK)) || []; } catch { return []; } };
  const pub = u => ({ id: u.id, name: u.name, email: u.email });
  async function http(method, url, body) {
    const headers = { 'Content-Type': 'application/json' }, t = ts().getItem(TK); if (t) headers.Authorization = 'Bearer ' + t;
    const r = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw err(d.error || 'Something went wrong.', r.status);
    return d;
  }
  return {
    ORIGIN,
    async detect() {
      try { const c = new AbortController(), t = setTimeout(() => c.abort(), 1500); const r = await fetch(BASE + '/health', { signal: c.signal }); clearTimeout(t); if (r.ok) mode = 'server'; } catch {}
      return mode;
    },
    get mode() { return mode; },
    token: () => ts().getItem(TK),
    clear: () => ts().removeItem(TK),
    async register(b) {
      let r;
      if (mode === 'server') r = await http('POST', '/auth/register', b);
      else {
        const name = String(b.name || '').trim().slice(0, 40), email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
        if (name.length < 2) throw err('Please enter your name.');
        if (!/^\S+@\S+\.\S+$/.test(email)) throw err('Please enter a valid email address.');
        if (pw.length < 6) throw err('Password must be at least 6 characters.');
        const all = users();
        if (all.some(u => u.email === email)) throw err('An account with this email already exists. Try logging in.', 409);
        const u = { id: all.length + 1, name, email, passwordHash: hash(pw) };
        all.push(u); localStorage.setItem(UK, JSON.stringify(all));
        r = { token: 'local-' + u.id, user: pub(u) };
      }
      ts().setItem(TK, r.token); return r.user;
    },
    async login(b) {
      let r;
      if (mode === 'server') r = await http('POST', '/auth/login', b);
      else {
        const u = users().find(u => u.email === String(b.email || '').trim().toLowerCase());
        if (!u || u.passwordHash !== hash(String(b.password || ''))) throw err('Email or password is incorrect.', 401);
        r = { token: 'local-' + u.id, user: pub(u) };
      }
      ts().setItem(TK, r.token); return r.user;
    },
    async me() {
      if (mode === 'server') return (await http('GET', '/auth/me')).user;
      const m = /^local-(\d+)$/.exec(ts().getItem(TK) || ''), u = m && users().find(u => u.id === Number(m[1]));
      if (!u) throw err('Please log in again.', 401);
      return pub(u);
    }
  };
})();
