/* Tasklane core: all business rules for users, projects, tasks, comments and notifications.
   The SAME file runs in the browser (demo mode) and in Node (Express backend),
   so both modes behave identically. It never touches the network or disk itself:
   it talks to a `store` ({ load(), save(db) }) and optional notify hooks. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PMCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STATUSES = ['todo', 'doing', 'review', 'done'];
  const STATUS_LABELS = { todo: 'To do', doing: 'In progress', review: 'In review', done: 'Done' };
  const PRIORITIES = ['low', 'medium', 'high'];
  const COLORS = ['#0f766e', '#2563eb', '#7c3aed', '#c2410c', '#be123c', '#4d7c0f', '#0369a1', '#a16207'];

  function emptyDb() {
    return { users: [], projects: [], tasks: [], comments: [], notifications: [],
      seq: { user: 1, project: 1, task: 1, comment: 1, notification: 1 } };
  }

  function createCore(store, opts) {
    opts = opts || {};
    const hash = opts.hash, verify = opts.verify;
    const notifyProject = opts.notifyProject || function () {};
    const notifyUser = opts.notifyUser || function () {};

    const nowIso = () => new Date().toISOString();
    const err = (status, message) => { const e = new Error(message); e.status = status; return e; };
    const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
    const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
    const nextId = (db, k) => db.seq[k]++;
    const userById = (db, id) => db.users.find(u => u.id === id);
    const pub = u => u ? { id: u.id, name: u.name, email: u.email, color: u.color } : null;

    function findProject(db, uid, pid) {
      const p = db.projects.find(p => p.id === Number(pid));
      if (!p || !p.memberIds.includes(uid)) throw err(404, 'Project not found, or you are not a member.');
      return p;
    }
    function findTask(db, uid, tid) {
      const t = db.tasks.find(t => t.id === Number(tid));
      if (!t) throw err(404, 'Task not found.');
      return { t, p: findProject(db, uid, t.projectId) };
    }
    const decorate = (db, t) => Object.assign({}, t, { commentCount: db.comments.filter(c => c.taskId === t.id).length });

    function note(db, out, userId, actor, type, text, projectId, taskId) {
      if (!userId || userId === actor.id || !userById(db, userId)) return;
      if (out.some(n => n.userId === userId && n.type === type && n.taskId === (taskId || null))) return;
      const n = { id: nextId(db, 'notification'), userId, type, text, projectId, taskId: taskId || null, read: false, createdAt: nowIso() };
      db.notifications.push(n); out.push(n);
    }
    function finish(db, project, out, kind, ids) {
      store.save(db);
      notifyProject(project.id, (ids || project.memberIds).slice(), kind || 'updated');
      out.forEach(n => notifyUser(n.userId, n));
    }
    function place(db, t, status, index) {
      const col = db.tasks.filter(x => x.projectId === t.projectId && x.status === status && x.id !== t.id)
        .sort((a, b) => a.order - b.order);
      const i = Math.max(0, Math.min(col.length, Number.isInteger(index) ? index : col.length));
      col.splice(i, 0, t);
      t.status = status;
      col.forEach((x, k) => { x.order = k + 1; });
    }

    const api = {
      STATUSES, STATUS_LABELS, PRIORITIES,

      /* ----- accounts ----- */
      register(b) {
        const db = store.load();
        const name = str(b.name, 60), email = str(b.email, 120).toLowerCase(), pw = String(b.password || '');
        if (name.length < 2) throw err(400, 'Please enter your name.');
        if (!/^\S+@\S+\.\S+$/.test(email)) throw err(400, 'Please enter a valid email address.');
        if (pw.length < 6) throw err(400, 'Password must be at least 6 characters.');
        if (db.users.some(u => u.email === email)) throw err(409, 'An account with this email already exists. Try logging in.');
        const u = { id: nextId(db, 'user'), name, email, passwordHash: hash(pw), color: COLORS[db.users.length % COLORS.length], createdAt: nowIso() };
        db.users.push(u); store.save(db);
        return pub(u);
      },
      login(b) {
        const db = store.load();
        const u = db.users.find(u => u.email === str(b.email, 120).toLowerCase());
        if (!u || !verify(String(b.password || ''), u.passwordHash)) throw err(401, 'Email or password is incorrect.');
        return pub(u);
      },
      me(uid) {
        const u = userById(store.load(), uid);
        if (!u) throw err(401, 'Please log in again.');
        return pub(u);
      },

      /* ----- projects ----- */
      listProjects(uid) {
        const db = store.load();
        return db.projects.filter(p => p.memberIds.includes(uid)).sort((a, b) => b.id - a.id).map(p => {
          const ts = db.tasks.filter(t => t.projectId === p.id);
          return { id: p.id, name: p.name, description: p.description, ownerId: p.ownerId,
            members: p.memberIds.map(i => pub(userById(db, i))), taskCount: ts.length,
            doneCount: ts.filter(t => t.status === 'done').length };
        });
      },
      createProject(uid, b) {
        const db = store.load();
        const name = str(b.name, 60);
        if (name.length < 2) throw err(400, 'Please give the project a name.');
        const p = { id: nextId(db, 'project'), name, description: str(b.description, 300), ownerId: uid, memberIds: [uid], createdAt: nowIso() };
        db.projects.push(p);
        finish(db, p, [], 'created');
        return { id: p.id, name: p.name };
      },
      getProject(uid, pid) {
        const db = store.load();
        const p = findProject(db, uid, pid);
        return {
          project: { id: p.id, name: p.name, description: p.description, ownerId: p.ownerId },
          members: p.memberIds.map(i => pub(userById(db, i))),
          tasks: db.tasks.filter(t => t.projectId === p.id).sort((a, b) => a.order - b.order).map(t => decorate(db, t))
        };
      },
      updateProject(uid, pid, b) {
        const db = store.load();
        const p = findProject(db, uid, pid);
        if (p.ownerId !== uid) throw err(403, 'Only the project owner can edit the project.');
        const name = str(b.name, 60);
        if (name.length < 2) throw err(400, 'Please give the project a name.');
        p.name = name; p.description = str(b.description, 300);
        finish(db, p, []);
        return { ok: true };
      },
      deleteProject(uid, pid) {
        const db = store.load();
        const p = findProject(db, uid, pid);
        if (p.ownerId !== uid) throw err(403, 'Only the project owner can delete the project.');
        const ids = p.memberIds.slice();
        const taskIds = db.tasks.filter(t => t.projectId === p.id).map(t => t.id);
        db.tasks = db.tasks.filter(t => t.projectId !== p.id);
        db.comments = db.comments.filter(c => !taskIds.includes(c.taskId));
        db.notifications = db.notifications.filter(n => n.projectId !== p.id);
        db.projects = db.projects.filter(x => x.id !== p.id);
        store.save(db);
        notifyProject(p.id, ids, 'deleted');
        return { ok: true };
      },
      addMember(uid, pid, b) {
        const db = store.load();
        const p = findProject(db, uid, pid), actor = userById(db, uid), out = [];
        const email = str(b.email, 120).toLowerCase();
        const u = db.users.find(u => u.email === email);
        if (!u) throw err(404, 'No account found for that email. They need to sign up first.');
        if (p.memberIds.includes(u.id)) throw err(409, 'That person is already in this project.');
        p.memberIds.push(u.id);
        note(db, out, u.id, actor, 'project', actor.name + ' added you to the project "' + p.name + '"', p.id);
        finish(db, p, out);
        return { members: p.memberIds.map(i => pub(userById(db, i))) };
      },
      removeMember(uid, pid, memberId) {
        const db = store.load();
        const p = findProject(db, uid, pid), actor = userById(db, uid), out = [];
        memberId = Number(memberId);
        if (p.ownerId !== uid) throw err(403, 'Only the project owner can remove members.');
        if (memberId === p.ownerId) throw err(400, 'The owner cannot be removed.');
        if (!p.memberIds.includes(memberId)) throw err(404, 'That person is not in this project.');
        const before = p.memberIds.slice();
        p.memberIds = p.memberIds.filter(i => i !== memberId);
        db.tasks.forEach(t => { if (t.projectId === p.id && t.assigneeId === memberId) t.assigneeId = null; });
        note(db, out, memberId, actor, 'project', actor.name + ' removed you from the project "' + p.name + '"', null);
        finish(db, p, out, 'updated', before);
        return { members: p.memberIds.map(i => pub(userById(db, i))) };
      },

      /* ----- tasks ----- */
      createTask(uid, pid, b) {
        const db = store.load();
        const p = findProject(db, uid, pid), actor = userById(db, uid), out = [];
        const title = str(b.title, 120);
        if (!title) throw err(400, 'Please enter a task title.');
        const status = b.status || 'todo', priority = b.priority || 'medium';
        if (!STATUSES.includes(status)) throw err(400, 'Invalid status.');
        if (!PRIORITIES.includes(priority)) throw err(400, 'Invalid priority.');
        const assigneeId = b.assigneeId ? Number(b.assigneeId) : null;
        if (assigneeId && !p.memberIds.includes(assigneeId)) throw err(400, 'Assignee must be a project member.');
        const due = str(b.dueDate, 10);
        if (due && !isDate(due)) throw err(400, 'Invalid due date.');
        const order = db.tasks.filter(t => t.projectId === p.id && t.status === status).reduce((m, t) => Math.max(m, t.order), 0) + 1;
        const t = { id: nextId(db, 'task'), projectId: p.id, title, description: str(b.description, 2000), status, priority,
          assigneeId, dueDate: due, order, createdBy: uid, createdAt: nowIso(), updatedAt: nowIso() };
        db.tasks.push(t);
        note(db, out, assigneeId, actor, 'assigned', actor.name + ' assigned you "' + title + '" in ' + p.name, p.id, t.id);
        finish(db, p, out);
        return decorate(db, t);
      },
      getTaskDetail(uid, tid) {
        const db = store.load();
        const { t, p } = findTask(db, uid, tid);
        return {
          task: decorate(db, t),
          project: { id: p.id, name: p.name },
          comments: db.comments.filter(c => c.taskId === t.id).sort((a, b) => a.id - b.id)
            .map(c => Object.assign({}, c, { user: pub(userById(db, c.userId)) }))
        };
      },
      updateTask(uid, tid, f) {
        const db = store.load();
        const { t, p } = findTask(db, uid, tid), actor = userById(db, uid), out = [];
        if ('title' in f) { const v = str(f.title, 120); if (!v) throw err(400, 'Task title cannot be empty.'); t.title = v; }
        if ('description' in f) t.description = str(f.description, 2000);
        if ('priority' in f) { if (!PRIORITIES.includes(f.priority)) throw err(400, 'Invalid priority.'); t.priority = f.priority; }
        if ('dueDate' in f) { const v = str(f.dueDate, 10); if (v && !isDate(v)) throw err(400, 'Invalid due date.'); t.dueDate = v; }
        if ('assigneeId' in f) {
          const v = f.assigneeId ? Number(f.assigneeId) : null;
          if (v && !p.memberIds.includes(v)) throw err(400, 'Assignee must be a project member.');
          if (v !== t.assigneeId) {
            t.assigneeId = v;
            note(db, out, v, actor, 'assigned', actor.name + ' assigned you "' + t.title + '" in ' + p.name, p.id, t.id);
          }
        }
        if ('status' in f && f.status !== t.status) {
          if (!STATUSES.includes(f.status)) throw err(400, 'Invalid status.');
          place(db, t, f.status);
          note(db, out, t.assigneeId, actor, 'status', actor.name + ' moved "' + t.title + '" to ' + STATUS_LABELS[f.status], p.id, t.id);
        }
        t.updatedAt = nowIso();
        finish(db, p, out);
        return decorate(db, t);
      },
      moveTask(uid, tid, b) {
        const db = store.load();
        const { t, p } = findTask(db, uid, tid), actor = userById(db, uid), out = [];
        if (!STATUSES.includes(b.status)) throw err(400, 'Invalid status.');
        const changed = b.status !== t.status;
        place(db, t, b.status, b.index);
        if (changed) note(db, out, t.assigneeId, actor, 'status', actor.name + ' moved "' + t.title + '" to ' + STATUS_LABELS[b.status], p.id, t.id);
        t.updatedAt = nowIso();
        finish(db, p, out);
        return decorate(db, t);
      },
      deleteTask(uid, tid) {
        const db = store.load();
        const { t, p } = findTask(db, uid, tid);
        db.tasks = db.tasks.filter(x => x.id !== t.id);
        db.comments = db.comments.filter(c => c.taskId !== t.id);
        db.notifications = db.notifications.filter(n => n.taskId !== t.id);
        finish(db, p, []);
        return { ok: true };
      },

      /* ----- comments ----- */
      addComment(uid, tid, b) {
        const db = store.load();
        const { t, p } = findTask(db, uid, tid), actor = userById(db, uid), out = [];
        const text = str(b.text, 1000);
        if (!text) throw err(400, 'Write something before posting your comment.');
        const c = { id: nextId(db, 'comment'), taskId: t.id, userId: uid, text, createdAt: nowIso() };
        const involved = new Set([t.assigneeId, t.createdBy]);
        db.comments.filter(x => x.taskId === t.id).forEach(x => involved.add(x.userId));
        db.comments.push(c);
        involved.forEach(id => { if (id && p.memberIds.includes(id)) note(db, out, id, actor, 'comment', actor.name + ' commented on "' + t.title + '"', p.id, t.id); });
        finish(db, p, out);
        return Object.assign({}, c, { user: pub(actor) });
      },

      /* ----- notifications ----- */
      listNotifications(uid) {
        const db = store.load();
        const mine = db.notifications.filter(n => n.userId === uid).sort((a, b) => b.id - a.id);
        return { notifications: mine.slice(0, 40), unread: mine.filter(n => !n.read).length };
      },
      markRead(uid, b) {
        const db = store.load();
        db.notifications.forEach(n => { if (n.userId === uid && (!b.id || n.id === Number(b.id))) n.read = true; });
        store.save(db);
        return { ok: true };
      },

      /* ----- demo data ----- */
      seedDemo() {
        const alex = api.register({ name: 'Alex Rivera', email: 'alex@demo.com', password: 'demo123' });
        const sam = api.register({ name: 'Sam Chen', email: 'sam@demo.com', password: 'demo123' });
        const day = n => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
        const p = api.createProject(alex.id, { name: 'Website relaunch', description: 'New marketing site: design, build and launch by the end of the month.' });
        api.addMember(alex.id, p.id, { email: 'sam@demo.com' });
        const mk = (title, status, priority, who, due, description) => api.createTask(alex.id, p.id, { title, status, priority, assigneeId: who, dueDate: due, description });
        mk('Write homepage copy', 'todo', 'medium', sam.id, day(5), 'Short, plain language. Three sections: what we do, who it is for, how to start.');
        mk('Collect customer logos', 'todo', 'low', null, '', '');
        const t3 = mk('Design the pricing page', 'doing', 'high', alex.id, day(2), 'Three tiers with a comparison table underneath.');
        mk('Set up analytics', 'doing', 'medium', sam.id, day(-1), '');
        mk('Review navigation structure', 'review', 'medium', alex.id, day(3), '');
        mk('Choose brand colours', 'done', 'low', alex.id, '', '');
        mk('Register the domain', 'done', 'medium', sam.id, '', '');
        api.addComment(sam.id, t3.id, { text: 'Should the free plan be visible on the table, or only on the signup page?' });
        api.addComment(alex.id, t3.id, { text: 'Show it. People compare before they sign up.' });
        return { ok: true };
      }
    };
    return api;
  }

  return { createCore, emptyDb, STATUSES, STATUS_LABELS, PRIORITIES };
});
