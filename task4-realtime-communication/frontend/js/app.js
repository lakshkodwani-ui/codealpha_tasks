/* Huddle - UI */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = n => String(n || '?').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const go = h => { location.hash = h; };
const state = { user: null, redirect: null, call: null, room: null, tiles: new Map(), board: null, unread: 0, tab: 'chat', joining: false };
const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const timeStr = ts => new Date(ts || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function toast(msg, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; $('#toasts').appendChild(t); setTimeout(() => t.remove(), 4000); }

function renderNav() {
  const nav = $('#nav'); const u = state.user;
  nav.innerHTML = u ? `<span class="chip">${esc(u.name)}</span><button id="logoutBtn">Log out</button>` : '';
  const b = $('#logoutBtn'); if (b) b.onclick = () => { leaveCall(); API.clear(); state.user = null; renderNav(); go('#/login'); };
}

/* ---------- auth ---------- */
function viewAuth(kind) {
  const reg = kind === 'register';
  $('#app').innerHTML = `<section class="card auth"><h1>${reg ? 'Create your account' : 'Log in to Huddle'}</h1><div id="err"></div>
    <form id="af" novalidate>${reg ? '<label>Full name<input id="name" autocomplete="name" autofocus></label>' : ''}
      <label>Email<input id="email" type="email" autocomplete="email" ${reg ? '' : 'autofocus'}></label>
      <label>Password${reg ? ' (6+ characters)' : ''}<input id="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      <button class="btn block" type="submit">${reg ? 'Create account' : 'Log in'}</button></form>
    <p class="muted">${reg ? 'Already have an account? <a href="#/login"><u>Log in</u></a>' : 'New here? <a href="#/register"><u>Create an account</u></a>'}</p></section>`;
  $('#af').onsubmit = async e => {
    e.preventDefault();
    try {
      const b = { email: $('#email').value, password: $('#password').value }; if (reg) b.name = $('#name').value;
      state.user = await (reg ? API.register(b) : API.login(b));
      renderNav(); const to = state.redirect || '#/'; state.redirect = null; go(to); if (location.hash === to) route();
    } catch (err) { $('#err').innerHTML = `<div class="error" role="alert">${esc(err.message)}</div>`; }
  };
}

/* ---------- lobby ---------- */
function parseInvite(text) {
  const last = String(text || '').trim().split(/[\/#\s]/).filter(Boolean).pop() || '';
  const m = /^([a-z0-9]{6,32})\.([A-Za-z0-9]{12,48})$/.exec(last);
  return m ? { roomId: m[1], secret: m[2], invite: last } : null;
}
function viewLobby() {
  const secure = E2E.available();
  $('#app').innerHTML = `<div class="page lobby"><div class="hero"><h1>Meet face to face. Keep it private.</h1>
    <p>Multi-person video, screen sharing, chat, file sharing and a shared whiteboard. Everything is encrypted on your device.</p></div>
    ${secure ? '' : '<div class="error">This page is not in a secure context, so encryption is unavailable. Open it at http://localhost:3000 (run the backend) or in a recent Chrome, Edge or Firefox.</div>'}
    <div class="two"><div class="card"><h2>Start a meeting</h2><p class="muted">Creates a private invite link with its own encryption key.</p><button class="btn" id="newMeet" ${secure ? '' : 'disabled'}>New meeting</button></div>
      <div class="card"><h2>Join a meeting</h2><form class="joinrow" id="joinForm"><input id="code" placeholder="Paste invite link or code" aria-label="Invite link or code"><button class="btn" type="submit" ${secure ? '' : 'disabled'}>Join</button></form><div id="jerr"></div></div></div>
    <div class="notice">${API.mode === 'server' ? 'Connected to the Huddle server. Meetings work between different computers.' : 'Demo mode: the server is not running, so meetings work between tabs of this browser. Run the backend to call across computers.'}</div>
    <div class="feat"><div><b>HD video, up to 8 people</b>WebRTC peer-to-peer</div><div><b>Screen sharing</b>Present any window or tab</div><div><b>Encrypted chat and files</b>AES-256-GCM, key never leaves your devices</div><div><b>Whiteboard</b>Draw together in real time</div></div></div>`;
  $('#newMeet').onclick = () => go('#/room/' + E2E.rand(10) + '.' + E2E.rand(20, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'));
  $('#joinForm').onsubmit = e => {
    e.preventDefault(); const p = parseInvite($('#code').value);
    if (!p) { $('#jerr').innerHTML = '<div class="error" style="margin-top:10px" role="alert">That does not look like a full invite. Paste the whole link or code you were sent.</div>'; return; }
    go('#/room/' + p.invite);
  };
}

/* ---------- media ---------- */
async function getMedia() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return { stream: null, note: 'This browser cannot access a camera or microphone. You can still watch and chat.' };
  try { return { stream: await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 640 }, height: { ideal: 360 } } }) }; }
  catch {
    try { return { stream: await navigator.mediaDevices.getUserMedia({ audio: true }), note: 'Camera unavailable. You will join with audio only.' }; }
    catch { return { stream: null, note: 'No camera or microphone access. You can still watch, chat, share files and use the whiteboard.' }; }
  }
}

