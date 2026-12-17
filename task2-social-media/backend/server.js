/* Pebble - Express.js backend.  Run: npm install && npm start  ->  http://localhost:3000
   Database: JSON file backend/data/db.json (users, posts, comments, likes, follows).
   Business rules live in ../frontend/js/core.js (shared with the browser demo mode). */
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const SocialCore = require('../frontend/js/core.js');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SECRET_FILE = path.join(DATA_DIR, '.jwt_secret');
fs.mkdirSync(DATA_DIR, { recursive: true });

let current = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : SocialCore.emptyDb();
const store = {
  load: () => JSON.parse(JSON.stringify(current)),
  save: db => { current = db; fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db, null, 2)); fs.renameSync(DB_FILE + '.tmp', DB_FILE); }
};
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'));
  JWT_SECRET = fs.readFileSync(SECRET_FILE, 'utf8');
}
const core = SocialCore.createCore(store, { hash: pw => bcrypt.hashSync(pw, 10), verify: (pw, h) => bcrypt.compareSync(pw, h) });
if (current.users.length === 0) { core.seedDemo(); console.log('  Created demo accounts: maya@demo.com, jonas@demo.com, priya@demo.com, leo@demo.com (password demo123)'); }

const app = express();
app.use(cors());
app.use(express.json({ limit: '100kb' }));
const sign = u => jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '7d' });
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  try { req.uid = jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', JWT_SECRET).id; next(); }
  catch { res.status(401).json({ error: 'Please log in to continue.' }); }
}
const run = (fn, code = 200) => (req, res) => {
  try { res.status(code).json(fn(req)); }
  catch (e) { if (!e.status) console.error(e); res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong on the server.' }); }
};

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.post('/api/auth/register', run(req => { const user = core.register(req.body); return { token: sign(user), user }; }, 201));
app.post('/api/auth/login', run(req => { const user = core.login(req.body); return { token: sign(user), user }; }));
app.get('/api/auth/me', auth, run(req => ({ user: core.me(req.uid) })));

app.get('/api/feed', auth, run(req => core.feed(req.uid)));
app.get('/api/explore', auth, run(req => core.explore(req.uid)));
app.post('/api/posts', auth, run(req => core.createPost(req.uid, req.body), 201));
app.get('/api/posts/:id', auth, run(req => core.getPost(req.uid, req.params.id)));
app.delete('/api/posts/:id', auth, run(req => core.deletePost(req.uid, req.params.id)));
app.post('/api/posts/:id/like', auth, run(req => core.toggleLike(req.uid, req.params.id)));
app.post('/api/posts/:id/comments', auth, run(req => core.addComment(req.uid, req.params.id, req.body), 201));
app.delete('/api/comments/:id', auth, run(req => core.deleteComment(req.uid, req.params.id)));

app.get('/api/users/search', auth, run(req => core.search(req.uid, req.query.q)));
app.get('/api/users/suggestions', auth, run(req => core.suggestions(req.uid)));
app.put('/api/profile', auth, run(req => core.updateProfile(req.uid, req.body)));
app.get('/api/users/:handle', auth, run(req => core.getProfile(req.uid, req.params.handle)));
app.post('/api/users/:handle/follow', auth, run(req => core.follow(req.uid, req.params.handle)));
app.delete('/api/users/:handle/follow', auth, run(req => core.unfollow(req.uid, req.params.handle)));
app.get('/api/users/:handle/:kind(followers|following)', auth, run(req => core.connections(req.uid, req.params.handle, req.params.kind)));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.listen(PORT, () => console.log(`\n  Pebble is running\n  Open: http://localhost:${PORT}\n`));
