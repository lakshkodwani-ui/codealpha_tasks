/* API layer: uses the Express server when it is running, otherwise runs the same core.js
   on a database kept in this browser (localStorage), so index.html always works. */
const API = (() => {
  const ORIGIN = location.protocol.startsWith('http') ? location.origin : 'http://localhost:3000';
  const BASE = ORIGIN + '/api', TK = 'pb_token', LKEY = 'pb_local_db';
  let mode = 'local', core = null;
  const tstore = () => mode === 'server' ? localStorage : sessionStorage; // demo mode: per tab, so two tabs can be two users
  const getToken = () => tstore().getItem(TK), setToken = t => tstore().setItem(TK, t), clearToken = () => tstore().removeItem(TK);
  const lstore = {
    load() { try { const d = JSON.parse(localStorage.getItem(LKEY)); if (d && d.users) return d; } catch {} return SocialCore.emptyDb(); },
    save(d) { localStorage.setItem(LKEY, JSON.stringify(d)); }
  };
  function hash(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  function localUid() {
    const m = /^local-(\d+)$/.exec(getToken() || ''), id = m && Number(m[1]);
    if (!id || !lstore.load().users.some(u => u.id === id)) { const e = new Error('Please log in to continue.'); e.status = 401; throw e; }
    return id;
  }
  async function http(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    const t = getToken(); if (t) headers.Authorization = 'Bearer ' + t;
    const r = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = r.status; throw e; }
    return data;
  }
  const q = encodeURIComponent;
  const defs = {
    feed:        ['GET', () => '/feed', null, (c, u) => c.feed(u)],
    explore:     ['GET', () => '/explore', null, (c, u) => c.explore(u)],
    createPost:  ['POST', () => '/posts', b => b, (c, u, b) => c.createPost(u, b)],
    getPost:     ['GET', id => '/posts/' + id, null, (c, u, id) => c.getPost(u, id)],
    deletePost:  ['DELETE', id => '/posts/' + id, null, (c, u, id) => c.deletePost(u, id)],
    toggleLike:  ['POST', id => `/posts/${id}/like`, () => ({}), (c, u, id) => c.toggleLike(u, id)],
    addComment:  ['POST', id => `/posts/${id}/comments`, (id, b) => b, (c, u, id, b) => c.addComment(u, id, b)],
    deleteComment: ['DELETE', id => '/comments/' + id, null, (c, u, id) => c.deleteComment(u, id)],
    getProfile:  ['GET', h => '/users/' + q(h), null, (c, u, h) => c.getProfile(u, h)],
    updateProfile: ['PUT', () => '/profile', b => b, (c, u, b) => c.updateProfile(u, b)],
    follow:      ['POST', h => `/users/${q(h)}/follow`, () => ({}), (c, u, h) => c.follow(u, h)],
    unfollow:    ['DELETE', h => `/users/${q(h)}/follow`, null, (c, u, h) => c.unfollow(u, h)],
    connections: ['GET', (h, k) => `/users/${q(h)}/${k}`, null, (c, u, h, k) => c.connections(u, h, k)],
    search:      ['GET', s => '/users/search?q=' + q(s), null, (c, u, s) => c.search(u, s)],
    suggestions: ['GET', () => '/users/suggestions', null, (c, u) => c.suggestions(u)]
  };
  const api = {
    async detect() {
      try { const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 1500); const r = await fetch(BASE + '/health', { signal: ctrl.signal }); clearTimeout(t); if (r.ok) mode = 'server'; } catch {}
      if (mode === 'local') { core = SocialCore.createCore(lstore, { hash, verify: (pw, h) => hash(pw) === h }); if (!lstore.load().users.length) core.seedDemo(); }
      return mode;
    },
    get mode() { return mode; },
    hasToken: () => !!getToken(), clearToken,
    async register(b) { const r = mode === 'server' ? await http('POST', '/auth/register', b) : (u => ({ token: 'local-' + u.id, user: u }))(core.register(b)); setToken(r.token); return r.user; },
    async login(b) { const r = mode === 'server' ? await http('POST', '/auth/login', b) : (u => ({ token: 'local-' + u.id, user: u }))(core.login(b)); setToken(r.token); return r.user; },
    async me() { return mode === 'server' ? (await http('GET', '/auth/me')).user : core.me(localUid()); }
  };
  Object.entries(defs).forEach(([name, [m, url, body, run]]) => {
    api[name] = async (...a) => mode === 'server' ? http(m, url(...a), body ? body(...a) : undefined) : run(core, localUid(), ...a);
  });
  return api;
})();