/* ---------- pre-join ---------- */
async function viewRoom(invite) {
  const inv = parseInvite(invite);
  if (!inv) { toast('That meeting link is not valid.', true); go('#/'); return; }
  if (!E2E.available()) { toast('Encryption is unavailable in this context. Open the app at http://localhost:3000.', true); go('#/'); return; }
  state.room = inv; state.joining = false;
  const fp = await E2E.fingerprint(inv.secret, inv.roomId);
  $('#app').innerHTML = `<div class="page"><div class="pre"><div><div class="preview" id="preview"><video id="pv" autoplay playsinline muted></video><div class="off"><span class="av">${esc(initials(state.user.name))}</span></div></div>
      <div class="pre-actions"><button class="cbtn" id="pMic" aria-pressed="true"><span class="i">🎤</span>Mic on</button><button class="cbtn" id="pCam" aria-pressed="true"><span class="i">📷</span>Camera on</button></div></div>
    <div><h1>Ready to join?</h1><p class="muted">You will join as <b>${esc(state.user.name)}</b>.</p><div id="mediaNote"></div>
      <p class="small muted">🔒 Encryption key ID <b>${fp}</b>. Everyone in this meeting should see the same ID.</p>
      <div style="display:flex;gap:8px;margin-top:14px"><button class="btn" id="joinNow" disabled>Join now</button><button class="btn ghost" id="backBtn">Back</button></div></div></div></div>`;
  const media = await getMedia();
  if (state.room !== inv) { if (media.stream) media.stream.getTracks().forEach(t => t.stop()); return; }
  const stream = media.stream;
  if (media.note) $('#mediaNote').innerHTML = `<div class="notice" style="margin-bottom:12px">${esc(media.note)}</div>`;
  const a = stream && stream.getAudioTracks()[0], v = stream && stream.getVideoTracks()[0];
  if (v) $('#pv').srcObject = new MediaStream([v]); else $('#preview').classList.add('novideo');
  const syncBtns = () => {
    const mic = $('#pMic'), cam = $('#pCam');
    mic.disabled = !a; cam.disabled = !v;
    mic.setAttribute('aria-pressed', !!(a && a.enabled)); mic.innerHTML = `<span class="i">${a && a.enabled ? '🎤' : '🔇'}</span>${a && a.enabled ? 'Mic on' : 'Mic off'}`;
    cam.setAttribute('aria-pressed', !!(v && v.enabled)); cam.innerHTML = `<span class="i">${v && v.enabled ? '📷' : '🚫'}</span>${v && v.enabled ? 'Camera on' : 'Camera off'}`;
    $('#preview').classList.toggle('novideo', !(v && v.enabled));
  };
  syncBtns();
  $('#pMic').onclick = () => { if (a) { a.enabled = !a.enabled; syncBtns(); } };
  $('#pCam').onclick = () => { if (v) { v.enabled = !v.enabled; syncBtns(); } };
  $('#backBtn').onclick = () => { if (stream) stream.getTracks().forEach(t => t.stop()); go('#/'); };
  const jb = $('#joinNow'); jb.disabled = false;
  jb.onclick = async () => {
    if (state.joining) return; state.joining = true; jb.disabled = true; jb.textContent = 'Joining…';
    try { await startCall(inv, stream, fp); }
    catch (e) { toast(e.message || 'Could not join the meeting.', true); state.joining = false; jb.disabled = false; jb.textContent = 'Join now'; }
  };
}

