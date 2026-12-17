/* Tasklane - single page app (hash router) */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLS = [{ id: 'todo', label: 'To do' }, { id: 'doing', label: 'In progress' }, { id: 'review', label: 'In review' }, { id: 'done', label: 'Done' }];
const LABEL = Object.fromEntries(COLS.map(c => [c.id, c.label]));

const state = {
  user: null, view: null, pid: null, pdata: null, projects: [],
  notes: [], unread: 0, filter: { q: '', mine: false },
  dragging: false, modalKind: null, openTask: null, lastCommentId: 0, redirect: null, bellOpen: false
};

/* ---------- helpers ---------- */
const initials = n => n.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const av = (u, cls = '') => u
  ? `<span class="av ${cls}" style="background:${u.color}" title="${esc(u.name)}">${esc(initials(u.name))}</span>`
  : `<span class="av none ${cls}" title="Unassigned">?</span>`;
const pad2 = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const fmtDate = d => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
function ago(iso) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso)) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function toast(msg, isErr) {
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 4200);
}
const timers = {};
const debounce = (key, fn, ms = 200) => { clearTimeout(timers[key]); timers[key] = setTimeout(fn, ms); };
const go = h => { location.hash = h; };

/* ---------- modal ---------- */
function openModal(html, cls = '') {
  const m = $('#modal');
  m.innerHTML = `<div class="backdrop"></div><div class="dialog ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  document.body.classList.add('noscroll');
  $('.backdrop', m).onclick = requestClose;
  const f = $('[autofocus]', m); if (f) f.focus();
  return $('.dialog', m);
}
function closeModal() {
  $('#modal').hidden = true; $('#modal').innerHTML = '';
  document.body.classList.remove('noscroll');
  state.modalKind = null; state.openTask = null;
}
function requestClose() {
  if (state.modalKind === 'task') go('#/project/' + state.pid); else closeModal();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#modal').hidden) requestClose(); else closeBell(); } });

/* ---------- header / notifications ---------- */
function renderHeader() {
  const nav = $('#nav');
  if (!state.user) { nav.innerHTML = ''; return; }
  nav.innerHTML = `
    <button class="bell" id="bellBtn" aria-label="Notifications (${state.unread} unread)" aria-expanded="${state.bellOpen}">🔔${state.unread ? `<span class="dot">${state.unread > 9 ? '9+' : state.unread}</span>` : ''}</button>
    <span class="chip">${av(state.user, 'sm')}${esc(state.user.name.split(' ')[0])}</span>
    <button class="plain" id="logoutBtn">Log out</button>
    <div id="bellPanel"></div>`;
  $('#bellBtn').onclick = e => { e.stopPropagation(); state.bellOpen ? closeBell() : openBell(); };
  $('#logoutBtn').onclick = logout;
  if (state.bellOpen) drawBell();
}
function openBell() { state.bellOpen = true; drawBell(); $('#bellBtn').setAttribute('aria-expanded', 'true'); }
function closeBell() { state.bellOpen = false; const p = $('#bellPanel'); if (p) p.innerHTML = ''; const b = $('#bellBtn'); if (b) b.setAttribute('aria-expanded', 'false'); }
function drawBell() {
  const p = $('#bellPanel'); if (!p) return;
  p.innerHTML = `<div class="panel-pop" id="pop">
    <header><strong>Notifications</strong><button class="btn ghost small" id="readAll" ${state.unread ? '' : 'disabled'}>Mark all read</button></header>
    <div class="notes">${state.notes.length ? state.notes.map(n => `
      <button class="note ${n.read ? '' : 'unread'}" data-id="${n.id}">${esc(n.text)}<span class="when">${ago(n.createdAt)}</span></button>`).join('')
      : '<p class="muted pad">Nothing yet. You will see assignments, comments and moves here.</p>'}</div></div>`;
  $('#pop').onclick = e => e.stopPropagation();
  $('#readAll').onclick = async () => { await API.markRead({}); state.notes.forEach(n => n.read = true); state.unread = 0; renderHeader(); };
  $$('.note', p).forEach(b => b.onclick = async () => {
    const n = state.notes.find(x => x.id === Number(b.dataset.id));
    if (n && !n.read) { n.read = true; state.unread = Math.max(0, state.unread - 1); API.markRead({ id: n.id }).catch(() => {}); }
    closeBell(); renderHeader();
    if (n && n.projectId) go(n.taskId ? `#/project/${n.projectId}/task/${n.taskId}` : `#/project/${n.projectId}`);
  });
}
document.addEventListener('click', () => { if (state.bellOpen) closeBell(); });
async function loadNotifications() {
  try { const r = await API.notifications(); state.notes = r.notifications; state.unread = r.unread; } catch {}
  renderHeader();
}

