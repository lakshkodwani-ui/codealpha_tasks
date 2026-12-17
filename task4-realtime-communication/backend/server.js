/* Huddle - Express + Socket.io backend.  Run: npm install && npm start -> http://localhost:3000
   - REST: register / login (bcrypt + JWT), users stored in backend/data/db.json
   - Socket.io: authenticated signaling for WebRTC (offers, answers, ICE candidates, who is in a room)
   The server NEVER sees meeting content: video/audio go peer-to-peer (DTLS-SRTP), and chat, files and
   whiteboard strokes are additionally AES-256-GCM encrypted in the browser with a key that lives only in
   the invite link's secret part (never sent to this server). */
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const MAX_ROOM = 8;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SECRET_FILE = path.join(DATA_DIR, '.jwt_secret');
fs.mkdirSync(DATA_DIR, { recursive: true });

let db = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : { users: [], nextId: 1 };
const save = () => { fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db, null, 2)); fs.renameSync(DB_FILE + '.tmp', DB_FILE); };
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'));
  JWT_SECRET = fs.readFileSync(SECRET_FILE, 'utf8');
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '50kb' }));
const pub = u => ({ id: u.id, name: u.name, email: u.email });
const sign = u => jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '7d' });
const bad = (res, code, msg) => res.status(code).json({ error: msg });

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.post('/api/auth/register', (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 40), email = String(req.body.email || '').trim().toLowerCase(), pw = String(req.body.password || '');
  if (name.length < 2) return bad(res, 400, 'Please enter your name.');
  if (!/^\S+@\S+\.\S+$/.test(email)) return bad(res, 400, 'Please enter a valid email address.');
  if (pw.length < 6) return bad(res, 400, 'Password must be at least 6 characters.');
  if (db.users.some(u => u.email === email)) return bad(res, 409, 'An account with this email already exists. Try logging in.');
  const u = { id: db.nextId++, name, email, passwordHash: bcrypt.hashSync(pw, 10) };
  db.users.push(u); save();
  res.status(201).json({ token: sign(u), user: pub(u) });
});
app.post('/api/auth/login', (req, res) => {
  const u = db.users.find(u => u.email === String(req.body.email || '').trim().toLowerCase());
  if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.passwordHash)) return bad(res, 401, 'Email or password is incorrect.');
  res.json({ token: sign(u), user: pub(u) });
});
app.get('/api/auth/me', (req, res) => {
  try {
    const h = req.headers.authorization || '';
    const u = db.users.find(u => u.id === jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', JWT_SECRET).id);
    if (!u) throw new Error();
    res.json({ user: pub(u) });
  } catch { bad(res, 401, 'Please log in again.'); }
});
app.use('/api', (req, res) => bad(res, 404, 'Not found.'));
app.use(express.static(path.join(__dirname, '..', 'frontend')));

/* ---------- Socket.io signaling ---------- */
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 1e5 });

io.use((socket, next) => {
  try {
    const id = jwt.verify(String(socket.handshake.auth.token || ''), JWT_SECRET).id;
    const u = db.users.find(u => u.id === id);
    if (!u) throw new Error();
    socket.data.user = pub(u);
    next();
  } catch { next(new Error('unauthorized')); }
});

io.on('connection', socket => {
  const leaveRoom = () => {
    const room = socket.data.roomId;
    if (!room) return;
    socket.leave(room);
    socket.to(room).emit('peer-left', { id: socket.id });
    socket.data.roomId = null;
  };
  socket.on('join', async (req, ack) => {
    ack = typeof ack === 'function' ? ack : () => {};
    const roomId = String((req && req.roomId) || '');
    if (!/^[a-z0-9]{6,32}$/.test(roomId)) return ack({ error: 'Invalid meeting code.' });
    leaveRoom();
    const members = await io.in(roomId).fetchSockets();
    if (members.length >= MAX_ROOM) return ack({ error: `This meeting is full (${MAX_ROOM} people maximum).` });
    const name = String((req && req.name) || socket.data.user.name).slice(0, 40);
    socket.data.roomId = roomId; socket.data.name = name;
    const peers = members.map(m => ({ id: m.id, name: m.data.name }));
    socket.join(roomId);
    socket.to(roomId).emit('peer-joined', { id: socket.id, name });
    ack({ peers });
  });
  socket.on('signal', async msg => {
    if (!msg || typeof msg.to !== 'string' || !socket.data.roomId) return;
    const target = io.sockets.sockets.get(msg.to);
    if (target && target.data.roomId === socket.data.roomId) target.emit('signal', { from: socket.id, data: msg.data });
  });
  socket.on('leave', leaveRoom);
  socket.on('disconnect', leaveRoom);
});

server.listen(PORT, () => console.log(`\n  Huddle is running\n  Open: http://localhost:${PORT}\n`));
