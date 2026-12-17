/* Plainfield Goods - storefront (hash-routed single page app) */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Number(n).toFixed(2);
const stars = r => '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r));

const state = {
  products: [],
  user: null,
  cart: [],
  filters: { q: '', cat: 'All', sort: 'featured' },
  redirect: null
};
try { state.cart = JSON.parse(localStorage.getItem('pg_cart')) || []; } catch { state.cart = []; }
const saveCart = () => { localStorage.setItem('pg_cart', JSON.stringify(state.cart)); renderNav(); };
const cartCount = () => state.cart.reduce((n, i) => n + i.qty, 0);
const getProduct = id => state.products.find(p => p.id === Number(id));
const cartLines = () => state.cart.map(i => ({ ...i, product: getProduct(i.id) })).filter(l => l.product);
const cartSubtotal = () => cartLines().reduce((s, l) => s + l.product.price * l.qty, 0);

function toast(msg, isErr) {
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

function addToCart(id, qty = 1) {
  const p = getProduct(id);
  if (!p) return;
  const line = state.cart.find(i => i.id === p.id);
  const next = (line ? line.qty : 0) + qty;
  if (next > p.stock) { toast(`Only ${p.stock} in stock for ${p.name}.`, true); return false; }
  if (line) line.qty = next; else state.cart.push({ id: p.id, qty });
  saveCart();
  toast(`Added ${p.name} to your cart`);
  return true;
}

/* ---------- nav ---------- */
function renderNav() {
  const u = state.user;
  $('#nav').innerHTML = `
    <a href="#/">Shop</a>
    ${u ? `<a href="#/orders">My orders</a><span class="hello">Hi, ${esc(u.name.split(' ')[0])}</span><button id="logoutBtn">Log out</button>`
        : `<a href="#/login">Log in</a><a href="#/register">Sign up</a>`}
    <a class="cart-link" href="#/cart">Cart (${cartCount()})</a>`;
  const lb = $('#logoutBtn');
  if (lb) lb.onclick = () => { API.token.clear(); state.user = null; renderNav(); toast('You are logged out'); location.hash = '#/'; };
}

/* ---------- views ---------- */
const app = $('#app');
const tile = p => `<div class="thumb" style="background:${p.color}" aria-hidden="true">${p.emoji}</div>`;

function productCard(p) {
  return `<article class="card">
    <a href="#/product/${p.id}" aria-label="${esc(p.name)}">${tile(p)}</a>
    <div class="card-body">
      <span class="cat">${esc(p.category)}</span>
      <h3><a href="#/product/${p.id}">${esc(p.name)}</a></h3>
      <span class="stars" title="${p.rating} out of 5">${stars(p.rating)} <span class="muted">${p.rating}</span></span>
      <div class="row"><span class="price">${money(p.price)}</span>
        ${p.stock > 0 ? `<button class="btn small" data-add="${p.id}">Add to cart</button>` : `<span class="stock-out">Sold out</span>`}
      </div>
    </div></article>`;
}

function viewHome() {
  const cats = ['All', ...new Set(state.products.map(p => p.category))];
  const f = state.filters;
  app.innerHTML = `
    <section class="hero">
      <div>
        <h1>Everyday things, well made.</h1>
        <p>Kitchen tools, desk gear and home goods chosen to last. Free shipping on orders over $100.</p>
        <a class="btn" href="#catalog">Browse products</a>
      </div>
      <div class="hero-tiles" aria-hidden="true">
        ${state.products.slice(0, 6).map(p => `<div style="background:${p.color}">${p.emoji}</div>`).join('')}
      </div>
    </section>
    <h2 id="catalog">All products</h2>
    <div class="filters">
      <div class="chips" role="group" aria-label="Categories">
        ${cats.map(c => `<button class="chip" data-cat="${esc(c)}" aria-pressed="${f.cat === c}">${esc(c)}</button>`).join('')}
      </div>
      <input id="q" type="search" placeholder="Search products" aria-label="Search products" value="${esc(f.q)}">
      <select id="sort" aria-label="Sort products">
        <option value="featured">Featured</option>
        <option value="price-asc">Price: low to high</option>
        <option value="price-desc">Price: high to low</option>
        <option value="rating">Top rated</option>
      </select>
    </div>
    <div id="grid" class="grid"></div>`;
  $('#sort').value = f.sort;
  drawGrid();
  $('#q').oninput = e => { f.q = e.target.value; drawGrid(); };
  $('#sort').onchange = e => { f.sort = e.target.value; drawGrid(); };
  app.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
    f.cat = b.dataset.cat;
    app.querySelectorAll('[data-cat]').forEach(x => x.setAttribute('aria-pressed', x.dataset.cat === f.cat));
    drawGrid();
  });
}