/* ---------- the call ---------- */
async function startCall(inv, stream, fp) {
  const key = await E2E.deriveKey(inv.secret, inv.roomId);
  let signal;
  if (API.mode === 'server') { signal = new ServerSignal(API.ORIGIN, API.token()); await signal.connect(); } else signal = new LocalSignal();
  const call = new Call({ signal, roomId: inv.roomId, name: state.user.name, key });
  state.call = call; state.tiles = new Map(); state.unread = 0; state.tab = 'chat';
  buildRoom(inv, fp);
  call.on('peer', (id, name) => { addTile(id, name, false); renderPeople(); })
    .on('stream', (id, s) => { const t = state.tiles.get(id); if (t) { t.el.querySelector('video').srcObject = s; } })
    .on('ready', id => { const p = call.peers.get(id); if (p) { toast(p.name + ' joined'); renderPeople(); } })
    .on('peer-left', (id, name) => { removeTile(id); toast(name + ' left'); renderPeople(); })
    .on('media', (id, m) => { const t = state.tiles.get(id); if (t) { t.name = m.name || t.name; setTile(id, m); } renderPeople(); })
    .on('state', (id, s) => { const t = state.tiles.get(id); if (t) t.el.querySelector('.status').classList.toggle('on', s === 'failed'); if (s === 'failed') toast('Connection problem with a participant. They may be behind a strict firewall.', true); })
    .on('chat', m => addChat(m, false))
    .on('progress', info => fileEntry(info))
    .on('file', info => fileEntry(info, true))
    .on('wb', m => { state.board.remote(m); boardActivity(); })
    .on('wb-clear', () => { state.board.clear(); boardActivity(); })
    .on('wb-req', async id => { for (const b of state.board.batches()) await call.send({ t: 'wb-sync', strokes: b }, id); })
    .on('wb-sync', m => { state.board.merge(m.strokes || []); if (m.strokes && m.strokes.length) boardActivity(); })
    .on('local-video', () => { updateLocalTile(); syncControls(); })
    .on('decrypt-fail', () => toast('Could not decrypt a message. Make sure everyone used the full invite link.', true));
  addTile('me', state.user.name + ' (you)', true);
  await call.join(stream);
  updateLocalTile(); setTile('me', call._mediaMsg()); syncControls(); renderPeople();
}
function leaveCall() {
  if (state.call) { try { state.call.leave(); } catch {} state.call = null; }
  state.tiles = new Map(); state.board = null; state.room = null;
  $('#lock').hidden = true; document.body.classList.remove('in-room');
}