/* ---------- auth ---------- */
function viewAuth(kind) {
  state.view = 'auth'; state.pid = null; closeModal();
  const reg = kind === 'register';
  $('#app').innerHTML = `
    <section class="auth">
      <h1>${reg ? 'Create your account' : 'Log in to Tasklane'}</h1>
      <div id="err"></div>
      <form id="authForm" novalidate>
        ${reg ? '<label>Full name<input id="name" autocomplete="name" required autofocus></label>' : ''}
        <label>Email<input id="email" type="email" autocomplete="email" required ${reg ? '' : 'autofocus'}></label>
        <label>Password${reg ? ' (6+ characters)' : ''}<input id="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required></label>
        <button class="btn block" type="submit">${reg ? 'Create account' : 'Log in'}</button>
      </form>
      <p class="muted">${reg ? 'Already have an account? <a href="#/login"><u>Log in</u></a>' : 'New here? <a href="#/register"><u>Create an account</u></a>'}</p>
      ${reg ? '' : `<div class="demo"><span class="small muted">Try it with a demo account (both share one project):</span>
        <div class="row"><button class="btn ghost small" data-demo="alex@demo.com">Log in as Alex</button><button class="btn ghost small" data-demo="sam@demo.com">Log in as Sam</button></div></div>`}
    </section>`;
  const submit = async (body) => {
    try {
      state.user = await (reg ? API.register(body) : API.login(body));
      await startSession();
      toast(reg ? `Welcome, ${state.user.name.split(' ')[0]}!` : `Welcome back, ${state.user.name.split(' ')[0]}`);
      const to = state.redirect || '#/'; state.redirect = null; go(to);
      if (location.hash === to) route();
    } catch (e) { const el = $('#err'); if (el) el.innerHTML = `<div class="error" role="alert">${esc(e.message)}</div>`; }
  };
  $('#authForm').onsubmit = e => {
    e.preventDefault();
    const body = { email: $('#email').value, password: $('#password').value };
    if (reg) body.name = $('#name').value;
    submit(body);
  };
  $$('[data-demo]').forEach(b => b.onclick = () => submit({ email: b.dataset.demo, password: 'demo123' }));
}
async function startSession() { renderHeader(); API.connect(); await loadNotifications(); }
function logout() {
  API.clearToken(); API.disconnect();
  Object.assign(state, { user: null, notes: [], unread: 0, pdata: null, pid: null, bellOpen: false });
  renderHeader(); closeModal(); go('#/login');
}