function drawGrid() {
  const f = state.filters;
  let list = state.products.filter(p => (f.cat === 'All' || p.category === f.cat) &&
    (p.name + ' ' + p.description + ' ' + p.category).toLowerCase().includes(f.q.trim().toLowerCase()));
  if (f.sort === 'price-asc') list.sort((a, b) => a.price - b.price);
  if (f.sort === 'price-desc') list.sort((a, b) => b.price - a.price);
  if (f.sort === 'rating') list.sort((a, b) => b.rating - a.rating);
  const g = $('#grid');
  g.innerHTML = list.length ? list.map(productCard).join('') :
    `<div class="empty" style="grid-column:1/-1"><h3>No products match</h3><p class="muted">Try a different search or category.</p></div>`;
  bindAdd(g);
}

function bindAdd(root) {
  root.querySelectorAll('[data-add]').forEach(b => b.onclick = () => addToCart(Number(b.dataset.add)));
}

function viewProduct(id) {
  const p = getProduct(id);
  if (!p) return viewNotFound();
  let qty = 1;
  const stockText = p.stock === 0 ? '<span class="stock-out">Sold out</span>' :
    p.stock <= 10 ? `<span class="stock-low">Only ${p.stock} left</span>` : '<span class="stock-ok">In stock</span>';
  const related = state.products.filter(x => x.category === p.category && x.id !== p.id).slice(0, 4);
  app.innerHTML = `
    <div class="crumbs"><a href="#/">Shop</a> / ${esc(p.category)} / ${esc(p.name)}</div>
    <section class="detail">
      ${tile(p)}
      <div>
        <span class="cat">${esc(p.category)}</span>
        <h1>${esc(p.name)}</h1>
        <span class="stars">${stars(p.rating)} <span class="muted">${p.rating} / 5</span></span>
        <div class="price">${money(p.price)}</div>
        <p>${esc(p.description)}</p>
        <ul class="specs">${p.specs.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
        <div>${stockText}</div>
        ${p.stock > 0 ? `<div class="buy">
          <div class="qty"><button id="minus" aria-label="Decrease quantity">−</button><span id="qv">1</span><button id="plus" aria-label="Increase quantity">+</button></div>
          <button class="btn" id="addBtn">Add to cart</button>
          <button class="btn secondary" id="buyBtn">Buy now</button>
        </div>` : ''}
      </div>
    </section>
    ${related.length ? `<section class="related"><h2>More in ${esc(p.category)}</h2><div class="grid">${related.map(productCard).join('')}</div></section>` : ''}`;
  if (p.stock > 0) {
    const set = n => { qty = Math.min(p.stock, Math.max(1, n)); $('#qv').textContent = qty; };
    $('#minus').onclick = () => set(qty - 1);
    $('#plus').onclick = () => set(qty + 1);
    $('#addBtn').onclick = () => addToCart(p.id, qty);
    $('#buyBtn').onclick = () => { if (addToCart(p.id, qty)) location.hash = '#/cart'; };
  }
  bindAdd(app);
}