function buildRoom(inv, fp) {
  $('#lock').hidden = false; $('#lock').textContent = '🔒 End-to-end encrypted · key ID ' + fp;
  $('#app').innerHTML = `<div class="room" id="roomEl"><div class="stage" id="stage"><div class="grid" id="grid"></div>
      <section class="board" id="board" hidden aria-label="Whiteboard"><div class="tools" id="tools">
        ${['#111827', '#e5484d', '#f59e0b', '#3ecf8e', '#4f8cff', '#a855f7'].map((c, i) => `<button class="sw" data-color="${c}" style="background:${c}" aria-label="Pen colour ${c}" aria-pressed="${i === 0}"></button>`).join('')}
        <button class="btn ghost small" id="eraser" aria-pressed="false">Eraser</button>
        <label style="margin:0;display:flex;align-items:center;gap:6px" class="small">Size <input type="range" id="penSize" min="2" max="16" value="4" style="width:90px"></label>
        <span class="sp"></span><button class="btn ghost small" id="wbSave">Save PNG</button><button class="btn ghost small" id="wbClear">Clear all</button></div>
        <div class="canvaswrap"><canvas id="wb" aria-label="Shared whiteboard canvas"></canvas></div></section></div>
    <aside class="panel" id="panel" hidden><div class="tabs" role="tablist">
        <button role="tab" data-tab="chat" aria-selected="true">Chat</button><button role="tab" data-tab="files" aria-selected="false">Files</button><button role="tab" data-tab="people" aria-selected="false">People</button></div>
      <div class="pane" id="pane-chat"><div class="msgs" id="msgs" aria-live="polite"><p class="muted small">Messages are end-to-end encrypted. Nobody outside this meeting, including the server, can read them.</p></div>
        <form class="chatform" id="chatForm"><input id="chatIn" placeholder="Message everyone" maxlength="1000" autocomplete="off" aria-label="Message"><button class="btn" type="submit">Send</button></form></div>
      <div class="pane" id="pane-files" hidden><button class="btn" id="pickFile">Share a file (up to 25 MB)</button><input type="file" id="fileIn" hidden>
        <p class="muted small">Files go directly to the others, encrypted in chunks.</p><div id="files"></div></div>
      <div class="pane" id="pane-people" hidden><div id="people"></div></div></aside>
    <div class="controls" role="toolbar" aria-label="Meeting controls">
      <button class="cbtn" id="cMic" aria-pressed="true"><span class="i">🎤</span>Mute</button>
      <button class="cbtn" id="cCam" aria-pressed="true"><span class="i">📷</span>Camera</button>
      <button class="cbtn" id="cShare" aria-pressed="false"><span class="i">🖥️</span>Share screen</button>
      <button class="cbtn" id="cBoard" aria-pressed="false"><span class="i">✏️</span>Whiteboard<span class="badge" id="bBadge" hidden>!</span></button>
      <button class="cbtn" id="cChat" aria-pressed="false"><span class="i">💬</span>Chat<span class="badge" id="cBadge" hidden>0</span></button>
      <button class="cbtn" id="cInvite"><span class="i">🔗</span>Invite</button>
      <button class="cbtn leave" id="cLeave"><span class="i">📞</span>Leave</button></div></div>`;
  document.body.classList.add('in-room');
  const call = state.call;
  state.board = new Whiteboard($('#wb'), { onStroke: m => call.send(m) });
  const fit = () => { const w = $('.canvaswrap'), c = $('#wb'); if (!w || !w.clientWidth) return; const aw = w.clientWidth - 20, ah = w.clientHeight - 20; if (aw < 50 || ah < 50) return; const wide = aw / ah > 16 / 9; c.style.width = Math.floor(wide ? ah * 16 / 9 : aw) + 'px'; c.style.height = Math.floor(wide ? ah : aw * 9 / 16) + 'px'; };
  new ResizeObserver(fit).observe($('.canvaswrap'));
  /* controls */
  $('#cMic').onclick = () => { if (call.toggle('audio') === null) return; syncControls(); setTile('me', call._mediaMsg()); };
  $('#cCam').onclick = () => { if (call.toggle('video') === null) return; syncControls(); setTile('me', call._mediaMsg()); };
  $('#cShare').onclick = async () => {
    try { if (call.sharing) call.stopShare(); else await call.shareScreen(); }
    catch (e) { if (e && e.name !== 'NotAllowedError') toast('Screen sharing is not available here.', true); }
    setTile('me', call._mediaMsg()); syncControls();
  };
  $('#cBoard').onclick = () => { const b = $('#board'); b.hidden = !b.hidden; $('#roomEl').classList.toggle('with-board', !b.hidden); $('#stage').classList.toggle('with-board', !b.hidden); $('#cBoard').setAttribute('aria-pressed', !b.hidden); $('#bBadge').hidden = true; };
  $('#cChat').onclick = () => { const p = $('#panel'); p.hidden = !p.hidden; $('#cChat').setAttribute('aria-pressed', !p.hidden); if (!p.hidden) { showTab(state.tab); if (state.tab === 'chat') { state.unread = 0; updateBadge(); $('#chatIn').focus(); } } };
  $('#cInvite').onclick = async () => {
    const link = location.href.split('#')[0] + '#/room/' + inv.invite;
    try { await navigator.clipboard.writeText(link); toast('Invite link copied. It contains the encryption key, so share it only with people you trust.'); }
    catch { prompt('Copy this invite link:', link); }
  };
  $('#cLeave').onclick = () => { leaveCall(); go('#/'); };
  /* panel */
  $$('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  $('#chatForm').onsubmit = async e => {
    e.preventDefault(); const text = $('#chatIn').value.trim(); if (!text) return; $('#chatIn').value = '';
    const m = { name: 'You', text, ts: Date.now() }; addChat(m, true); await call.send({ t: 'chat', text, ts: m.ts });
  };
  $('#pickFile').onclick = () => $('#fileIn').click();
  $('#fileIn').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const info = { fid: 'out' + Date.now(), fname: f.name, size: f.size, done: 0, total: 1, dir: 'out' };
    try { fileEntry(info); await call.sendFile(f, (d, t) => fileEntry(Object.assign(info, { done: d, total: t }))); fileEntry(Object.assign(info, { done: info.total }), true); }
    catch (err) { toast(err.message, true); const el = $('#f-' + info.fid); if (el) el.remove(); }
  };
  /* whiteboard tools */
  $$('.sw').forEach(b => b.onclick = () => { state.board.color = b.dataset.color; state.board.erase = false; $$('.sw').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#eraser').setAttribute('aria-pressed', 'false'); });
  $('#eraser').onclick = e => { state.board.erase = !state.board.erase; e.target.setAttribute('aria-pressed', state.board.erase); };
  $('#penSize').oninput = e => { state.board.size = +e.target.value; };
  $('#wbClear').onclick = () => { if (!confirm('Clear the whiteboard for everyone?')) return; state.board.clear(); call.send({ t: 'wb-clear' }); };
  $('#wbSave').onclick = () => { const a = document.createElement('a'); a.href = state.board.png(); a.download = 'whiteboard.png'; a.click(); };
}
function showTab(tab) {
  state.tab = tab;
  $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
  ['chat', 'files', 'people'].forEach(t => { $('#pane-' + t).hidden = t !== tab; });
  if (tab === 'chat') { state.unread = 0; updateBadge(); }
}
function updateBadge() { const b = $('#cBadge'); if (!b) return; b.hidden = !state.unread; b.textContent = state.unread > 9 ? '9+' : state.unread; }
function boardActivity() { if ($('#board') && $('#board').hidden) $('#bBadge').hidden = false; }
function syncControls() {
  const c = state.call; if (!c || !$('#cMic')) return;
  const mic = $('#cMic'), cam = $('#cCam'), sh = $('#cShare');
  const aOn = !!(c.audio && c.audio.enabled), vOn = !!(c.camVideo && c.camVideo.enabled);
  mic.disabled = !c.audio; cam.disabled = !c.camVideo;
  mic.classList.toggle('off', !!c.audio && !aOn); mic.setAttribute('aria-pressed', aOn); mic.innerHTML = `<span class="i">${aOn ? '🎤' : '🔇'}</span>${aOn ? 'Mute' : 'Unmute'}`;
  cam.classList.toggle('off', !!c.camVideo && !vOn); cam.setAttribute('aria-pressed', vOn); cam.innerHTML = `<span class="i">${vOn ? '📷' : '🚫'}</span>${vOn ? 'Camera' : 'Camera off'}`;
  sh.setAttribute('aria-pressed', c.sharing); sh.innerHTML = `<span class="i">🖥️</span>${c.sharing ? 'Stop sharing' : 'Share screen'}`;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) sh.disabled = true;
}