/* ---------- dashboard ---------- */
async function viewDashboard() {
  state.view = 'dashboard'; state.pid = null; state.pdata = null; closeModal();
  $('#app').innerHTML = '<p class="muted pad">Loading projects…</p>';
  await loadDashboard();
}
async function loadDashboard() {
  if (state.view !== 'dashboard') return;
  try { state.projects = await API.listProjects(); } catch (e) { toast(e.message, true); return; }
  drawDashboard();
}
function drawDashboard() {
  const list = state.projects;
  $('#app').innerHTML = `
    <div class="dhead"><div><h1>Your projects</h1><span class="muted">Hi ${esc(state.user.name.split(' ')[0])}, here is what your teams are working on.</span></div>
      <button class="btn" id="newProj">New project</button></div>
    ${list.length ? `<div class="pgrid">${list.map(p => {
      const pct = p.taskCount ? Math.round(p.doneCount / p.taskCount * 100) : 0;
      return `<a class="pcard" href="#/project/${p.id}">
        <h2>${esc(p.name)}</h2><p>${esc(p.description || 'No description yet.')}</p>
        <div><div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${pct}%"></div></div>
          <span class="small muted">${p.doneCount} of ${p.taskCount} tasks done</span></div>
        <div class="prow"><div class="stack">${p.members.map(m => av(m)).join('')}</div>
          <span class="small muted">${p.members.length} member${p.members.length === 1 ? '' : 's'}</span></div></a>`;
    }).join('')}</div>` : `<div class="empty"><h2>No projects yet</h2><p class="muted">Create a project, invite your team and start adding tasks.</p><button class="btn" id="newProj2">Create your first project</button></div>`}`;
  const open = () => projectForm();
  $('#newProj').onclick = open; const b2 = $('#newProj2'); if (b2) b2.onclick = open;
}
function projectForm(existing) {
  state.modalKind = 'form';
  const d = openModal(`<h2>${existing ? 'Edit project' : 'New project'}</h2><div id="err"></div>
    <form id="pForm"><label>Project name<input id="pName" maxlength="60" required autofocus value="${esc(existing ? existing.name : '')}"></label>
    <label>Description (optional)<textarea id="pDesc" rows="3" maxlength="300">${esc(existing ? existing.description : '')}</textarea></label>
    <div class="mfoot"><button type="button" class="btn ghost" data-x>Cancel</button><button class="btn" type="submit">${existing ? 'Save changes' : 'Create project'}</button></div></form>`);
  $('[data-x]', d).onclick = closeModal;
  $('#pForm').onsubmit = async e => {
    e.preventDefault();
    const body = { name: $('#pName').value, description: $('#pDesc').value };
    try {
      if (existing) { await API.updateProject(existing.id, body); closeModal(); await reloadProject(); toast('Project updated'); }
      else { const p = await API.createProject(body); closeModal(); go('#/project/' + p.id); }
    } catch (err) { $('#err').innerHTML = `<div class="error" role="alert">${esc(err.message)}</div>`; }
  };
}