function viewCart() {
  const lines = cartLines();
  if (!lines.length) {
    app.innerHTML = `<h1>Your cart</h1><div class="empty"><h3>Your cart is empty</h3><p class="muted">Add something you like and it will show up here.</p><a class="btn" href="#/">Browse products</a></div>`;
    return;
  }
  const t = API.totals(cartSubtotal());
  app.innerHTML = `
    <h1>Your cart</h1>
    <div class="two">
      <section class="panel">
        ${lines.map(l => `
          <div class="line-item">
            <a href="#/product/${l.product.id}">${tile(l.product)}</a>
            <div>
              <h3><a href="#/product/${l.product.id}">${esc(l.product.name)}</a></h3>
              <div class="muted">${money(l.product.price)} each</div>
              <button class="link-btn" data-remove="${l.id}">Remove</button>
            </div>
            <div style="text-align:right">
              <div class="qty"><button data-dec="${l.id}" aria-label="Decrease quantity">−</button><span>${l.qty}</span><button data-inc="${l.id}" aria-label="Increase quantity">+</button></div>
              <div class="price" style="margin-top:6px">${money(l.product.price * l.qty)}</div>
            </div>
          </div>`).join('')}
      </section>
      <aside class="panel">
        <h2>Order summary</h2>
        <div class="sum-row"><span>Subtotal</span><span>${money(t.subtotal)}</span></div>
        <div class="sum-row"><span>Shipping</span><span>${t.shipping ? money(t.shipping) : 'Free'}</span></div>
        <div class="sum-row"><span>Tax (8%)</span><span>${money(t.tax)}</span></div>
        <div class="sum-row total"><span>Total</span><span>${money(t.total)}</span></div>
        ${t.shipping ? `<p class="muted" style="font-size:.88rem">Add ${money(100 - t.subtotal)} more for free shipping.</p>` : ''}
        <a class="btn block" href="#/checkout">Go to checkout</a>
      </aside>
    </div>`;
  app.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => { state.cart = state.cart.filter(i => i.id !== +b.dataset.remove); saveCart(); viewCart(); });
  app.querySelectorAll('[data-inc]').forEach(b => b.onclick = () => {
    const line = state.cart.find(i => i.id === +b.dataset.inc);
    if (line.qty + 1 > getProduct(line.id).stock) return toast('That is all we have in stock.', true);
    line.qty++; saveCart(); viewCart();
  });
  app.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => {
    const line = state.cart.find(i => i.id === +b.dataset.dec);
    line.qty--; if (line.qty <= 0) state.cart = state.cart.filter(i => i !== line);
    saveCart(); viewCart();
  });
}

function viewAuth(kind) {
  const reg = kind === 'register';
  app.innerHTML = `
    <section class="panel auth">
      <h1>${reg ? 'Create your account' : 'Log in'}</h1>
      <div id="err"></div>
      <form id="authForm" novalidate>
        ${reg ? `<div class="group"><label for="name">Full name</label><input class="field" id="name" autocomplete="name" required></div>` : ''}
        <div class="group"><label for="email">Email</label><input class="field" id="email" type="email" autocomplete="email" required></div>
        <div class="group"><label for="password">Password${reg ? ' (6+ characters)' : ''}</label><input class="field" id="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required></div>
        <button class="btn block" type="submit">${reg ? 'Create account' : 'Log in'}</button>
      </form>
      <p class="muted">${reg ? 'Already have an account? <a href="#/login"><u>Log in</u></a>' : 'New here? <a href="#/register"><u>Create an account</u></a>'}</p>
    </section>`;
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const body = { email: $('#email').value, password: $('#password').value };
      if (reg) body.name = $('#name').value;
      const res = await (reg ? API.register(body) : API.login(body));
      API.token.set(res.token); state.user = res.user; renderNav();
      toast(reg ? 'Welcome, ' + res.user.name.split(' ')[0] + '!' : 'Welcome back, ' + res.user.name.split(' ')[0]);
      const go = state.redirect || '#/'; state.redirect = null; location.hash = go;
    } catch (err) {
      $('#err').innerHTML = `<div class="error" role="alert">${esc(err.message)}</div>`;
      btn.disabled = false;
    }
  };
}