/* ---------- tiles / people ---------- */
function addTile(id, name, local) {
  if (state.tiles.has(id)) { state.tiles.get(id).name = name; setTile(id, state.tiles.get(id).media || {}); return; }
  const el = document.createElement('div'); el.className = 'tile' + (local ? ' local' : ''); el.dataset.id = id;
  el.innerHTML = `<video autoplay playsinline ${local ? 'muted' : ''}></video><div class="off"><span class="av"></span></div><div class="label"><span class="nm"></span><span class="mic"></span></div><div class="status">Connection problem</div>`;
  $('#grid').appendChild(el);
  state.tiles.set(id, { el, name, media: null, local });
  setTile(id, { audio: true, video: false, sharing: false });
}
function removeTile(id) { const t = state.tiles.get(id); if (t) { t.el.remove(); state.tiles.delete(id); layout(); } }
function setTile(id, m) {
  const t = state.tiles.get(id); if (!t) return; t.media = m;
  t.el.classList.toggle('novideo', !m.video); t.el.classList.toggle('spot', !!m.sharing); t.el.classList.toggle('sharing', !!m.sharing);
  t.el.querySelector('.av').textContent = initials(t.name);
  t.el.querySelector('.nm').textContent = t.name + (m.sharing ? ' · presenting' : '');
  t.el.querySelector('.mic').textContent = m.audio ? '' : '🔇';
  layout();
}
function layout() {
  const g = $('#grid'); if (!g) return;
  g.classList.toggle('n1', state.tiles.size <= 1);
  const spot = !!g.querySelector('.spot'); $('#stage').classList.toggle('has-spot', spot);
}
function updateLocalTile() {
  const t = state.tiles.get('me'), c = state.call; if (!t) return;
  t.el.querySelector('video').srcObject = c.video ? new MediaStream([c.video]) : null;
  t.el.classList.toggle('sharing', c.sharing); setTile('me', c._mediaMsg());
}
function renderPeople() {
  const box = $('#people'); if (!box || !state.call) return;
  box.innerHTML = [...state.tiles.entries()].map(([id, t]) => {
    const m = t.media || {};
    return `<div class="person"><span class="av" style="width:34px;height:34px;font-size:.8rem">${esc(initials(t.name))}</span><span style="flex:1">${esc(t.name)}</span><span title="${m.audio ? 'Mic on' : 'Mic off'}">${m.audio ? '🎤' : '🔇'}</span><span title="${m.video ? 'Camera on' : 'Camera off'}">${m.video ? '📷' : '🚫'}</span></div>`;
  }).join('');
}

