/* API layer.
   - If the Express backend is running, every call goes to it (real database).
   - If you just double-click index.html, it falls back to a browser-based
     database (localStorage) with identical behaviour, so the site always works. */
const API = (() => {
  const BASE = (location.protocol.startsWith('http') ? location.origin : 'http://localhost:3000') + '/api';
  let mode = 'local';
  const TOKEN_KEY = 'pg_token';
  const DB_KEY = 'pg_local_db';

  const round2 = n => Math.round(n * 100) / 100;
  function totals(subtotal) {
    const shipping = subtotal === 0 || subtotal >= 100 ? 0 : 9.99;
    const tax = round2(subtotal * 0.08);
    return { subtotal: round2(subtotal), shipping, tax, total: round2(subtotal + shipping + tax) };
  }

  async function detect() {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1500);
      const r = await fetch(BASE + '/health', { signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) mode = 'server';
    } catch { mode = 'local'; }
    return mode;
  }

  async function http(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = r.status; throw e; }
    return data;
  }

  /* ---------- local (browser) database ---------- */
  function ldb() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(DB_KEY)); } catch {}
    if (!d) d = { users: [], orders: [], nextUserId: 1, nextOrderId: 1001, stock: {} };
    return d;
  }
  const lsave = d => localStorage.setItem(DB_KEY, JSON.stringify(d));
  function hash(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  const fail = (msg, status = 400) => { const e = new Error(msg); e.status = status; throw e; };
  const pub = u => ({ id: u.id, name: u.name, email: u.email });
  const localProducts = () => {
    const d = ldb();
    return window.SEED_PRODUCTS.map(p => ({ ...p, stock: d.stock[p.id] ?? p.stock }));
  };
  function localUser() {
    const t = localStorage.getItem(TOKEN_KEY);
    const u = t && ldb().users.find(u => 'local-' + u.id === t);
    if (!u) fail('Please log in to continue.', 401);
    return u;
  }

  const local = {
    products() { return localProducts(); },
    product(id) {
      const p = localProducts().find(p => p.id === Number(id));
      if (!p) fail('Product not found.', 404);
      return p;
    },
    register({ name, email, password }) {
      name = String(name || '').trim(); email = String(email || '').trim().toLowerCase();
      if (name.length < 2) fail('Please enter your name.');
      if (!/^\S+@\S+\.\S+$/.test(email)) fail('Please enter a valid email address.');
      if (String(password || '').length < 6) fail('Password must be at least 6 characters.');
      const d = ldb();
      if (d.users.some(u => u.email === email)) fail('An account with this email already exists. Try logging in.', 409);
      const u = { id: d.nextUserId++, name, email, passwordHash: hash(password) };
      d.users.push(u); lsave(d);
      return { token: 'local-' + u.id, user: pub(u) };
    },
    login({ email, password }) {
      email = String(email || '').trim().toLowerCase();
      const u = ldb().users.find(u => u.email === email);
      if (!u || u.passwordHash !== hash(String(password || ''))) fail('Email or password is incorrect.', 401);
      return { token: 'local-' + u.id, user: pub(u) };
    },
    me() { return { user: pub(localUser()) }; },
    createOrder({ items, shipping, paymentMethod }) {
      const user = localUser();
      if (!items || !items.length) fail('Your cart is empty.');
      for (const f of ['fullName', 'phone', 'address', 'city', 'zip']) if (!String((shipping || {})[f] || '').trim()) fail('Please complete all shipping fields.');
      if (!['cod', 'card'].includes(paymentMethod)) fail('Please choose a payment method.');
      const d = ldb(); const prods = localProducts(); const lines = [];
      for (const it of items) {
        const p = prods.find(p => p.id === Number(it.id)); const qty = Math.floor(Number(it.qty));
        if (!p || !(qty > 0)) fail('One of the items in your cart is invalid.');
        if (qty > p.stock) fail(`Only ${p.stock} left of "${p.name}". Please reduce the quantity.`, 409);
        lines.push({ productId: p.id, name: p.name, emoji: p.emoji, price: p.price, qty });
      }
      lines.forEach(l => { d.stock[l.productId] = prods.find(p => p.id === l.productId).stock - l.qty; });
      const t = totals(lines.reduce((s, l) => s + l.price * l.qty, 0));
      const order = {
        id: d.nextOrderId++, userId: user.id, items: lines, shipping, paymentMethod,
        status: 'Processing', subtotal: t.subtotal, shippingFee: t.shipping, tax: t.tax, total: t.total,
        createdAt: new Date().toISOString()
      };
      d.orders.push(order); lsave(d);
      return order;
    },
    orders() { const u = localUser(); return ldb().orders.filter(o => o.userId === u.id).sort((a, b) => b.id - a.id); }
  };

  const wrap = fn => async (...a) => fn(...a);
  return {
    detect,
    get mode() { return mode; },
    token: { get: () => localStorage.getItem(TOKEN_KEY), set: t => localStorage.setItem(TOKEN_KEY, t), clear: () => localStorage.removeItem(TOKEN_KEY) },
    totals,
    products: () => mode === 'server' ? http('GET', '/products') : wrap(local.products)(),
    product: id => mode === 'server' ? http('GET', '/products/' + id) : wrap(local.product)(id),
    register: b => mode === 'server' ? http('POST', '/auth/register', b) : wrap(local.register)(b),
    login: b => mode === 'server' ? http('POST', '/auth/login', b) : wrap(local.login)(b),
    me: () => mode === 'server' ? http('GET', '/auth/me') : wrap(local.me)(),
    createOrder: b => mode === 'server' ? http('POST', '/orders', b) : wrap(local.createOrder)(b),
    orders: () => mode === 'server' ? http('GET', '/orders') : wrap(local.orders)()
  };
})();