function viewCheckout() {
  const lines = cartLines();
  if (!lines.length) { location.hash = '#/cart'; return; }
  if (!state.user) { state.redirect = '#/checkout'; toast('Log in to place your order'); location.hash = '#/login'; return; }
  const t = API.totals(cartSubtotal());
  app.innerHTML = `
    <h1>Checkout</h1>
    <div class="two">
      <form class="panel" id="coForm" novalidate>
        <h2>Shipping details</h2>
        <div id="err"></div>
        <div class="grid2">
          <div class="group"><label for="fullName">Full name</label><input class="field" id="fullName" value="${esc(state.user.name)}" required></div>
          <div class="group"><label for="phone">Phone</label><input class="field" id="phone" type="tel" required></div>
        </div>
        <div class="group"><label for="address">Street address</label><input class="field" id="address" required></div>
        <div class="grid2">
          <div class="group"><label for="city">City</label><input class="field" id="city" required></div>
          <div class="group"><label for="zip">ZIP / postal code</label><input class="field" id="zip" required></div>
        </div>
        <h2 style="margin-top:12px">Payment</h2>
        <label class="radio"><input type="radio" name="pay" value="cod" checked> Pay when it arrives</label>
        <label class="radio"><input type="radio" name="pay" value="card"> Card (demo, nothing is charged)</label>
        <div id="cardBox" hidden>
          <div class="group"><label for="cardNo">Card number</label><input class="field" id="cardNo" inputmode="numeric" placeholder="4242 4242 4242 4242" autocomplete="off"></div>
          <div class="grid2">
            <div class="group"><label for="exp">Expiry (MM/YY)</label><input class="field" id="exp" placeholder="08/29" autocomplete="off"></div>
            <div class="group"><label for="cvc">CVC</label><input class="field" id="cvc" inputmode="numeric" autocomplete="off"></div>
          </div>
          <p class="muted" style="font-size:.88rem;margin-top:-6px">Card details are checked in your browser and are never saved.</p>
        </div>
        <button class="btn block" id="placeBtn" type="submit">Place order · ${money(t.total)}</button>
      </form>
      <aside class="panel">
        <h2>Your items</h2>
        ${lines.map(l => `<div class="sum-row"><span>${l.product.emoji} ${esc(l.product.name)} × ${l.qty}</span><span>${money(l.product.price * l.qty)}</span></div>`).join('')}
        <div class="sum-row" style="margin-top:8px"><span>Subtotal</span><span>${money(t.subtotal)}</span></div>
        <div class="sum-row"><span>Shipping</span><span>${t.shipping ? money(t.shipping) : 'Free'}</span></div>
        <div class="sum-row"><span>Tax (8%)</span><span>${money(t.tax)}</span></div>
        <div class="sum-row total"><span>Total</span><span>${money(t.total)}</span></div>
      </aside>
    </div>`;
  app.querySelectorAll('[name=pay]').forEach(r => r.onchange = () => { $('#cardBox').hidden = $('[name=pay]:checked').value !== 'card'; });
  $('#coForm').onsubmit = async e => {
    e.preventDefault();
    const showErr = m => { $('#err').innerHTML = `<div class="error" role="alert">${esc(m)}</div>`; window.scrollTo({ top: 0 }); };
    const pay = $('[name=pay]:checked').value;
    const shipping = Object.fromEntries(['fullName', 'phone', 'address', 'city', 'zip'].map(k => [k, $('#' + k).value.trim()]));
    if (Object.values(shipping).some(v => !v)) return showErr('Please complete all shipping fields.');
    if (pay === 'card') {
      if (!/^\d{13,19}$/.test($('#cardNo').value.replace(/\s/g, ''))) return showErr('Enter a valid card number.');
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test($('#exp').value.trim())) return showErr('Enter the expiry as MM/YY.');
      if (!/^\d{3,4}$/.test($('#cvc').value.trim())) return showErr('Enter the 3 or 4 digit CVC.');
    }
    const btn = $('#placeBtn'); btn.disabled = true; btn.textContent = 'Placing order…';
    try {
      const order = await API.createOrder({ items: state.cart, shipping, paymentMethod: pay });
      state.cart = []; saveCart();
      state.products = await API.products(); // refresh stock
      location.hash = '#/order/' + order.id;
    } catch (err) {
      if (err.status === 401) { API.token.clear(); state.user = null; renderNav(); state.redirect = '#/checkout'; location.hash = '#/login'; return; }
      showErr(err.message); btn.disabled = false; btn.textContent = `Place order · ${money(t.total)}`;
    }
  };
}

