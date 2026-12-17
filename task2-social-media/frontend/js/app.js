/* Pebble - single page app (hash router) */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { user: null, reload: null, redirect: null };
const initials = n => n.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const avatar = (u, cls = '') => `<a href="#/u/${esc(u.handle)}" class="avatar ${cls}" style="background:${u.color}" aria-label="${esc(u.name)}">${esc(initials(u.name))}</a>`;
const go = h => { location.hash = h; };
function ago(iso) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso)) / 1000));
  if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h';
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function toast(msg, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; $('#toasts').appendChild(t); setTimeout(() => t.remove(), 3500); }
const linkify = t => esc(t).replace(/@([a-z0-9_]{3,20})/gi, (m, h) => `<a href="#/u/${h.toLowerCase()}">@${h}</a>`);

function openModal(html) {
  const m = $('#modal'); m.innerHTML = `<div class="backdrop"></div><div class="card dialog" role="dialog" aria-modal="true">${html}</div>`; m.hidden = false;
  document.body.classList.add('noscroll'); $('.backdrop', m).onclick = closeModal;
  const f = $('[autofocus]', m); if (f) f.focus(); return $('.dialog', m);
}
function closeModal() { $('#modal').hidden = true; $('#modal').innerHTML = ''; document.body.classList.remove('noscroll'); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

/* ---------- shared pieces ---------- */
function renderNav() {
  const nav = $('#nav'), u = state.user, cur = (location.hash || '#/').split('/')[1] || '';
  nav.innerHTML = u ? `
    <a href="#/" ${cur === '' ? 'aria-current="page"' : ''}>Home</a>
    <a href="#/explore" ${cur === 'explore' ? 'aria-current="page"' : ''}>Explore</a>
    <a href="#/u/${esc(u.handle)}" ${cur === 'u' ? 'aria-current="page"' : ''}>Profile</a>
    <button id="logoutBtn">Log out</button>` : '';
  const b = $('#logoutBtn'); if (b) b.onclick = () => { API.clearToken(); state.user = null; renderNav(); go('#/login'); };
}
function postHtml(p, full) {
  const mine = state.user && p.author.id === state.user.id;
  return `<article class="post" data-id="${p.id}">${avatar(p.author)}
    <div class="pbody"><div class="phead"><a class="name" href="#/u/${esc(p.author.handle)}">${esc(p.author.name)}</a>
      <span class="muted small">@${esc(p.author.handle)} · ${ago(p.createdAt)}</span><span class="sp"></span>
      ${mine ? `<button class="x" data-delpost="${p.id}" aria-label="Delete post">Delete</button>` : ''}</div>
      <div class="ptext" ${full ? '' : `data-open="${p.id}"`}>${linkify(p.text)}</div>
      <div class="pacts"><button class="act ${p.likedByMe ? 'on' : ''}" data-like="${p.id}" aria-pressed="${p.likedByMe}" aria-label="${p.likedByMe ? 'Unlike' : 'Like'}">${p.likedByMe ? '♥' : '♡'} ${p.likeCount}</button>
        <a class="act" href="#/post/${p.id}" aria-label="${p.commentCount} comments">💬 ${p.commentCount}</a></div></div></article>`;
}
const postList = (posts, empty) => posts.length ? `<div class="stackc">${posts.map(p => postHtml(p)).join('')}</div>` : `<div class="empty">${empty}</div>`;
function followBtn(u) {
  if (u.isMe) return '';
  return `<button class="btn small ${u.isFollowing ? 'following' : ''}" data-follow="${esc(u.handle)}" data-state="${u.isFollowing ? 1 : 0}" aria-pressed="${u.isFollowing}">${u.isFollowing ? 'Following' : 'Follow'}</button>`;
}
const userRow = u => `<div class="urow">${avatar(u, 'sm')}<div class="info"><a href="#/u/${esc(u.handle)}">${esc(u.name)}</a><div class="muted small">@${esc(u.handle)} · ${u.followers} follower${u.followers === 1 ? '' : 's'}</div></div>${followBtn(u)}</div>`;
function composer(onPosted) {
  return `<form class="card composer-card" id="postForm"><div class="composer">${avatar(state.user, '')}
    <textarea id="postText" rows="2" maxlength="280" placeholder="What is on your mind?" aria-label="Write a post"></textarea></div>
    <div class="crow"><span class="count" id="count">280</span><button class="btn" type="submit" id="postBtn" disabled>Post</button></div></form>`;
}
function bindComposer() {
  const ta = $('#postText'), btn = $('#postBtn'), cnt = $('#count');
  ta.oninput = () => { const left = 280 - ta.value.length; cnt.textContent = left; cnt.classList.toggle('warn', left < 20); btn.disabled = !ta.value.trim(); };
  $('#postForm').onsubmit = async e => {
    e.preventDefault(); btn.disabled = true;
    try { await API.createPost({ text: ta.value }); ta.value = ''; cnt.textContent = 280; toast('Posted'); state.reload(); }
    catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

/* ---------- global click handling (like, follow, delete, open) ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-like],[data-follow],[data-delpost],[data-delcomment],[data-open],[data-conn]');
  if (!t) return;
  try {
    if (t.dataset.like) { await API.toggleLike(t.dataset.like); }
    else if (t.dataset.follow) { await (t.dataset.state === '1' ? API.unfollow(t.dataset.follow) : API.follow(t.dataset.follow)); }
    else if (t.dataset.delpost) { if (!confirm('Delete this post?')) return; await API.deletePost(t.dataset.delpost); toast('Post deleted'); if (location.hash.startsWith('#/post/')) { go('#/'); return; } }
    else if (t.dataset.delcomment) { await API.deleteComment(t.dataset.delcomment); }
    else if (t.dataset.open) { if (e.target.closest('a')) return; go('#/post/' + t.dataset.open); return; }
    else if (t.dataset.conn) { return showConnections(t.dataset.conn.split(':')[0], t.dataset.conn.split(':')[1]); }
    state.reload && state.reload();
    if (!$('#modal').hidden && t.dataset.follow) { const [h, k] = (state.connCtx || '').split(':'); if (h) showConnections(h, k, true); }
  } catch (err) { toast(err.message, true); }
});
async function showConnections(handle, kind, quiet) {
  state.connCtx = handle + ':' + kind;
  const list = await API.connections(handle, kind);
  const html = `<h2>${kind === 'followers' ? 'Followers' : 'Following'}</h2>${list.length ? list.map(userRow).join('') : '<p class="muted">Nobody here yet.</p>'}<div class="mfoot"><button class="btn ghost" id="mClose">Close</button></div>`;
  if (quiet && !$('#modal').hidden) { $('#modal .dialog').innerHTML = html; } else openModal(html);
  $('#mClose').onclick = () => { state.connCtx = null; closeModal(); };
}

/* ---------- views ---------- */
async function sidebar() {
  const box = $('#side'); if (!box) return;
  try {
    const s = await API.suggestions();
    box.innerHTML = `<h2>Who to follow</h2>${s.length ? s.map(userRow).join('') : '<p class="muted small">You follow everyone. Nice.</p>'}`;
  } catch {}
}
async function viewFeed() {
  $('#app').innerHTML = `<div class="cols"><div class="stackc" id="main">${composer()}<div id="list"><p class="muted">Loading…</p></div></div><aside class="side card" id="side"></aside></div>`;
  bindComposer();
  state.reload = async () => {
    const { posts, followingCount } = await API.feed();
    $('#list').innerHTML = postList(posts, followingCount ? 'No posts yet. Say something!' : '<h2>Your feed is quiet</h2><p class="muted">Follow a few people (see the list on the right) or write your first post.</p>');
    sidebar();
  };
  await state.reload();
}
async function viewExplore() {
  $('#app').innerHTML = `<div class="stackc"><h1>Explore</h1><input class="search" id="search" type="search" placeholder="Search people by name or @handle" aria-label="Search people"><div id="results"></div><div id="list"><p class="muted">Loading…</p></div></div>`;
  let timer; const input = $('#search');
  const runSearch = async () => {
    const q = input.value.trim();
    $('#results').innerHTML = q ? `<div class="card">${(await API.search(q)).map(userRow).join('') || '<p class="muted">No people found.</p>'}</div>` : '';
  };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(runSearch, 200); };
  state.reload = async () => { $('#list').innerHTML = postList(await API.explore(), 'Nothing here yet.'); if (input.value.trim()) runSearch(); };
  await state.reload();
}
async function viewProfile(handle) {
  $('#app').innerHTML = `<div class="stackc"><div id="head"></div><div id="list"></div></div>`;
  state.reload = async () => {
    const { user: u, posts } = await API.getProfile(handle);
    $('#head').innerHTML = `<div class="card profile">${avatar(u, 'lg')}<div class="info"><h1>${esc(u.name)}</h1><div class="muted">@${esc(u.handle)}</div>
      <p>${u.bio ? esc(u.bio) : '<span class="muted">No bio yet.</span>'}</p>
      <div class="stats"><span><b>${u.postCount}</b> posts</span><button data-conn="${esc(u.handle)}:followers"><b>${u.followers}</b> followers</button><button data-conn="${esc(u.handle)}:following"><b>${u.following}</b> following</button></div>
      <div class="muted small">Joined ${new Date(u.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div></div>
      <div>${u.isMe ? '<button class="btn ghost" id="editProfile">Edit profile</button>' : followBtn(u)}</div></div>`;
    $('#list').innerHTML = postList(posts, u.isMe ? 'You have not posted yet.' : `${esc(u.name)} has not posted yet.`);
    const eb = $('#editProfile'); if (eb) eb.onclick = () => editProfile(u);
  };
  try { await state.reload(); } catch (e) { $('#app').innerHTML = `<div class="empty"><h2>${esc(e.message)}</h2><a class="btn" href="#/">Back home</a></div>`; }
}
function editProfile(u) {
  const d = openModal(`<h2>Edit profile</h2><div id="err"></div><form id="pf">
    <label>Name<input id="pName" maxlength="50" value="${esc(u.name)}" autofocus></label>
    <label>Bio<textarea id="pBio" rows="3" maxlength="160">${esc(u.bio)}</textarea></label>
    <div class="small" style="font-weight:600">Avatar colour</div>
    <div class="swatches">${SocialCore.COLORS.map(c => `<label><input type="radio" name="color" value="${c}" ${c === u.color ? 'checked' : ''}><span style="background:${c}" title="${c}"></span></label>`).join('')}</div>
    <div class="mfoot"><button type="button" class="btn ghost" id="cancel">Cancel</button><button class="btn" type="submit">Save</button></div></form>`);
  $('#cancel', d).onclick = closeModal;
  $('#pf', d).onsubmit = async e => {
    e.preventDefault();
    try { state.user = Object.assign(state.user, await API.updateProfile({ name: $('#pName').value, bio: $('#pBio').value, color: $('[name=color]:checked').value })); closeModal(); toast('Profile saved'); renderNav(); state.reload(); }
    catch (err) { $('#err').innerHTML = `<div class="error" role="alert">${esc(err.message)}</div>`; }
  };
}
async function viewPost(id) {
  $('#app').innerHTML = `<div class="stackc"><a class="muted" href="javascript:history.back()">← Back</a><div id="postBox"></div></div>`;
  state.reload = async () => {
    const { post, comments } = await API.getPost(id);
    $('#postBox').innerHTML = `<div class="stackc">${postHtml(post, true)}
      <form class="card" id="cForm"><label for="cText" class="small">Reply to @${esc(post.author.handle)}</label><textarea id="cText" rows="2" maxlength="280" placeholder="Write a reply" style="width:100%;border:1px solid var(--line);border-radius:10px;padding:10px 12px"></textarea>
        <div class="crow"><button class="btn" type="submit">Reply</button></div></form>
      ${comments.length ? comments.map(c => `<div class="post">${avatar(c.author, 'sm')}<div class="pbody"><div class="phead"><a class="name" href="#/u/${esc(c.author.handle)}">${esc(c.author.name)}</a><span class="muted small">@${esc(c.author.handle)} · ${ago(c.createdAt)}</span><span class="sp"></span>${c.canDelete ? `<button class="x" data-delcomment="${c.id}">Delete</button>` : ''}</div><div class="ptext">${linkify(c.text)}</div></div></div>`).join('') : '<p class="muted">No replies yet. Be the first.</p>'}</div>`;
    $('#cForm').onsubmit = async e => {
      e.preventDefault();
      try { await API.addComment(id, { text: $('#cText').value }); toast('Reply posted'); state.reload(); } catch (err) { toast(err.message, true); }
    };
  };
  try { await state.reload(); } catch (e) { $('#app').innerHTML = `<div class="empty"><h2>${esc(e.message)}</h2><a class="btn" href="#/">Back home</a></div>`; }
}
function viewAuth(kind) {
  const reg = kind === 'register'; state.reload = null;
  $('#app').innerHTML = `<section class="card auth"><h1>${reg ? 'Join Pebble' : 'Log in to Pebble'}</h1><div id="err"></div>
    <form id="af" novalidate>
      ${reg ? '<label>Full name<input id="name" autocomplete="name" autofocus></label><label>Handle<input id="handle" placeholder="e.g. sam_k" autocapitalize="none" autocomplete="username"></label>' : ''}
      <label>Email${reg ? '' : ' or @handle'}<input id="email" ${reg ? 'type="email"' : ''} autocomplete="email" ${reg ? '' : 'autofocus'}></label>
      <label>Password${reg ? ' (6+ characters)' : ''}<input id="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      <button class="btn block" type="submit">${reg ? 'Create account' : 'Log in'}</button></form>
    <p class="muted">${reg ? 'Already a member? <a href="#/login"><u>Log in</u></a>' : 'New here? <a href="#/register"><u>Create an account</u></a>'}</p>
    ${reg ? '' : `<div class="demo"><span class="small muted">Try a demo account:</span><div class="row"><button class="btn ghost small" data-demo="maya@demo.com">Maya</button><button class="btn ghost small" data-demo="jonas@demo.com">Jonas</button><button class="btn ghost small" data-demo="priya@demo.com">Priya</button></div></div>`}</section>`;
  const submit = async body => {
    try {
      state.user = await (reg ? API.register(body) : API.login(body));
      renderNav(); toast(reg ? 'Welcome to Pebble!' : 'Welcome back, ' + state.user.name.split(' ')[0]);
      const to = state.redirect || '#/'; state.redirect = null; go(to); if (location.hash === to) route();
    } catch (e) { $('#err').innerHTML = `<div class="error" role="alert">${esc(e.message)}</div>`; }
  };
  $('#af').onsubmit = e => { e.preventDefault(); const b = { email: $('#email').value, password: $('#password').value }; if (reg) { b.name = $('#name').value; b.handle = $('#handle').value; } submit(b); };
  $$('[data-demo]').forEach(b => b.onclick = () => submit({ email: b.dataset.demo, password: 'demo123' }));
}

/* ---------- router ---------- */
async function route() {
  const parts = (location.hash || '#/').replace(/^#\/?/, '').split('/').filter(Boolean), page = parts[0] || '';
  closeModal(); renderNav();
  if (!state.user && page !== 'login' && page !== 'register') { state.redirect = location.hash || '#/'; go('#/login'); if (location.hash === '#/login') viewAuth('login'); return; }
  if (state.user && (page === 'login' || page === 'register')) { go('#/'); return; }
  window.scrollTo({ top: 0 });
  try {
    if (page === 'login' || page === 'register') return viewAuth(page);
    if (page === 'explore') return await viewExplore();
    if (page === 'u' && parts[1]) return await viewProfile(decodeURIComponent(parts[1]));
    if (page === 'post' && parts[1]) return await viewPost(parts[1]);
    return await viewFeed();
  } catch (e) { if (e.status === 401) { API.clearToken(); state.user = null; go('#/login'); } else toast(e.message, true); }
}
(async function init() {
  await API.detect();
  $('#modeBadge').textContent = API.mode === 'server' ? 'Connected to Express server and database' : 'Demo mode: data saved in this browser';
  if (API.hasToken()) { try { state.user = await API.me(); } catch { API.clearToken(); } }
  window.addEventListener('hashchange', route); route();
})();