/* ---------- chat & files ---------- */
function addChat(m, mine) {
  const box = $('#msgs'); if (!box) return;
  const d = document.createElement('div'); d.className = 'msg' + (mine ? ' me' : '');
  d.innerHTML = `<div class="who"><b>${esc(m.name)}</b> · ${timeStr(m.ts)}</div><span class="txt">${esc(m.text)}</span>`;
  box.appendChild(d); box.scrollTop = box.scrollHeight;
  if (!mine && ($('#panel').hidden || state.tab !== 'chat')) { state.unread++; updateBadge(); }
}
function fileEntry(info, finished) {
  const list = $('#files'); if (!list) return;
  let el = $('#f-' + info.fid);
  if (!el) { el = document.createElement('div'); el.className = 'file'; el.id = 'f-' + info.fid; list.prepend(el); if (!finished && info.dir === 'in') { if ($('#panel').hidden || state.tab !== 'files') toast(info.name + ' is sending ' + info.fname); } }
  const who = info.dir === 'out' ? 'You' : esc(info.name);
  const done = finished || info.done >= info.total;
  const link = info.url ? ` <a href="${info.url}" download="${esc(String(info.fname).replace(/[\\/:*?"<>|]/g, '_'))}">Download</a>` : '';
  el.innerHTML = `<b>${who}</b> ${info.dir === 'out' ? 'shared' : 'sent'} <b>${esc(info.fname)}</b> <span class="muted small">(${fmtSize(info.size)})</span>${link}` +
    (done ? (info.dir === 'out' ? ' <span class="muted small">· sent</span>' : '') : `<progress max="${info.total}" value="${info.done}"></progress>`);
}

/* ---------- router ---------- */
async function route() {
  const parts = (location.hash || '#/').replace(/^#\/?/, '').split('/').filter(Boolean), page = parts[0] || '';
  if (page !== 'room' && (state.call || state.room)) leaveCall();
  renderNav();
  if (!state.user && page !== 'login' && page !== 'register') { state.redirect = location.hash || '#/'; go('#/login'); if (location.hash === '#/login') viewAuth('login'); return; }
  if (state.user && (page === 'login' || page === 'register')) { go('#/'); return; }
  if (page === 'login' || page === 'register') return viewAuth(page);
  if (page === 'room' && parts[1]) { if (state.call && state.room && state.room.invite === parts[1]) return; if (state.call) leaveCall(); return viewRoom(parts[1]); }
  return viewLobby();
}
(async function init() {
  await API.detect();
  if (API.token()) { try { state.user = await API.me(); } catch { API.clear(); } }
  window.addEventListener('hashchange', route);
  route();
})();