async function viewOrderDone(id) {
  if (!state.user) { location.hash = '#/login'; return; }
  try {
    const o = (await API.orders()).find(o => o.id === Number(id));
    if (!o) return viewNotFound();
    app.innerHTML = `<section class="panel success">
      <div class="tick" aria-hidden="true">✓</div>
      <h1>Thank you, your order is placed</h1>
      <p class="muted">Order #${o.id}. We will ship to ${esc(o.shipping.address)}, ${esc(o.shipping.city)}.</p>
      <div style="text-align:left;margin:18px 0">${orderItems(o)}</div>
      <a class="btn" href="#/orders">View my orders</a> <a class="btn ghost" href="#/">Keep shopping</a></section>`;
  } catch (e) { viewNotFound(e.message); }
}

function orderItems(o) {
  return o.items.map(i => `<div class="sum-row"><span>${i.emoji} ${esc(i.name)} × ${i.qty}</span><span>${money(i.price * i.qty)}</span></div>`).join('') +
    `<div class="sum-row total"><span>Total</span><span>${money(o.total)}</span></div>`;
}

async function viewOrders() {
  if (!state.user) { state.redirect = '#/orders'; location.hash = '#/login'; return; }
  app.innerHTML = '<h1>My orders</h1><p class="muted">Loading…</p>';
  try {
    const orders = await API.orders();
    app.innerHTML = '<h1>My orders</h1>' + (orders.length ? orders.map(o => `
      <section class="panel order">
        <div class="order-head"><strong>Order #${o.id}</strong><span class="muted">${new Date(o.createdAt).toLocaleString()}</span><span class="status">${esc(o.status)}</span></div>
        ${o.items.map(i => `<div class="sum-row"><span>${i.emoji} ${esc(i.name)} × ${i.qty}</span><span>${money(i.price * i.qty)}</span></div>`).join('')}
        <div class="sum-row total"><span>Total (${o.paymentMethod === 'cod' ? 'pay on delivery' : 'card'})</span><span>${money(o.total)}</span></div>
        <div class="muted" style="font-size:.9rem">Ships to ${esc(o.shipping.fullName)}, ${esc(o.shipping.address)}, ${esc(o.shipping.city)} ${esc(o.shipping.zip)}</div>
      </section>`).join('') :
      `<div class="empty"><h3>No orders yet</h3><p class="muted">Your orders will appear here after checkout.</p><a class="btn" href="#/">Start shopping</a></div>`);
  } catch (e) { app.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

function viewNotFound(msg) {
  app.innerHTML = `<div class="empty"><h2>${esc(msg || 'We could not find that page')}</h2><a class="btn" href="#/">Back to the shop</a></div>`;
}

/* ---------- router ---------- */
function route() {
  const [, page, arg] = (location.hash || '#/').split('/');
  window.scrollTo({ top: 0 });
  if (!page || page === '') return viewHome();
  switch (page) {
    case 'product': return viewProduct(arg);
    case 'cart': return viewCart();
    case 'checkout': return viewCheckout();
    case 'login': return viewAuth('login');
    case 'register': return viewAuth('register');
    case 'orders': return viewOrders();
    case 'order': return viewOrderDone(arg);
    default: return viewNotFound();
  }
}

/* ---------- start ---------- */
(async function init() {
  app.innerHTML = '<p class="muted">Loading the shop…</p>';
  await API.detect();
  $('#modeBadge').textContent = API.mode === 'server' ? 'Connected to Express server and database' : 'Demo mode: data saved in this browser';
  try { state.products = await API.products(); } catch (e) { app.innerHTML = `<div class="error">Could not load products: ${esc(e.message)}</div>`; return; }
  if (API.token.get()) { try { state.user = (await API.me()).user; } catch { API.token.clear(); } }
  renderNav();
  window.addEventListener('hashchange', route);
  route();
})();
