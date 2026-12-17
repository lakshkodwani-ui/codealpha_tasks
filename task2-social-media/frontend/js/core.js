/* Pebble core: all rules for users, profiles, posts, comments, likes and follows.
   Runs in the browser (demo mode) AND in Node (Express backend): one source of truth. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SocialCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const COLORS = ['#e4572e', '#2e86ab', '#6a994e', '#8e5fb5', '#d98e04', '#c2185b', '#00897b', '#5c6bc0'];
  const emptyDb = () => ({ users: [], posts: [], comments: [], likes: [], follows: [], seq: { user: 1, post: 1, comment: 1 } });

  function createCore(store, opts) {
    const hash = opts.hash, verify = opts.verify;
    const err = (status, message) => { const e = new Error(message); e.status = status; return e; };
    const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
    const nowIso = () => new Date().toISOString();
    const next = (db, k) => db.seq[k]++;
    const userById = (db, id) => db.users.find(u => u.id === id);
    const pub = u => u ? { id: u.id, name: u.name, handle: u.handle, bio: u.bio, color: u.color, createdAt: u.createdAt } : null;
    const byHandle = (db, h) => {
      const u = db.users.find(u => u.handle === String(h || '').replace(/^@/, '').toLowerCase());
      if (!u) throw err(404, 'That profile does not exist.');
      return u;
    };
    const followers = (db, id) => db.follows.filter(f => f.followeeId === id).length;
    const following = (db, id) => db.follows.filter(f => f.followerId === id).length;
    const isFollowing = (db, me, id) => db.follows.some(f => f.followerId === me && f.followeeId === id);
    const card = (db, me, u) => Object.assign(pub(u), { followers: followers(db, u.id), following: following(db, u.id), isFollowing: isFollowing(db, me, u.id), isMe: me === u.id });
    const post = (db, me, p) => ({
      id: p.id, text: p.text, createdAt: p.createdAt, author: pub(userById(db, p.userId)),
      likeCount: db.likes.filter(l => l.postId === p.id).length,
      likedByMe: db.likes.some(l => l.postId === p.id && l.userId === me),
      commentCount: db.comments.filter(c => c.postId === p.id).length
    });
    const getPostRaw = (db, id) => { const p = db.posts.find(p => p.id === Number(id)); if (!p) throw err(404, 'That post no longer exists.'); return p; };
    const newest = (a, b) => b.id - a.id;

    const api = {
      COLORS,
      register(b) {
        const db = store.load();
        const name = str(b.name, 50), handle = str(b.handle, 20).toLowerCase().replace(/^@/, ''), email = str(b.email, 120).toLowerCase(), pw = String(b.password || '');
        if (name.length < 2) throw err(400, 'Please enter your name.');
        if (!/^[a-z0-9_]{3,20}$/.test(handle)) throw err(400, 'Handle must be 3 to 20 letters, numbers or underscores.');
        if (!/^\S+@\S+\.\S+$/.test(email)) throw err(400, 'Please enter a valid email address.');
        if (pw.length < 6) throw err(400, 'Password must be at least 6 characters.');
        if (db.users.some(u => u.handle === handle)) throw err(409, 'That handle is taken. Try another one.');
        if (db.users.some(u => u.email === email)) throw err(409, 'An account with this email already exists.');
        const u = { id: next(db, 'user'), name, handle, email, bio: '', color: COLORS[db.users.length % COLORS.length], passwordHash: hash(pw), createdAt: nowIso() };
        db.users.push(u); store.save(db);
        return pub(u);
      },
      login(b) {
        const db = store.load();
        const id = str(b.email, 120).toLowerCase().replace(/^@/, '');
        const u = db.users.find(u => u.email === id || u.handle === id);
        if (!u || !verify(String(b.password || ''), u.passwordHash)) throw err(401, 'Email or password is incorrect.');
        return pub(u);
      },
      me(uid) { const u = userById(store.load(), uid); if (!u) throw err(401, 'Please log in again.'); return pub(u); },

      /* posts */
      feed(uid) {
        const db = store.load();
        const ids = new Set(db.follows.filter(f => f.followerId === uid).map(f => f.followeeId)); ids.add(uid);
        return { posts: db.posts.filter(p => ids.has(p.userId)).sort(newest).slice(0, 60).map(p => post(db, uid, p)), followingCount: ids.size - 1 };
      },
      explore(uid) { const db = store.load(); return db.posts.slice().sort(newest).slice(0, 60).map(p => post(db, uid, p)); },
      createPost(uid, b) {
        const db = store.load();
        const text = str(b.text, 400);
        if (!text) throw err(400, 'Write something before posting.');
        if (text.length > 280) throw err(400, 'Posts can be at most 280 characters.');
        const p = { id: next(db, 'post'), userId: uid, text, createdAt: nowIso() };
        db.posts.push(p); store.save(db);
        return post(db, uid, p);
      },
      getPost(uid, id) {
        const db = store.load(); const p = getPostRaw(db, id);
        return { post: post(db, uid, p), comments: db.comments.filter(c => c.postId === p.id).sort((a, b) => a.id - b.id)
          .map(c => ({ id: c.id, text: c.text, createdAt: c.createdAt, author: pub(userById(db, c.userId)), canDelete: c.userId === uid || p.userId === uid })) };
      },
      deletePost(uid, id) {
        const db = store.load(); const p = getPostRaw(db, id);
        if (p.userId !== uid) throw err(403, 'You can only delete your own posts.');
        db.posts = db.posts.filter(x => x.id !== p.id);
        db.comments = db.comments.filter(c => c.postId !== p.id);
        db.likes = db.likes.filter(l => l.postId !== p.id);
        store.save(db); return { ok: true };
      },
      toggleLike(uid, id) {
        const db = store.load(); const p = getPostRaw(db, id);
        const i = db.likes.findIndex(l => l.postId === p.id && l.userId === uid);
        if (i >= 0) db.likes.splice(i, 1); else db.likes.push({ postId: p.id, userId: uid });
        store.save(db);
        return { liked: i < 0, likeCount: db.likes.filter(l => l.postId === p.id).length };
      },
      addComment(uid, id, b) {
        const db = store.load(); const p = getPostRaw(db, id);
        const text = str(b.text, 400);
        if (!text) throw err(400, 'Write something before replying.');
        if (text.length > 280) throw err(400, 'Comments can be at most 280 characters.');
        db.comments.push({ id: next(db, 'comment'), postId: p.id, userId: uid, text, createdAt: nowIso() });
        store.save(db); return { ok: true };
      },
      deleteComment(uid, cid) {
        const db = store.load();
        const c = db.comments.find(c => c.id === Number(cid));
        if (!c) throw err(404, 'Comment not found.');
        const p = getPostRaw(db, c.postId);
        if (c.userId !== uid && p.userId !== uid) throw err(403, 'You cannot delete this comment.');
        db.comments = db.comments.filter(x => x.id !== c.id);
        store.save(db); return { ok: true };
      },

      /* profiles and follows */
      getProfile(uid, handle) {
        const db = store.load(); const u = byHandle(db, handle);
        return { user: Object.assign(card(db, uid, u), { postCount: db.posts.filter(p => p.userId === u.id).length }),
          posts: db.posts.filter(p => p.userId === u.id).sort(newest).map(p => post(db, uid, p)) };
      },
      updateProfile(uid, b) {
        const db = store.load(); const u = userById(db, uid);
        const name = str(b.name, 50);
        if (name.length < 2) throw err(400, 'Please enter your name.');
        if (b.color && !COLORS.includes(b.color)) throw err(400, 'Invalid colour.');
        u.name = name; u.bio = str(b.bio, 160); if (b.color) u.color = b.color;
        store.save(db); return pub(u);
      },
      follow(uid, handle) {
        const db = store.load(); const u = byHandle(db, handle);
        if (u.id === uid) throw err(400, 'You cannot follow yourself.');
        if (!isFollowing(db, uid, u.id)) { db.follows.push({ followerId: uid, followeeId: u.id }); store.save(db); }
        return { isFollowing: true, followers: followers(db, u.id) };
      },
      unfollow(uid, handle) {
        const db = store.load(); const u = byHandle(db, handle);
        db.follows = db.follows.filter(f => !(f.followerId === uid && f.followeeId === u.id));
        store.save(db);
        return { isFollowing: false, followers: followers(db, u.id) };
      },
      connections(uid, handle, kind) {
        const db = store.load(); const u = byHandle(db, handle);
        const ids = kind === 'following' ? db.follows.filter(f => f.followerId === u.id).map(f => f.followeeId)
          : db.follows.filter(f => f.followeeId === u.id).map(f => f.followerId);
        return ids.map(id => card(db, uid, userById(db, id)));
      },
      search(uid, q) {
        const db = store.load(); q = str(q, 40).toLowerCase().replace(/^@/, '');
        if (!q) return [];
        return db.users.filter(u => u.handle.includes(q) || u.name.toLowerCase().includes(q)).slice(0, 10).map(u => card(db, uid, u));
      },
      suggestions(uid) {
        const db = store.load();
        return db.users.filter(u => u.id !== uid && !isFollowing(db, uid, u.id))
          .map(u => card(db, uid, u)).sort((a, b) => b.followers - a.followers).slice(0, 5);
      },

      seedDemo() {
        const db = store.load();
        const mk = (name, handle, bio) => { const u = { id: next(db, 'user'), name, handle, email: handle + '@demo.com', bio, color: COLORS[db.users.length % COLORS.length], passwordHash: hash('demo123'), createdAt: nowIso() }; db.users.push(u); return u; };
        const maya = mk('Maya Okafor', 'maya', 'Product designer. Coffee first, pixels second.');
        const jonas = mk('Jonas Keller', 'jonas', 'Trail runner and amateur baker.');
        const priya = mk('Priya Nair', 'priya', 'Building small tools for small teams.');
        const leo = mk('Leo Martins', 'leo', 'Photographer. Mostly rooftops and rain.');
        const ago = m => new Date(Date.now() - m * 60000).toISOString();
        const P = (u, text, m) => { const p = { id: next(db, 'post'), userId: u.id, text, createdAt: ago(m) }; db.posts.push(p); return p; };
        const p1 = P(maya, 'Shipped the new onboarding flow today. Six screens down to three and nobody cried.', 25);
        P(jonas, 'Sourdough attempt number 14. The crumb is finally open. Worth every failed loaf.', 70);
        const p3 = P(priya, 'Hot take: the best feature of any app is a fast, boring search box.', 190);
        P(leo, 'Rain on the rooftops at 6am. Out with the camera before the city wakes up.', 340);
        P(maya, 'Reminder to myself: write the doc before the meeting, not after.', 900);
        [[maya, jonas], [maya, priya], [jonas, maya], [priya, maya], [leo, maya], [leo, priya]].forEach(([a, b]) => db.follows.push({ followerId: a.id, followeeId: b.id }));
        [[jonas, p1], [priya, p1], [leo, p1], [maya, p3]].forEach(([u, p]) => db.likes.push({ userId: u.id, postId: p.id }));
        const C = (u, p, text, m) => db.comments.push({ id: next(db, 'comment'), postId: p.id, userId: u.id, text, createdAt: ago(m) });
        C(jonas, p1, 'Three screens is the dream. Congrats!', 20); C(priya, p1, 'Would love to hear what you cut.', 12);
        store.save(db); return { ok: true };
      }
    };
    return api;
  }
  return { createCore, emptyDb, COLORS };
});
