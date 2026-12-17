/* API layer.
   - If the Express server is running, every call goes to it and real-time updates arrive over WebSocket.
   - If you just double-click index.html, it runs the SAME business logic (core.js) on a database kept in
     your browser (localStorage). Open two tabs and log in as different users to see live updates. */
const API = (() => {
  const ORIGIN = location.protocol.startsWith('http') ? location.origin : 'http://localhost:3000';
  const BASE = ORIGIN + '/api';
  const TK = 'tl_token';
  let mode = 'local', core = null;
  const listeners = [], liveListeners = [];
  const dispatch = ev => listeners.forEach(fn => { try { fn(ev); } catch (e) { console.error(e); } });
  const setLive = on => liveListeners.forEach(fn => fn(on));

  /* tokens: per-tab in demo mode (so two tabs can be two users), persistent with a server */
  const tstore = () => mode === 'server' ? localStorage : sessionStorage;
  const getToken = () => tstore().getItem(TK);
  const setToken = t => tstore().setItem(TK, t);
  const clearToken = () => tstore().removeItem(TK);

  /* ---------- local (browser) database ---------- */
  const LKEY = 'tl_local_db', EKEY = 'tl_evt';
  const lstore = {
    load() { try { const d = JSON.parse(localStorage.getItem(LKEY)); if (d && d.users) return d; } catch {} return PMCore.emptyDb(); },
    save(d) { localStorage.setItem(LKEY, JSON.stringify(d)); }
  };
  function hash(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  const emit = ev => { try { localStorage.setItem(EKEY, JSON.stringify(Object.assign({ n: Math.random() }, ev))); } catch {} };
  function initLocal() {
    core = PMCore.createCore(lstore, {
      hash, verify: (pw, h) => hash(pw) === h,
      notifyProject: (projectId, ids, kind) => emit({ t: 'project', projectId, ids, kind }),
      notifyUser: (userId, notification) => emit({ t: 'notification', userId, notification })
    });
    if (!lstore.load().users.length) core.seedDemo();
    window.addEventListener('storage', e => {
      if (e.key === EKEY && e.newValue) { try { dispatch(JSON.parse(e.newValue)); } catch {} }
    });
  }
  function localUid() {
    const m = /^local-(\d+)$/.exec(getToken() || '');
    const id = m && Number(m[1]);
    if (!id || !lstore.load().users.some(u => u.id === id)) { const e = new Error('Please log in to continue.'); e.status = 401; throw e; }
    return id;
  }

  /* ---------- server mode ---------- */
  async function http(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    const t = getToken(); if (t) headers.Authorization = 'Bearer ' + t;
    const r = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = r.status; throw e; }
    return data;
  }
  let ws = null, wsTimer = null, wantWs = false, retry = 0;
  function openWs() {
    const t = getToken(); if (!t) return;
    ws = new WebSocket(ORIGIN.replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(t));
    ws.onopen = () => { retry = 0; setLive(true); };
    ws.onmessage = m => { try { dispatch(JSON.parse(m.data)); } catch {} };
    ws.onclose = () => { setLive(false); if (wantWs) wsTimer = setTimeout(openWs, Math.min(10000, 1000 * 2 ** retry++)); };
    ws.onerror = () => {};
  }

  /* ---------- endpoint table: [method, url, body, local implementation] ---------- */
  const defs = {
    listProjects:  ['GET', () => '/projects', null, (c, u) => c.listProjects(u)],
    createProject: ['POST', () => '/projects', b => b, (c, u, b) => c.createProject(u, b)],
    getProject:    ['GET', id => '/projects/' + id, null, (c, u, id) => c.getProject(u, id)],
    updateProject: ['PUT', id => '/projects/' + id, (id, b) => b, (c, u, id, b) => c.updateProject(u, id, b)],
    deleteProject: ['DELETE', id => '/projects/' + id, null, (c, u, id) => c.deleteProject(u, id)],
    addMember:     ['POST', id => `/projects/${id}/members`, (id, b) => b, (c, u, id, b) => c.addMember(u, id, b)],
    removeMember:  ['DELETE', (id, m) => `/projects/${id}/members/${m}`, null, (c, u, id, m) => c.removeMember(u, id, m)],
    createTask:    ['POST', id => `/projects/${id}/tasks`, (id, b) => b, (c, u, id, b) => c.createTask(u, id, b)],
    getTask:       ['GET', id => '/tasks/' + id, null, (c, u, id) => c.getTaskDetail(u, id)],
    updateTask:    ['PUT', id => '/tasks/' + id, (id, b) => b, (c, u, id, b) => c.updateTask(u, id, b)],
    moveTask:      ['POST', id => `/tasks/${id}/move`, (id, b) => b, (c, u, id, b) => c.moveTask(u, id, b)],
    deleteTask:    ['DELETE', id => '/tasks/' + id, null, (c, u, id) => c.deleteTask(u, id)],
    addComment:    ['POST', id => `/tasks/${id}/comments`, (id, b) => b, (c, u, id, b) => c.addComment(u, id, b)],
    notifications: ['GET', () => '/notifications', null, (c, u) => c.listNotifications(u)],
    markRead:      ['POST', () => '/notifications/read', b => b || {}, (c, u, b) => c.markRead(u, b || {})]
  };
  const api = {
    async detect() {
      try {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 1500);
        const r = await fetch(BASE + '/health', { signal: ctrl.signal }); clearTimeout(t);
        if (r.ok) mode = 'server';
      } catch {}
      if (mode === 'local') initLocal();
      return mode;
    },
    get mode() { return mode; },
    hasToken: () => !!getToken(),
    clearToken,
    onEvent: fn => listeners.push(fn),
    onLive: fn => liveListeners.push(fn),
    connect() {
      if (mode === 'server') { wantWs = true; if (!ws || ws.readyState > 1) openWs(); }
      else setLive(true);
    },
    disconnect() { wantWs = false; clearTimeout(wsTimer); if (ws) { ws.close(); ws = null; } setLive(false); },
    async register(b) {
      const r = mode === 'server' ? await http('POST', '/auth/register', b) : (u => ({ token: 'local-' + u.id, user: u }))(core.register(b));
      setToken(r.token); return r.user;
    },
    async login(b) {
      const r = mode === 'server' ? await http('POST', '/auth/login', b) : (u => ({ token: 'local-' + u.id, user: u }))(core.login(b));
      setToken(r.token); return r.user;
    },
    async me() { return mode === 'server' ? (await http('GET', '/auth/me')).user : core.me(localUid()); }
  };
  Object.entries(defs).forEach(([name, [m, url, body, run]]) => {
    api[name] = async (...a) => mode === 'server' ? http(m, url(...a), body ? body(...a) : undefined) : run(core, localUid(), ...a);
  });
  return api;
})();