/* ---------- project board ---------- */
async function showProject(pid, tid) {
  state.view = 'project'; state.pid = pid; state.pdata = null; closeModal();
  state.filter = { q: '', mine: false };
  $('#app').innerHTML = '<p class="muted pad">Loading board…</p>';
  try { state.pdata = await API.getProject(pid); }
  catch (e) { toast(e.message, true); state.pid = null; go('#/'); return; }
  drawProjectShell(); renderBoard();
  if (tid) openTaskModal(tid);
}
function drawProjectShell() {
  const { project, members } = state.pdata;
  const owner = project.ownerId === state.user.id;
  $('#app').innerHTML = `
    <div class="phead">
      <div><a class="back" href="#/">← All projects</a><h1 id="pTitle"></h1><p class="muted" id="pDescTxt"></p></div>
      <div class="pactions"><div class="stack" id="pStack"></div>
        <button class="btn ghost" id="membersBtn">Members</button>
        ${owner ? '<button class="btn ghost" id="editBtn">Edit</button><button class="btn danger-ghost" id="delBtn">Delete</button>' : ''}</div>
    </div>
    <div class="tools"><input type="search" id="q" placeholder="Search tasks" aria-label="Search tasks" value="">
      <label class="check"><input type="checkbox" id="mine"> Assigned to me</label></div>
    <div id="board" class="board"></div>`;
  fillHead();
  $('#membersBtn').onclick = membersModal;
  if (owner) {
    $('#editBtn').onclick = () => projectForm(state.pdata.project);
    $('#delBtn').onclick = async () => {
      if (!confirm(`Delete "${state.pdata.project.name}" and all of its tasks? This cannot be undone.`)) return;
      try { await API.deleteProject(state.pid); toast('Project deleted'); go('#/'); } catch (e) { toast(e.message, true); }
    };
  }
  $('#q').oninput = e => { state.filter.q = e.target.value; renderBoard(); };
  $('#mine').onchange = e => { state.filter.mine = e.target.checked; renderBoard(); };
}
function fillHead() {
  const { project, members } = state.pdata;
  $('#pTitle').textContent = project.name;
  $('#pDescTxt').textContent = project.description || '';
  $('#pStack').innerHTML = members.map(m => av(m)).join('');
}
const taskCard = t => {
  const a = state.pdata.members.find(m => m.id === t.assigneeId);
  const over = t.dueDate && t.status !== 'done' && t.dueDate < today();
  return `<article class="tcard" draggable="true" data-id="${t.id}" tabindex="0" role="button" aria-label="Open task ${esc(t.title)}">
    <div class="tt">${esc(t.title)}</div>
    <div class="meta"><span class="pri ${t.priority}">${t.priority}</span>
      ${t.dueDate ? `<span class="due ${over ? 'over' : ''}">${over ? 'Overdue ' : ''}${fmtDate(t.dueDate)}</span>` : ''}
      ${t.commentCount ? `<span>💬 ${t.commentCount}</span>` : ''}<span class="sp"></span>${av(a, 'sm')}</div></article>`;
};
function renderBoard() {
  const b = $('#board'); if (!b || !state.pdata) return;
  const f = state.filter, q = f.q.trim().toLowerCase();
  const vis = t => (!f.mine || t.assigneeId === state.user.id) && (!q || (t.title + ' ' + t.description).toLowerCase().includes(q));
  const keep = b.scrollLeft;
  b.innerHTML = COLS.map(c => {
    const list = state.pdata.tasks.filter(t => t.status === c.id && vis(t)).sort((a, z) => a.order - z.order);
    return `<section class="col" data-col="${c.id}" aria-label="${c.label}">
      <header class="col-head ${c.id}"><h2>${c.label}</h2><span class="count">${list.length}</span></header>
      <div class="cards" data-drop="${c.id}">${list.map(taskCard).join('')}</div>
      <form class="addform" data-add="${c.id}"><input placeholder="+ Add a task" aria-label="Add a task to ${c.label}" maxlength="120"></form></section>`;
  }).join('');
  b.scrollLeft = keep;
  $$('.tcard', b).forEach(card => {
    const id = card.dataset.id;
    card.onclick = () => go(`#/project/${state.pid}/task/${id}`);
    card.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.click(); } };
    card.ondragstart = e => { state.dragging = true; e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); };
    card.ondragend = () => { state.dragging = false; card.classList.remove('dragging'); $$('.col.over').forEach(c => c.classList.remove('over')); };
  });
  $$('.col', b).forEach(col => {
    const cards = $('.cards', col);
    col.ondragover = e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; col.classList.add('over'); };
    col.ondragleave = e => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); };
    col.ondrop = async e => {
      e.preventDefault(); col.classList.remove('over');
      const id = Number(e.dataTransfer.getData('text/plain')); if (!id) return;
      const status = cards.dataset.drop;
      const others = $$('.tcard', cards).filter(c => Number(c.dataset.id) !== id);
      let at = others.findIndex(c => { const r = c.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
      const full = state.pdata.tasks.filter(t => t.status === status && t.id !== id).sort((a, z) => a.order - z.order);
      const index = at < 0 ? full.length : Math.max(0, full.findIndex(t => t.id === Number(others[at].dataset.id)));
      try { await API.moveTask(id, { status, index }); await reloadProject(); }
      catch (err) { toast(err.message, true); }
    };
  });
  $$('.addform', b).forEach(form => form.onsubmit = async e => {
    e.preventDefault();
    const input = $('input', form), title = input.value.trim();
    if (!title) return;
    try {
      await API.createTask(state.pid, { title, status: form.dataset.add });
      input.value = ''; await reloadProject();
      const again = $(`.addform[data-add="${form.dataset.add}"] input`); if (again) again.focus();
    } catch (err) { toast(err.message, true); }
  });
}
async function reloadProject() {
  if (state.view !== 'project' || !state.pid) return;
  if (state.dragging) { debounce('reload', reloadProject, 500); return; }
  const pid = state.pid;
  try {
    const data = await API.getProject(pid);
    if (state.pid !== pid) return;
    state.pdata = data; fillHead(); renderBoard(); refreshTaskModal();
  } catch (e) {
    if (e.status === 404 || e.status === 403) { toast('You no longer have access to this project.', true); state.pid = null; go('#/'); }
  }
}

