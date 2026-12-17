/* Tasklane - Express.js + WebSocket backend
   Run:  npm install && npm start   ->  http://localhost:3000
   Database: JSON file at backend/data/db.json (users, projects, tasks, comments, notifications)
   Business rules live in ../frontend/js/core.js (shared with the browser demo mode). */
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const PMCore = require('../frontend/js/core.js');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SECRET_FILE = path.join(DATA_DIR, '.jwt_secret');
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------- storage ---------- */
let current = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : PMCore.emptyDb();
function persist() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(current, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
const store = {
  load: () => JSON.parse(JSON.stringify(current)), // a copy, so a failed request never half-changes data
  save: db => { current = db; persist(); }
};

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'));
  JWT_SECRET = fs.readFileSync(SECRET_FILE, 'utf8');
}

/* ---------- real-time (WebSocket) ---------- */
const sockets = new Map(); // userId -> Set<ws>
function sendTo(userId, payload) {
  const set = sockets.get(userId);
  if (!set) return;
  const msg = JSON.stringify(payload);
  set.forEach(ws => { if (ws.readyState === 1) ws.send(msg); });
}

const core = PMCore.createCore(store, {
  hash: pw => bcrypt.hashSync(pw, 10),
  verify: (pw, h) => bcrypt.compareSync(pw, h),
  notifyProject: (projectId, memberIds, kind) => memberIds.forEach(id => sendTo(id, { t: 'project', projectId, ids: memberIds, kind })),
  notifyUser: (userId, notification) => sendTo(userId, { t: 'notification', userId, notification })
});

if (current.users.length === 0) {
  core.seedDemo();
  console.log('  Created demo accounts: alex@demo.com / demo123 and sam@demo.com / demo123');
}

/* ---------- HTTP API ---------- */
const app = express();
app.use(cors());
app.use(express.json({ limit: '100kb' }));

const sign = u => jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '7d' });
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  try {
    req.uid = jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', JWT_SECRET).id;
    next();
  } catch { res.status(401).json({ error: 'Please log in to continue.' }); }
}
const run = (fn, code = 200) => (req, res) => {
  try { res.status(code).json(fn(req)); }
  catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong on the server.' });
  }
};

app.get('/api/health', (req, res) => res.json({ ok: true, mode: 'server' }));
app.post('/api/auth/register', run(req => { const user = core.register(req.body); return { token: sign(user), user }; }, 201));
app.post('/api/auth/login', run(req => { const user = core.login(req.body); return { token: sign(user), user }; }));
app.get('/api/auth/me', auth, run(req => ({ user: core.me(req.uid) })));

app.get('/api/projects', auth, run(req => core.listProjects(req.uid)));
app.post('/api/projects', auth, run(req => core.createProject(req.uid, req.body), 201));
app.get('/api/projects/:id', auth, run(req => core.getProject(req.uid, req.params.id)));
app.put('/api/projects/:id', auth, run(req => core.updateProject(req.uid, req.params.id, req.body)));
app.delete('/api/projects/:id', auth, run(req => core.deleteProject(req.uid, req.params.id)));
app.post('/api/projects/:id/members', auth, run(req => core.addMember(req.uid, req.params.id, req.body), 201));
app.delete('/api/projects/:id/members/:userId', auth, run(req => core.removeMember(req.uid, req.params.id, req.params.userId)));
app.post('/api/projects/:id/tasks', auth, run(req => core.createTask(req.uid, req.params.id, req.body), 201));

app.get('/api/tasks/:id', auth, run(req => core.getTaskDetail(req.uid, req.params.id)));
app.put('/api/tasks/:id', auth, run(req => core.updateTask(req.uid, req.params.id, req.body)));
app.post('/api/tasks/:id/move', auth, run(req => core.moveTask(req.uid, req.params.id, req.body)));
app.delete('/api/tasks/:id', auth, run(req => core.deleteTask(req.uid, req.params.id)));
app.post('/api/tasks/:id/comments', auth, run(req => core.addComment(req.uid, req.params.id, req.body), 201));

app.get('/api/notifications', auth, run(req => core.listNotifications(req.uid)));
app.post('/api/notifications/read', auth, run(req => core.markRead(req.uid, req.body || {})));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, '..', 'frontend')));

/* ---------- WebSocket server ---------- */
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws, req) => {
  let uid;
  try {
    const token = new URL(req.url, 'http://x').searchParams.get('token');
    uid = jwt.verify(token, JWT_SECRET).id;
  } catch { ws.close(4001, 'unauthorized'); return; }
  if (!sockets.has(uid)) sockets.set(uid, new Set());
  sockets.get(uid).add(ws);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('close', () => { const s = sockets.get(uid); if (s) { s.delete(ws); if (!s.size) sockets.delete(uid); } });
  ws.on('error', () => {});
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); }), 30000).unref();

server.listen(PORT, () => console.log(`\n  Tasklane is running\n  Open: http://localhost:${PORT}\n`));
