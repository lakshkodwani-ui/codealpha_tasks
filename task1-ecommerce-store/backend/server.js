/* Plainfield Goods - Express.js backend
   Run:  npm install && npm start   ->  http://localhost:3000
   Database: JSON file at backend/data/db.json (products, users, orders) */
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SECRET_FILE = path.join(DATA_DIR, '.jwt_secret');

/* ---------- tiny file database ---------- */
function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    const products = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'products.seed.json'), 'utf8'));
    fs.writeFileSync(DB_FILE, JSON.stringify({ products, users: [], orders: [], nextUserId: 1, nextOrderId: 1001 }, null, 2));
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}
let db = loadDb();
function saveDb() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE); // atomic replace
}

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'));
  JWT_SECRET = fs.readFileSync(SECRET_FILE, 'utf8');
}

/* ---------- helpers ---------- */
const round2 = n => Math.round(n * 100) / 100;
function totals(subtotal) {
  const shipping = subtotal === 0 || subtotal >= 100 ? 0 : 9.99;
  const tax = round2(subtotal * 0.08);
  return { subtotal: round2(subtotal), shipping, tax, total: round2(subtotal + shipping + tax) };
}
const publicUser = u => ({ id: u.id, name: u.name, email: u.email });
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return bad(res, 'Please log in to continue.', 401);
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.users.find(u => u.id === payload.id);
    if (!user) return bad(res, 'Account not found. Please log in again.', 401);
    req.user = user;
    next();
  } catch {
    bad(res, 'Your session expired. Please log in again.', 401);
  }
}

/* ---------- app ---------- */
const app = express();
app.use(cors());
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, mode: 'server' }));

/* Products */
app.get('/api/products', (req, res) => {
  const { search = '', category = '', sort = '' } = req.query;
  let list = db.products.slice();
  if (category && category !== 'All') list = list.filter(p => p.category === category);
  if (search) {
    const q = String(search).toLowerCase();
    list = list.filter(p => (p.name + ' ' + p.description + ' ' + p.category).toLowerCase().includes(q));
  }
  if (sort === 'price-asc') list.sort((a, b) => a.price - b.price);
  if (sort === 'price-desc') list.sort((a, b) => b.price - a.price);
  if (sort === 'rating') list.sort((a, b) => b.rating - a.rating);
  res.json(list);
});

app.get('/api/products/:id', (req, res) => {
  const p = db.products.find(p => p.id === Number(req.params.id));
  if (!p) return bad(res, 'Product not found.', 404);
  res.json(p);
});

/* Auth */
app.post('/api/auth/register', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (name.length < 2) return bad(res, 'Please enter your name.');
  if (!/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'Please enter a valid email address.');
  if (password.length < 6) return bad(res, 'Password must be at least 6 characters.');
  if (db.users.some(u => u.email === email)) return bad(res, 'An account with this email already exists. Try logging in.', 409);
  const user = { id: db.nextUserId++, name, email, passwordHash: bcrypt.hashSync(password, 10), createdAt: new Date().toISOString() };
  db.users.push(user);
  saveDb();
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });
  res.status(201).json({ token, user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.users.find(u => u.email === email);
  if (!user || !bcrypt.compareSync(password, user.passwordHash)) return bad(res, 'Email or password is incorrect.', 401);
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: publicUser(user) });
});

app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

/* Orders */
app.post('/api/orders', auth, (req, res) => {
  const { items, shipping, paymentMethod } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) return bad(res, 'Your cart is empty.');
  const s = shipping || {};
  for (const f of ['fullName', 'phone', 'address', 'city', 'zip']) {
    if (!String(s[f] || '').trim()) return bad(res, 'Please complete all shipping fields.');
  }
  if (!['cod', 'card'].includes(paymentMethod)) return bad(res, 'Please choose a payment method.');

  const lines = [];
  for (const it of items) {
    const p = db.products.find(p => p.id === Number(it.id));
    const qty = Math.floor(Number(it.qty));
    if (!p || !(qty > 0)) return bad(res, 'One of the items in your cart is invalid.');
    if (qty > p.stock) return bad(res, `Only ${p.stock} left of "${p.name}". Please reduce the quantity.`, 409);
    lines.push({ productId: p.id, name: p.name, emoji: p.emoji, price: p.price, qty });
  }
  // prices always come from the database, never from the browser
  lines.forEach(l => { db.products.find(p => p.id === l.productId).stock -= l.qty; });
  const t = totals(lines.reduce((sum, l) => sum + l.price * l.qty, 0));
  const order = {
    id: db.nextOrderId++,
    userId: req.user.id,
    items: lines,
    shipping: Object.fromEntries(['fullName', 'phone', 'address', 'city', 'zip'].map(k => [k, String(s[k]).trim()])),
    paymentMethod,
    status: 'Processing',
    subtotal: t.subtotal, shippingFee: t.shipping, tax: t.tax, total: t.total,
    createdAt: new Date().toISOString()
  };
  db.orders.push(order);
  saveDb();
  res.status(201).json(order);
});

app.get('/api/orders', auth, (req, res) => {
  res.json(db.orders.filter(o => o.userId === req.user.id).sort((a, b) => b.id - a.id));
});

app.use('/api', (req, res) => bad(res, 'Not found.', 404));

/* Serve the frontend too, so http://localhost:3000 works */
app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.listen(PORT, () => {
  console.log(`\n  Plainfield Goods is running\n  Open: http://localhost:${PORT}\n`);
});