/* ---------- members ---------- */
function membersModal() {
  state.modalKind = 'form';
  const { project, members } = state.pdata, owner = project.ownerId === state.user.id;
  const d = openModal(`<h2>Project members</h2><div id="mlist"></div>
    <form id="mForm" style="margin-top:14px"><div id="err"></div>
    <label>Add someone by email<input id="mEmail" type="email" placeholder="teammate@example.com" autofocus></label>
    <p class="muted small" style="margin:-6px 0 10px">They need a Tasklane account first. Demo accounts: alex@demo.com, sam@demo.com.</p>
    <div class="mfoot"><button type="button" class="btn ghost" data-x>Close</button><button class="btn" type="submit">Add member</button></div></form>`);
  const draw = () => {
    $('#mlist', d).innerHTML = state.pdata.members.map(m => `<div class="mem">${av(m)}
      <div class="info"><strong>${esc(m.name)}</strong><div class="muted small">${esc(m.email)}</div></div>
      ${m.id === project.ownerId ? '<span class="tag">Owner</span>' : (owner ? `<button class="btn danger-ghost small" data-rm="${m.id}">Remove</button>` : '')}</div>`).join('');
    $$('[data-rm]', d).forEach(b => b.onclick = async () => {
      try { const r = await API.removeMember(state.pid, b.dataset.rm); state.pdata.members = r.members; draw(); await reloadProject(); }
      catch (e) { toast(e.message, true); }
    });
  };
  draw();
  $('[data-x]', d).onclick = closeModal;
  $('#mForm').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await API.addMember(state.pid, { email: $('#mEmail').value });
      state.pdata.members = r.members; $('#mEmail').value = ''; $('#err').innerHTML = ''; draw(); await reloadProject();
      toast('Member added');
    } catch (err) { $('#err').innerHTML = `<div class="error" role="alert">${esc(err.message)}</div>`; }
  };
}

/* ---------- task modal ---------- */
async function openTaskModal(tid) {
  tid = Number(tid);
  if (state.modalKind === 'task' && state.openTask === tid) return;
  let data;
  try { data = await API.getTask(tid); } catch (e) { toast(e.message, true); go('#/project/' + state.pid); return; }
  if (data.project.id !== state.pid) { go('#/project/' + state.pid); return; }
  const t = data.task, members = state.pdata.members;
  const creator = members.find(m => m.id === t.createdBy);
  const d = openModal(`
    <div class="mhead"><input class="title-input" id="tTitle" maxlength="120" aria-label="Task title" value="${esc(t.title)}"><button class="icon" data-x aria-label="Close">✕</button></div>
    <div class="mbody">
      <div>
        <label>Description<textarea id="tDesc" rows="5" maxlength="2000" placeholder="Add more detail…">${esc(t.description)}</textarea></label>
        <h3>Comments</h3><div class="comments" id="comments"></div>
        <form id="cForm"><textarea id="cText" rows="2" maxlength="1000" placeholder="Write a comment…" aria-label="Write a comment"></textarea><button class="btn small" type="submit">Post comment</button></form>
      </div>
      <aside class="mside">
        <label>Status<select id="tStatus">${COLS.map(c => `<option value="${c.id}">${c.label}</option>`).join('')}</select></label>
        <label>Assignee<select id="tAssignee"><option value="">Unassigned</option>${members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label>
        <label>Priority<select id="tPriority"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
        <label>Due date<input type="date" id="tDue"></label>
        <p class="muted small" id="saveNote" aria-live="polite">&nbsp;</p>
        <p class="muted small">Created by ${esc(creator ? creator.name : 'someone')}</p>
        <button class="btn danger-ghost block" id="tDelete">Delete task</button>
      </aside>
    </div>`, 'wide');
  state.modalKind = 'task'; state.openTask = tid;
  fillTaskFields(t, true);
  renderComments(data.comments);
  const note = m => { const n = $('#saveNote'); if (n) n.textContent = m; };
  const save = async fields => {
    try { await API.updateTask(tid, fields); note('Saved'); await reloadProject(); }
    catch (e) { toast(e.message, true); note(''); await reloadProject(); }
  };
  $('[data-x]', d).onclick = requestClose;
  $('#tTitle').onblur = e => {
    const v = e.target.value.trim(), cur = state.pdata.tasks.find(x => x.id === tid);
    if (!v) { e.target.value = cur ? cur.title : ''; toast('Task title cannot be empty.', true); return; }
    if (cur && v !== cur.title) save({ title: v });
  };
  $('#tDesc').onblur = e => { const cur = state.pdata.tasks.find(x => x.id === tid); if (cur && e.target.value.trim() !== cur.description) save({ description: e.target.value }); };
  $('#tStatus').onchange = e => save({ status: e.target.value });
  $('#tAssignee').onchange = e => save({ assigneeId: e.target.value || null });
  $('#tPriority').onchange = e => save({ priority: e.target.value });
  $('#tDue').onchange = e => save({ dueDate: e.target.value });
  $('#tDelete').onclick = async () => {
    if (!confirm('Delete this task and its comments?')) return;
    try { await API.deleteTask(tid); go('#/project/' + state.pid); await reloadProject(); toast('Task deleted'); } catch (e) { toast(e.message, true); }
  };
  $('#cForm').onsubmit = async e => {
    e.preventDefault();
    const text = $('#cText').value.trim(); if (!text) return;
    try { await API.addComment(tid, { text }); $('#cText').value = ''; await refreshComments(); await reloadProject(); }
    catch (err) { toast(err.message, true); }
  };
}
function fillTaskFields(t, force) {
  const set = (id, v) => { const el = $(id); if (el && (force || document.activeElement !== el)) el.value = v; };
  set('#tTitle', t.title); set('#tDesc', t.description); set('#tStatus', t.status);
  set('#tAssignee', t.assigneeId || ''); set('#tPriority', t.priority); set('#tDue', t.dueDate || '');
}
function renderComments(list) {
  const box = $('#comments'); if (!box) return;
  state.lastCommentId = list.length ? list[list.length - 1].id : 0;
  box.innerHTML = list.length ? list.map(c => `<div class="cmt">${av(c.user)}<div class="body">
    <div class="who"><b>${esc(c.user ? c.user.name : 'Someone')}</b> · ${ago(c.createdAt)}</div><div class="txt">${esc(c.text)}</div></div></div>`).join('')
    : '<p class="muted small">No comments yet. Start the conversation.</p>';
  box.scrollTop = box.scrollHeight;
}
async function refreshComments() {
  if (state.modalKind !== 'task') return;
  try { const d = await API.getTask(state.openTask); if (d.comments.length && d.comments[d.comments.length - 1].id !== state.lastCommentId || !d.comments.length && state.lastCommentId) renderComments(d.comments); } catch {}
}
function refreshTaskModal() {
  if (state.modalKind !== 'task') return;
  const t = state.pdata.tasks.find(x => x.id === state.openTask);
  if (!t) { toast('This task was deleted.', true); go('#/project/' + state.pid); return; }
  fillTaskFields(t, false); refreshComments();
}
function syncTaskModal(tid) {
  if (tid) openTaskModal(tid); else if (state.modalKind === 'task') closeModal();
}

/* ---------- real-time events ---------- */
API.onEvent(e => {
  if (!state.user) return;
  if (e.t === 'notification') {
    if (e.userId !== state.user.id || state.notes.some(n => n.id === e.notification.id)) return;
    state.notes.unshift(e.notification); state.unread++; renderHeader(); toast(e.notification.text);
    return;
  }
  if (e.t === 'project') {
    if (e.ids && !e.ids.includes(state.user.id)) return;
    if (state.view === 'dashboard') debounce('dash', loadDashboard);
    else if (state.view === 'project' && e.projectId === state.pid) {
      if (e.kind === 'deleted') { toast('This project was deleted by its owner.', true); state.pid = null; go('#/'); }
      else debounce('reload', reloadProject);
    }
  }
});
API.onLive(on => { const el = $('#live'); el.textContent = on ? 'Live updates on' : 'Offline'; el.classList.toggle('off', !on); });

/* ---------- router ---------- */
async function route() {
  const parts = (location.hash || '#/').replace(/^#\/?/, '').split('/').filter(Boolean);
  const page = parts[0] || '';
  closeBell();
  if (!state.user && page !== 'login' && page !== 'register') { state.redirect = location.hash || '#/'; go('#/login'); if (location.hash === '#/login') viewAuth('login'); return; }
  if (state.user && (page === 'login' || page === 'register')) { go('#/'); return; }
  if (page === 'login' || page === 'register') return viewAuth(page);
  if (page === 'project' && parts[1]) {
    const pid = Number(parts[1]), tid = parts[2] === 'task' ? Number(parts[3]) : null;
    if (state.view === 'project' && state.pid === pid && state.pdata) { syncTaskModal(tid); return; }
    return showProject(pid, tid);
  }
  return viewDashboard();
}

/* ---------- start ---------- */
(async function init() {
  $('#app').innerHTML = '<p class="muted pad">Loading…</p>';
  await API.detect();
  $('#modeBadge').textContent = API.mode === 'server' ? 'Connected to Express server and WebSocket' : 'Demo mode: data saved in this browser, syncs across tabs';
  if (API.hasToken()) { try { state.user = await API.me(); } catch { API.clearToken(); } }
  if (state.user) await startSession();
  window.addEventListener('hashchange', route);
  route();
})();
