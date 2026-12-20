'use strict';
/* سفرة - واجهة الموقع (صفحة واحدة بدون مكتبات) */

// ---------- أدوات ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${(+n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`;
const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const STATUS = {
  new: ['بانتظار موافقة الأسرة', 'gold'], accepted: ['تم القبول', 'blue'], preparing: ['قيد التجهيز', 'blue'],
  ready: ['جاهز للاستلام', 'blue'], on_the_way: ['في الطريق مع المندوب', 'blue'], delivered: ['تم التسليم', ''], rejected: ['مرفوض', 'red'], cancelled: ['ملغي', 'red'],
};
const FLOW = ['new', 'accepted', 'preparing', 'ready', 'delivered'];
const ACTION_LABEL = { accepted: 'قبول الطلب', rejected: 'رفض', preparing: 'بدء التجهيز', ready: 'الطلب جاهز', delivered: 'تم التسليم', cancelled: 'إلغاء' };
const fmtDay = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const fmtShortDay = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'short', timeZone: 'UTC' });
const fmtShortDate = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateOf = (ds) => new Date(ds + 'T00:00:00Z');
const fmtTime = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; };
const fmtSlot = (s) => s.split('-').map(fmtTime).join(' – ');
const stars = (n) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));
const waLink = (p) => { let d = p.replace(/\D/g, ''); if (d.startsWith('0')) d = '966' + d.slice(1); return `https://wa.me/${d}`; };

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

async function api(url, method = 'GET', body) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (method !== 'GET') { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body || {}); }
  let res;
  try { res = await fetch(url, opt); } catch { throw new Error('تعذّر الاتصال بالخادم، تأكد من الإنترنت'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'صار خطأ، حاول مرة ثانية');
  return data;
}

// ---------- الحالة ----------
const state = { meta: null, me: null, cat: '', city: localStorage.getItem('sufra_city') || '', sort: '', q: '', timer: null, co: {}, days: [], dash: { tab: 'orders', filter: 'active', edit: null } };
const loadCart = () => { try { return JSON.parse(localStorage.getItem('sufra_cart')) || { family_id: null, family_name: '', items: [] }; } catch { return { family_id: null, family_name: '', items: [] }; } };
let cart = loadCart();
const saveCart = () => { localStorage.setItem('sufra_cart', JSON.stringify(cart)); updateCartBar(); };
const cartCount = () => cart.items.reduce((s, i) => s + i.qty, 0);
const cartSubtotal = () => cart.items.reduce((s, i) => s + i.qty * i.price, 0);
const cartLead = () => cart.items.reduce((m, i) => Math.max(m, i.prep), 0);
const qtyOf = (fid, pid) => (cart.family_id === fid ? cart.items.filter((i) => i.id === pid).reduce((t, i) => t + i.qty, 0) : 0);

function changeCart(family, p, delta) {
  if (cart.family_id !== family.id) {
    if (cart.items.length && !confirm('عندك سلة من أسرة ثانية. تبي تفرّغها وتبدأ سلة جديدة من هذي الأسرة؟')) return false;
    cart = { family_id: family.id, family_name: family.name, items: [] };
  }
  let it = cart.items.find((i) => i.id === p.id && !i.opt);
  if (!it) { if (delta < 0) return false; it = { id: p.id, name: p.name, price: p.price, emoji: p.emoji, image_v: p.image_v, prep: p.prep_hours, qty: 0 }; cart.items.push(it); }
  it.qty = Math.max(0, Math.min(50, it.qty + delta));
  cart.items = cart.items.filter((i) => i.qty > 0);
  if (!cart.items.length) cart = { family_id: null, family_name: '', items: [] };
  saveCart();
  return true;
}

function updateCartBar() {
  const onCart = location.hash.startsWith('#/cart');
  const n = cartCount();
  $('#cartbar').innerHTML = n && !onCart
    ? `<div class="cartbar"><a href="#/cart"><span>🛒 عرض السلة (${n})</span><span>${money(cartSubtotal())}</span></a></div>` : '';
}

function renderNav() {
  $('#nav').innerHTML = `<button type="button" class="locbtn" data-act="pickcity">📍 ${esc(state.city || 'كل المدن')} ▾</button>` + (state.me ? '<a href="#/dashboard">لوحة التحكم</a>' : '') + '<a href="#/support">💬</a>';
}

const view = (html) => { $('#app').innerHTML = html; };
const errBox = (m) => `<div class="err">${esc(m)}</div>`;
const loading = () => view('<div class="empty"><div class="big">⏳</div>جاري التحميل...</div>');

// ---------- الرئيسية ----------
async function viewHome() {
  const cats = Object.entries(state.meta.categories);
  view(`
    <section class="hero">
      <h1>أكل بيتي، حلويات، عطور وحرف... من أسر منتجة لين بابك</h1>
      <p>اطلب مسبقاً وحدد وقت الاستلام اللي يناسبك، وادعم الأسر المنتجة مباشرة بدون عمولات مرهقة.</p>
      <form class="search" data-form="search"><input id="q" type="search" placeholder="دوّر على أكلة أو منتج أو أسرة..." value="${esc(state.q)}"><button class="btn gold" type="submit">بحث</button></form>
    </section>
    <div id="specials"></div>
    <div class="row between"><div class="chips" id="chips">
      <button type="button" class="chip ${!state.cat ? 'on' : ''}" data-act="cat" data-v="">الكل</button>
      ${cats.map(([k, c]) => `<button type="button" class="chip ${state.cat === k ? 'on' : ''}" data-act="cat" data-v="${k}">${c.emoji} ${esc(c.label)}</button>`).join('')}
    </div><select id="city" style="width:auto;min-width:130px" data-act-change="city"><option value="">كل المدن</option></select></div>
    <div class="chips" id="sorts" style="margin:10px 0"><button type="button" class="chip ${state.sort === 'rating' ? 'on' : ''}" data-act="sort" data-v="rating">⭐ الأعلى تقييماً</button><button type="button" class="chip ${state.sort === 'delivery' ? 'on' : ''}" data-act="sort" data-v="delivery">🚚 الأقل توصيلاً</button><button type="button" class="chip ${state.sort === 'new' ? 'on' : ''}" data-act="sort" data-v="new">🆕 الأحدث</button></div>
    <div id="grid" class="cards"></div>
    <section class="steps">
      <div class="card step"><div class="n">1</div><h3>اختر الأسرة والمنتجات</h3><span class="muted">تصفح الأسر حسب نوع المنتج والمدينة.</span></div>
      <div class="card step"><div class="n">2</div><h3>حدد موعد الاستلام</h3><span class="muted">الأسرة تجهز طلبك على وقتك، ونعرض لك المواعيد المتاحة فقط.</span></div>
      <div class="card step"><div class="n">3</div><h3>استلم وقيّم</h3><span class="muted">استلم من الأسرة أو اطلب التوصيل، وقيّم تجربتك.</span></div>
    </section>
    <section class="cta"><h2>عندك مشروع منزلي؟ 🏠</h2><p>سجّل أسرتك وابدأ استقبال الطلبات اليوم. العمولة ${state.meta.fee_percent}% فقط على قيمة المنتجات، وبدون رسوم اشتراك.</p><a class="btn" href="#/join">انضم لسفرة كأسرة أو متجر</a> <a class="btn alt" href="#/driver">🚚 سجّل كمندوب توصيل</a></section>`);
  loadGrid();
}

async function loadGrid() {
  const grid = $('#grid'); if (!grid) return;
  const qs = new URLSearchParams({ category: state.cat, city: state.city, q: state.q, sort: state.sort });
  try {
    const { families, cities } = await api('/api/families?' + qs);
    const sel = $('#city');
    if (sel && sel.options.length === 1) {
      sel.innerHTML += cities.map((c) => `<option ${c === state.city ? 'selected' : ''}>${esc(c)}</option>`).join('');
    }
    grid.innerHTML = families.length ? families.map(famCard).join('') : emptyCity();
  } catch (e) { grid.innerHTML = errBox(e.message); }
}

const famCard = (f) => `
  <a class="fc ${f.is_open ? '' : 'closed'}" href="#/family/${f.id}">
    <div class="fc-img" style="background:linear-gradient(135deg,${esc(f.color)},${esc(f.color)}b0)">${f.cover_v ? `<img class="fc-photo" src="/api/families/${f.id}/image/cover?v=${f.cover_v}" alt="" loading="lazy">` : f.cover ? `<img class="fc-photo" src="/api/products/${f.cover.id}/image?v=${f.cover.image_v}" alt="" loading="lazy">` : esc(f.emoji)}${heart('f', f.id)}${f.is_open ? '' : '<span class="fc-closed">مغلقة حالياً</span>'}</div>
    ${f.logo_v ? `<img class="fc-logo" src="/api/families/${f.id}/image/logo?v=${f.logo_v}" alt="">` : ''}<div class="fc-body ${f.logo_v ? 'wl' : ''}">
      <div class="row between"><h3>${esc(f.name)}${f.verified ? ' <span class="vbadge" title="موثّقة من سفرة">✓</span>' : ''}</h3><span class="pillrate">${f.rating_count ? `★ ${f.rating_avg}` : 'جديدة'}</span></div>
      <div class="muted small">${esc(f.category_label)} · ${esc(f.city)}${f.rating_count ? ` · (${f.rating_count})` : ''}</div>
      <div class="fc-meta"><span>⏱ ${f.min_lead_hours} س تجهيز</span><span>${f.allows_delivery ? (f.delivery_fee ? '🚚 ' + money(f.delivery_fee) : '🚚 توصيل مجاني') : '🏠 استلام فقط'}</span><span>${f.product_count} منتج</span></div>
    </div>
  </a>`;

// ---------- صفحة الأسرة ----------
let currentFamily = null;
async function viewFamily(id) {
  loading();
  try {
    const d = await api(`/api/families/${id}`);
    currentFamily = d;
    const f = d.family;
    const days = f.working_days.split(',').filter(Boolean).map((n) => DAY_NAMES[n]).join('، ');
    view(`
      <div class="row between"><a href="#/" class="muted small">← كل الأسر</a><span class="row">${heart('f', f.id)}<button type="button" class="btn sm alt" data-act="share" data-id="${f.id}" data-name="${esc(f.name)}">📤 شارك</button></span></div>
      ${f.cover_v ? `<img class="fam-cover" src="/api/families/${f.id}/image/cover?v=${f.cover_v}" alt="">` : ''}<div class="card" style="margin-top:10px">
        <div class="fam-head">
          ${f.logo_v ? `<img class="avatar logoimg" src="/api/families/${f.id}/image/logo?v=${f.logo_v}" alt="">` : `<div class="avatar" style="background:${esc(f.color)}">${esc(f.emoji)}</div>`}
          <div class="grow"><h1 style="margin:0">${esc(f.name)}${f.verified ? ' <span class="vbadge" title="موثّقة من سفرة">✓</span>' : ''}</h1>
            <div class="muted">${esc(f.category_label)} · ${esc(f.city)}</div>
            <div class="row small" style="margin-top:4px">${f.rating_count ? `<span class="stars">${stars(f.rating_avg)}</span><b>${f.rating_avg}</b><span class="muted">(${f.rating_count} تقييم)</span>` : '<span class="tag gold">أسرة جديدة</span>'}
            ${f.is_open ? '<span class="tag">تستقبل الطلبات</span>' : '<span class="tag red">مغلقة حالياً</span>'}</div></div>
        </div>
        ${f.bio ? `<p style="margin-bottom:10px">${esc(f.bio)}</p>` : ''}
        <div class="row small muted">
          <span>📅 أيام العمل: ${days}</span><span>⏱️ أقل مدة تجهيز: ${f.min_lead_hours} ساعة</span>
          <span>${f.allows_pickup ? '🏠 استلام' : ''} ${f.allows_delivery ? `🚚 توصيل (${f.delivery_fee ? money(f.delivery_fee) : 'مجاني'})` : ''}</span>
        </div>
      </div>
      <h2 style="margin-top:22px">المنتجات</h2>
      <div class="card" id="prods"></div>
      <h2 style="margin-top:22px">التقييمات</h2>
      <div class="card">${d.reviews.length ? d.reviews.map((r) => `<div class="review"><div class="row between"><b>${esc(r.customer_name)}</b><span class="stars">${stars(r.rating)}</span></div>${r.comment ? `<div>${esc(r.comment)}</div>` : ''}</div>`).join('') : '<div class="muted">ما فيه تقييمات للحين.</div>'}</div>`);
    renderProds();
  } catch (e) { view(errBox(e.message)); }
}

function renderProds() {
  const box = $('#prods'); if (!box || !currentFamily) return;
  const { family: f, products } = currentFamily;
  box.innerHTML = products.length ? products.map((p) => {
    const q = qtyOf(f.id, p.id);
    return `<div class="prod"><div class="pe">${pimg(p)}</div>
      <div class="grow"><b>${esc(p.name)}</b> ${heart('p', p.id)}${p.rating_count ? ` <span class="small"><span class="stars">★</span> ${p.rating_avg} (${p.rating_count})</span>` : ''}${p.description ? `<div class="muted small">${esc(p.description)}</div>` : ''}
        <div class="small muted">⏱️ يحتاج تجهيز ${p.prep_hours} ساعة</div>${p.stock != null ? (p.stock > 0 ? `<span class="tag red">🔥 متبقي ${p.stock} فقط</span>` : '<span class="tag red">نفدت الكمية</span>') : ''}<div class="price">${money(p.price)}${p.old_price > p.price ? ` <s class="small muted">${money(p.old_price)}</s> <span class="off inl">-${Math.round((1 - p.price / p.old_price) * 100)}%</span>` : ''}</div></div>
      ${f.is_open && p.stock !== 0 ? (hasOpts(p) ? `<button type="button" class="btn sm" data-act="custom" data-id="${p.id}">تخصيص وأضف${q ? ' (' + q + ')' : ''}</button>` : q ? `<div class="qty"><button type="button" data-act="dec" data-id="${p.id}">−</button><span>${q}</span><button type="button" data-act="inc" data-id="${p.id}">+</button></div>`
        : `<button type="button" class="btn sm" data-act="inc" data-id="${p.id}">أضف</button>`) : ''}
    </div>`;
  }).join('') : '<div class="muted">ما أضافت الأسرة منتجات للحين.</div>';
}

// ---------- السلة والطلب ----------
async function viewCart() {
  if (!cart.items.length) {
    view('<div class="empty"><div class="big">🛒</div><h2>السلة فاضية</h2><a class="btn" href="#/">تصفح الأسر</a></div>');
    return;
  }
  loading();
  let fam;
  try {
    const d = await api(`/api/families/${cart.family_id}`);
    fam = d.family;
    // مزامنة الأسعار والتوفر مع آخر بيانات
    const before = cart.items.length;
    cart.items = cart.items.map((i) => { const p = d.products.find((x) => x.id === i.id); return p ? { ...i, name: p.name, label: i.opt ? lineLabel(p, i.opt) : undefined, price: unitPrice(p, i.opt), prep: p.prep_hours, emoji: p.emoji, image_v: p.image_v } : null; }).filter(Boolean);
    if (cart.items.length !== before) toast('بعض المنتجات لم تعد متوفرة وتم حذفها من السلة');
    saveCart();
    if (!cart.items.length) return viewCart();
  } catch (e) { return view(errBox(e.message)); }

  const saved = (() => { try { return JSON.parse(localStorage.getItem('sufra_cust')) || {}; } catch { return {}; } })();
  state.co = { method: fam.allows_pickup ? 'pickup' : 'delivery', name: saved.name || '', phone: saved.phone || '', address: saved.address || '', notes: '', date: '', slot: '' };
  state.fam = fam;
  view(`
    <a href="#/family/${fam.id}" class="muted small">← ${esc(fam.name)}</a>
    <h1 style="margin-top:8px">إتمام الطلب</h1>
    ${fam.is_open ? '' : errBox('هذي الأسرة لا تستقبل طلبات حالياً')}
    <div class="stack">
      <div class="card"><h3>طلبك من ${esc(fam.name)}</h3><div id="cartitems"></div></div>
      <div class="card"><h3>طريقة الاستلام</h3><div class="seg">
        ${fam.allows_pickup ? `<label><input type="radio" name="method" value="pickup" data-ck="method" ${state.co.method === 'pickup' ? 'checked' : ''}> 🏠 استلام من الأسرة</label>` : ''}
        ${fam.allows_delivery ? `<label><input type="radio" name="method" value="delivery" data-ck="method" ${state.co.method === 'delivery' ? 'checked' : ''}> 🚚 توصيل (${fam.delivery_fee ? money(fam.delivery_fee) : 'مجاني'})</label>` : ''}
      </div><div id="addrbox" class="field" style="margin-top:12px"></div></div>
      <div class="card"><h3>موعد الاستلام</h3><div class="muted small" id="leadnote"></div><div id="schedule" style="margin-top:10px"></div></div>
      <form class="card" data-form="order">
        <h3>بياناتك</h3>
        <div class="grid2"><div class="field"><label for="cn">الاسم</label><input id="cn" data-ck="name" value="${esc(state.co.name)}" autocomplete="name" maxlength="60" required></div>
        <div class="field"><label for="cp">رقم الجوال</label><input id="cp" data-ck="phone" value="${esc(state.co.phone)}" inputmode="tel" autocomplete="tel" placeholder="05xxxxxxxx" required></div></div>
        <div class="field"><label for="cno">ملاحظات للأسرة (اختياري)</label><textarea id="cno" data-ck="notes" maxlength="300" placeholder="مثلاً: بدون حار، أو تغليف هدية"></textarea></div>
        <div id="formerr"></div>
        ${state.meta.online_payments ? `<div class="field"><label>طريقة الدفع</label><div class="payopts"><label class="payopt"><input type="radio" name="pay" data-ck="pay" value="cod" checked><span>💵 عند الاستلام</span></label><label class="payopt"><input type="radio" name="pay" data-ck="pay" value="online"><span>💳 دفع إلكتروني<small>Apple Pay · mada · STC Pay · بطاقة</small></span></label></div></div>` : ''}
        <div class="field"><label>🎟️ كود الخصم</label><div class="row"><input id="cpn" value="${esc(localStorage.getItem('sufra_coupon') || '')}" placeholder="أدخل الكود" maxlength="20" style="flex:1;text-transform:uppercase"><button type="button" class="btn alt" data-act="applycoupon">تطبيق</button></div><div id="cpnmsg" class="small"></div></div>
        <div class="sum" id="summary"></div>
        <p class="muted small" id="paynote">💵 الدفع عند الاستلام. الأسرة بتأكد طلبك وتوصلك إشعار عبر صفحة التتبع.</p>
        <button class="btn block" type="submit" id="submitbtn" ${fam.is_open ? '' : 'disabled'}>تأكيد الطلب</button>
      </form>
    </div>`);
  renderCartItems(); renderAddr(); renderSummary(); loadSchedule();
}

function renderCartItems() {
  const box = $('#cartitems'); if (!box) return;
  box.innerHTML = cart.items.map((i) => `<div class="prod"><div class="pe">${pimg({ id: i.id, name: i.name, emoji: i.emoji, image_v: i.image_v })}</div>
    <div class="grow"><b>${esc(i.label || i.name)}</b>${i.note ? `<div class="small muted">📝 ${esc(i.note)}</div>` : ''}<div class="price">${money(i.price * i.qty)}</div></div>
    <div class="qty"><button type="button" data-act="cdec" data-id="${esc(i.key || i.id)}">−</button><span>${i.qty}</span><button type="button" data-act="cinc" data-id="${esc(i.key || i.id)}">+</button></div></div>`).join('');
}
function renderAddr() {
  const box = $('#addrbox'); if (!box) return;
  box.innerHTML = state.co.method === 'delivery'
    ? `<label for="ca">عنوان التوصيل</label><textarea id="ca" data-ck="address" maxlength="300" placeholder="الحي، الشارع، رقم المبنى، أقرب معلم">${esc(state.co.address)}</textarea><button type="button" class="btn sm alt" data-act="myloc" style="margin-top:8px">📍 حدّد موقعي بدقة (يساعد المندوب)</button> <span id="locok" class="small">${state.co.lat ? '✅ تم تحديد موقعك' : ''}</span>
      <label class="check" style="margin-top:12px"><input type="checkbox" data-gift="1" ${state.co.gift ? 'checked' : ''}> 🎁 أرسلها هدية لشخص آخر</label>
      ${state.co.gift ? `<div class="card giftbox"><div class="grid2"><div class="field"><label>اسم المستلم</label><input data-ck="gift_to" maxlength="60" value="${esc(state.co.gift_to)}"></div><div class="field"><label>جوال المستلم</label><input data-ck="gift_phone" inputmode="tel" value="${esc(state.co.gift_phone)}"></div></div><div class="field"><label>رسالة الإهداء 💌</label><textarea data-ck="gift_msg" maxlength="300" placeholder="كل عام وأنتم بخير...">${esc(state.co.gift_msg)}</textarea></div><div class="small muted">اكتب في «عنوان التوصيل» عنوان المستلم.</div></div>` : ''}`
    : `<div class="muted small">📍 تتواصل معك الأسرة بعد تأكيد الطلب لتحديد موقع الاستلام (${esc(state.fam.city)}).</div>`;
}
function renderSummary() {
  const box = $('#summary'); if (!box) return;
  const fee = state.co.method === 'delivery' ? state.fam.delivery_fee : 0, disc = state.co.discount || 0;
  box.innerHTML = `<div><span>المنتجات</span><span>${money(cartSubtotal())}</span></div>
    <div><span>التوصيل</span><span>${state.co.method === 'delivery' ? (fee ? money(fee) : 'مجاني') : '—'}</span></div>
    ${disc ? `<div class="disc"><span>خصم الكوبون (${esc(state.co.coupon)})</span><span>−${money(disc)}</span></div>` : ''}
    <div class="tot"><span>الإجمالي</span><span>${money(cartSubtotal() + fee - disc)}</span></div>`;
}

async function loadSchedule() {
  const box = $('#schedule'); if (!box) return;
  const lead = Math.max(cartLead(), state.fam.min_lead_hours);
  $('#leadnote').textContent = `أقرب موعد متاح يحسب مدة التجهيز لمنتجاتك (${lead} ساعة).`;
  try {
    state.days = (await api(`/api/families/${state.fam.id}/availability?hours=${cartLead()}`)).days;
    const cur = state.days.find((d) => d.date === state.co.date);
    if (!cur || !cur.slots.some((s) => s.ok)) { state.co.date = state.days.find((d) => d.slots.some((s) => s.ok))?.date || ''; state.co.slot = ''; }
    renderSchedule();
  } catch (e) { box.innerHTML = errBox(e.message); }
}
function renderSchedule() {
  const box = $('#schedule'); if (!box) return;
  if (!state.days.some((d) => d.slots.some((s) => s.ok))) { box.innerHTML = '<div class="err">ما فيه مواعيد متاحة خلال الأسبوعين القادمين. جرّب لاحقاً أو تواصل مع الأسرة.</div>'; return; }
  const day = state.days.find((d) => d.date === state.co.date);
  box.innerHTML = `<div class="days">${state.days.map((d, i) => {
    const ok = d.slots.some((s) => s.ok);
    const label = i === 0 ? 'اليوم' : i === 1 ? 'غداً' : fmtShortDay.format(dateOf(d.date));
    const sub = !d.working ? 'مغلق' : d.full ? 'اكتمل' : fmtShortDate.format(dateOf(d.date));
    return `<button type="button" class="day ${d.date === state.co.date ? 'on' : ''}" data-act="pickday" data-d="${d.date}" ${ok ? '' : 'disabled'}><b>${label}</b><small>${sub}</small></button>`;
  }).join('')}</div>
  ${day ? `<div class="small muted" style="margin-top:10px">${fmtDay.format(dateOf(day.date))} — متبقي ${day.remaining} طلب لهذا اليوم</div>
  <div class="slots">${day.slots.map((s) => `<button type="button" class="slot ${state.co.slot === s.value ? 'on' : ''}" data-act="pickslot" data-v="${s.value}" ${s.ok ? '' : 'disabled'}>${fmtSlot(s.value)}</button>`).join('')}</div>` : ''}`;
}

async function submitOrder(form) {
  const co = state.co, errEl = $('#formerr'), btn = $('#submitbtn');
  errEl.innerHTML = '';
  if (!co.date || !co.slot) { errEl.innerHTML = errBox('اختر يوم ووقت الاستلام'); return; }
  btn.disabled = true; btn.textContent = 'جاري إرسال الطلب...';
  try {
    const r = await api('/api/orders', 'POST', {
      family_id: cart.family_id, items: cart.items.map((i) => ({ product_id: i.id, qty: i.qty, size: i.opt?.size, addons: i.opt?.addons, note: i.note || '' })),
      customer_name: co.name, customer_phone: co.phone, customer_address: co.address, lat: co.lat, lng: co.lng, coupon: co.coupon || '', pay_method: co.pay === 'online' ? 'online' : 'cod', gift: !!co.gift && co.method === 'delivery', gift_to: co.gift_to, gift_phone: co.gift_phone, gift_msg: co.gift_msg, method: co.method,
      scheduled_date: co.date, slot: co.slot, notes: co.notes,
    });
    localStorage.setItem('sufra_cust', JSON.stringify({ name: co.name, phone: co.phone, address: co.address }));
    cart = { family_id: null, family_name: '', items: [] }; saveCart();
    rememberOrder(r.code, co.phone, r.family_name);
    if (r.pay_url) { toast('جاري تحويلك لصفحة الدفع الآمنة...'); location.href = r.pay_url; return; }
    toast('🎉 تم تأكيد طلبك');
    location.hash = `#/track?code=${encodeURIComponent(r.code)}&phone=${encodeURIComponent(co.phone)}`;
  } catch (e) { errEl.innerHTML = errBox(e.message); btn.disabled = false; btn.textContent = 'تأكيد الطلب'; if (/موعد|يوم|اكتمل/.test(e.message)) loadSchedule(); }
}

// ======================= الطلبات المحفوظة على جوال العميل =======================
// العميل بدون حساب، فنحفظ رقم طلبه وجواله هنا ليظهر في تبويب «الطلبات»
const myOrders = () => { try { return JSON.parse(localStorage.getItem('sufra_orders')) || []; } catch { return []; } };
function rememberOrder(code, phone, fam) {
  const l = myOrders().filter((x) => x.code !== code); l.unshift({ code, phone, fam, at: Date.now() });
  localStorage.setItem('sufra_orders', JSON.stringify(l.slice(0, 30)));
}
const fmtClock = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' }) : '');
const FINAL = ['delivered', 'rejected', 'cancelled'];

// ======================= تتبع الطلب المباشر =======================
function trackHtml(d) {
  const o = d.order, st = STATUS[o.status] || [o.status, ''], dead = o.status === 'rejected' || o.status === 'cancelled';
  const eta = !dead && o.status !== 'delivered' && d.eta_minutes !== null
    ? (d.eta_minutes === 0 ? '<div class="eta"><b>جاهز</b>تفضّل بالاستلام من الأسرة</div>' : `<div class="eta"><b>${d.eta_minutes}</b>دقيقة تقريباً للوصول</div>`) : '';
  return `<div class="card stack">
    <div class="row between"><h3 style="margin:0">طلب سفرة #${esc(o.code)}</h3><span class="tag ${st[1]}">${esc(d.status_label)}</span></div>
    ${payBanner(d)}${eta}${d.live ? `<div class="small center muted">🚚 المندوب ${d.live.distance_m !== null ? 'يبعد ' + (d.live.distance_m / 1000).toFixed(1) + ' كم' : 'في الطريق'}${d.live.age_s > 90 ? ' · آخر تحديث قبل ' + Math.round(d.live.age_s / 60) + ' د' : ''}</div>` : ''}
    ${dead ? '' : `<ol class="tl">${d.timeline.map((s) => `<li class="${s.done ? 'done' : ''} ${s.current ? 'cur' : ''}"><i></i><div>${esc(s.label)}${s.sub ? `<em>${esc(s.sub)}</em>` : ''}<small>${fmtClock(s.at)}</small></div></li>`).join('')}</ol>`}
    <div class="row"><span class="avatar sm" style="background:var(--green)">${esc(d.family.emoji || '🏠')}</span><div class="grow"><b>${esc(d.family.name)}</b><div class="small muted">${esc(d.family.city)}</div></div>
      <a class="btn sm alt" href="tel:${esc(d.family.phone)}">📞</a><a class="btn sm alt" target="_blank" rel="noopener" href="${esc(waLink(d.family.phone))}">واتساب</a></div>
    ${d.driver ? `<div class="row driverbox"><span class="avatar sm" style="background:var(--gold)">🚚</span><div class="grow"><b>المندوب: ${esc(d.driver.name)}</b><div class="small muted">${esc(d.driver.vehicle)}</div></div><a class="btn sm" href="tel:${esc(d.driver.phone)}">📞 اتصال</a></div>` : ''}
    <div class="small">📅 ${esc(fmtDay.format(dateOf(o.scheduled_date)))} · ${esc(fmtSlot(o.slot))}<br>${o.method === 'delivery' ? `🚚 توصيل إلى: ${esc(o.customer_address)}` : '🏠 استلام من الأسرة'}</div>
    ${o.gift_to ? `<div class="giftline">🎁 هدية إلى <b>${esc(o.gift_to)}</b>${o.gift_msg ? ` — «${esc(o.gift_msg)}»` : ''}</div>` : ''}
    <ul style="margin:0;padding-inline-start:20px">${o.items.map((i) => `<li>${esc(i.name)} × ${i.qty} — ${money(i.price * i.qty)}</li>`).join('')}</ul>
    <div class="sum"><div><span>المنتجات</span><span>${money(o.subtotal)}</span></div>${o.delivery_fee ? `<div><span>التوصيل</span><span>${money(o.delivery_fee)}</span></div>` : ''}<div class="tot"><span>الإجمالي (عند الاستلام)</span><span>${money(o.total)}</span></div></div>
    ${trackActions(d)}
    ${o.status === 'delivered' ? (d.review ? `<div class="ok">تقييمك: <span class="stars">${stars(d.review.rating)}</span> شكراً لك 💚</div>` : reviewForm(o)) : ''}
  </div>`;
}
async function viewTrack(params) {
  const cust = (() => { try { return JSON.parse(localStorage.getItem('sufra_cust')) || {}; } catch { return {}; } })();
  const code = params.get('code') || '', phone = params.get('phone') || cust.phone || '';
  view(`<h1>تتبع طلبك</h1><div class="stack" style="max-width:560px;margin:auto">
    <div id="trackmapwrap"></div><div id="trackres"></div>
    <form class="card" data-form="track"><div class="grid2">
      <div class="field"><label for="tc">رقم الطلب</label><input id="tc" name="code" value="${esc(code)}" placeholder="S12345" required></div>
      <div class="field"><label for="tp">رقم الجوال</label><input id="tp" name="phone" value="${esc(phone)}" inputmode="tel" placeholder="05xxxxxxxx" required></div></div>
      <div id="trackerr"></div><button class="btn block" type="submit">عرض الطلب</button></form>
      <a class="btn alt block" href="#/support?order=${esc(code)}">💬 تحتاج مساعدة؟ تواصل مع الدعم الفني</a></div>`);
  if (code && phone) $('form[data-form=track]').requestSubmit();
}
// silent=true: تحديث تلقائي كل 6 ثوانٍ بدون إزعاج، وينبّه العميل عند تغيّر الحالة
async function runTrack(form, silent) {
  const code = form.code.value.trim(), phone = form.phone.value.trim();
  if (!silent) { $('#trackerr').innerHTML = ''; state.lastStatus = null; }
  try {
    const d = await api(`/api/orders/track?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phone)}`);
    const prev = state.lastStatus; state.lastStatus = d.order.status;
    rememberOrder(d.order.code, phone, d.family.name);
    if (silent && prev && prev !== d.order.status) { toast('🔔 ' + d.status_label); navigator.vibrate?.(200); }
    $('#trackres').innerHTML = trackHtml(d);
    updateTrackMap(d);
    if (FINAL.includes(d.order.status)) clearTimer();
    else if (!state.timer) state.timer = setInterval(() => { const f = $('form[data-form=track]'); if (f) runTrack(f, true); }, 6000);
  } catch (e) { if (!silent) { $('#trackerr').innerHTML = errBox(e.message); $('#trackres').innerHTML = ''; } }
}
let pickedRating = 0;
const reviewForm = (o) => { pickedRating = 0; pickedItems = {}; return `<form data-form="review" data-code="${esc(o.code)}" data-phone="${esc(o.customer_phone)}"><h3>قيّم تجربتك</h3>${(o.items || []).map((i) => `<div class="row between small" style="margin-bottom:6px"><span>${esc(i.name)}</span><span class="istars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-act="istar" data-p="${i.product_id}" data-n="${n}">★</button>`).join('')}</span></div>`).join('')}
  <div class="starpick" id="starpick">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-act="star" data-n="${n}" aria-label="${n} نجوم">★</button>`).join('')}</div>
  <div class="field"><textarea name="comment" maxlength="400" placeholder="رأيك في المنتج والخدمة (اختياري)"></textarea></div><div id="reverr"></div><button class="btn" type="submit">إرسال التقييم</button></form>`; };

// ---------- الدخول والتسجيل ----------
function viewLogin() {
  view(`<div class="card" style="max-width:440px;margin:20px auto"><h1>دخول الأسر</h1>
    <form data-form="login"><div id="autherr"></div>
      <div class="field"><label for="le">البريد الإلكتروني</label><input id="le" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label for="lp">كلمة المرور</label><input id="lp" name="password" type="password" autocomplete="current-password" required></div>
      <button class="btn block" type="submit">دخول</button></form>
    <p class="center muted">ما عندك حساب؟ <a href="#/register">سجّل أسرتك</a></p></div>`);
}
function viewRegister() {
  view(`<div class="card" style="max-width:560px;margin:20px auto"><h1>سجّل أسرتك</h1>
    <p class="muted">بدون رسوم اشتراك — عمولة ${state.meta.fee_percent}% فقط على قيمة المنتجات المباعة.</p>
    <form data-form="register"><div id="autherr"></div>
      <div class="field"><label for="rn">اسم الأسرة / المشروع</label><input id="rn" name="name" maxlength="60" required></div>
      <div class="grid2"><div class="field"><label for="rc">نوع النشاط</label><select id="rc" name="category" required><option value="">اختر...</option>${Object.entries(state.meta.categories).map(([k, c]) => `<option value="${k}">${c.emoji} ${esc(c.label)}</option>`).join('')}</select></div>
      <div class="field"><label for="rrg">المنطقة والمدينة</label><select id="rrg" data-regsel="1">${Object.keys(state.meta.regions).map((r) => `<option>${esc(r)}</option>`).join('')}</select><select id="rci" name="city" required style="margin-top:6px">${cityOptions(Object.keys(state.meta.regions)[0])}</select><input id="rcoth" name="city_other" class="hide" maxlength="40" placeholder="اكتب اسم مدينتك" style="margin-top:6px"></div></div>
      <div class="field"><label for="rb">نبذة عن مشروعك</label><textarea id="rb" name="bio" maxlength="500" placeholder="وش تقدمون؟ وش يميز منتجاتكم؟"></textarea></div>
      <div class="grid2"><div class="field"><label for="rp">رقم الجوال</label><input id="rp" name="phone" inputmode="tel" placeholder="05xxxxxxxx" required></div>
      <div class="field"><label for="re">البريد الإلكتروني</label><input id="re" name="email" type="email" required></div></div>
      <div class="field"><label for="rpw">كلمة المرور (8 خانات على الأقل)</label><input id="rpw" name="password" type="password" minlength="8" autocomplete="new-password" required></div>
      <button class="btn block" type="submit">إنشاء الحساب</button></form></div>`);
}

// ---------- لوحة تحكم الأسرة ----------
async function viewDashboard() {
  if (!state.me) { location.hash = '#/login'; return; }
  const d = state.dash;
  view(`<h1>أهلاً ${esc(state.me.name)} 👋</h1>
    <button type="button" class="btn sm alt" data-act="setloc">📍 تحديد موقع متجري على الخريطة</button> <button type="button" class="btn sm alt" data-act="share" data-id="${state.me.id}" data-name="${esc(state.me.name)}">📤 شارك رابط متجرك</button>
    ${state.me.approval === 'pending' ? '<div class="err">⏳ حسابك قيد المراجعة من الإدارة. لن يظهر متجرك للعملاء إلا بعد الموافقة، جهّز منتجاتك في الأثناء.</div>' : state.me.approval === 'rejected' ? '<div class="err">تم رفض طلب انضمامك، تواصل مع الإدارة.</div>' : state.me.suspended ? '<div class="err">متجرك موقوف مؤقتاً من الإدارة.</div>' : ''}
    <div id="onboard"></div><div class="stats" id="stats"></div>
    <div class="tabs">${[['orders', 'الطلبات'], ['products', 'المنتجات'], ['settings', 'إعدادات المتجر']].map(([k, l]) => `<button type="button" class="${d.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}">${l}</button>`).join('')}</div>
    <div id="tabbody"></div>`);
  loadStats(); loadOnboarding();
  if (d.tab === 'orders') { await loadOrders(); state.timer = setInterval(() => { loadOrders(true); loadStats(); }, 30000); }
  else if (d.tab === 'products') await loadMyProducts();
  else await loadSettings();
}
async function loadStats() {
  try {
    const s = await api('/api/my/stats'); const box = $('#stats'); if (!box) return;
    box.innerHTML = `<div class="card stat"><b>${s.new_orders}</b><span>طلبات جديدة</span></div><div class="card stat"><b>${s.delivered}</b><span>طلبات مكتملة</span></div>
      <div class="card stat"><b>${money(s.sales)}</b><span>إجمالي المبيعات</span></div><div class="card stat"><b>${money(s.net)}</b><span>صافي أرباحك (بعد عمولة ${s.fee_percent}%)</span></div>
      <div class="card stat"><b>${s.rating_avg ?? '—'}</b><span>التقييم (${s.rating_count})</span></div>`;
  } catch { /* تجاهل */ }
}
async function loadOrders(silent) {
  const box = $('#tabbody'); if (!box || state.dash.tab !== 'orders') return;
  try {
    const { orders, next } = await api('/api/my/orders?status=' + state.dash.filter);
    const f = state.dash.filter;
    box.innerHTML = `<div class="row" style="margin-bottom:12px"><button type="button" class="chip ${f === 'active' ? 'on' : ''}" data-act="ofilter" data-v="active">الطلبات الحالية</button><button type="button" class="chip ${f === 'done' ? 'on' : ''}" data-act="ofilter" data-v="done">السجل</button></div>` +
      (orders.length ? orders.map((o) => orderCard(o, next)).join('') : '<div class="empty"><div class="big">📭</div>ما فيه طلبات هنا.</div>');
  } catch (e) { if (!silent) box.innerHTML = errBox(e.message); }
}
function orderCard(o, next) {
  const st = STATUS[o.status];
  return `<div class="card order"><div class="row between"><b>${esc(o.code)} · ${esc(o.customer_name)}</b><span class="tag ${st[1]}">${st[0]}</span></div>
    <div class="small muted">📅 ${esc(fmtDay.format(dateOf(o.scheduled_date)))} · ${esc(fmtSlot(o.slot))} · ${o.method === 'delivery' ? '🚚 توصيل' : '🏠 استلام'}</div>
    <ul>${o.items.map((i) => `<li>${esc(i.name)} × ${i.qty}</li>`).join('')}</ul>
    ${o.method === 'delivery' ? `<div class="small">📍 ${esc(o.customer_address)}</div>` : ''}${o.payment_status === 'paid' ? '<div class="small ok">✅ مدفوع إلكترونياً — لا تحصّلون مبلغاً من العميل</div>' : '<div class="small muted">💵 يُدفع عند الاستلام</div>'}${o.gift_to ? `<div class="small giftline">🎁 هدية إلى ${esc(o.gift_to)} (${esc(o.gift_phone)}) — «${esc(o.gift_msg || '')}» · أرفقي بطاقة الإهداء مع الطلب</div>` : ''}${o.driver ? `<div class="small">🚚 المندوب: ${esc(o.driver.name)} · <a href="tel:${esc(o.driver.phone)}">${esc(o.driver.phone)}</a></div>` : ''}${o.notes ? `<div class="small">📝 ${esc(o.notes)}</div>` : ''}
    <div class="row between small" style="margin-top:8px"><span>الإجمالي <b>${money(o.total)}</b> · صافيك <b>${money(o.subtotal - o.platform_fee + o.delivery_fee)}</b></span>
      <span class="row"><a class="btn sm alt" href="tel:${esc(o.customer_phone)}">📞 ${esc(o.customer_phone)}</a><a class="btn sm alt" target="_blank" rel="noopener" href="${esc(waLink(o.customer_phone))}">واتساب</a></span></div>
    <div class="row" style="margin-top:10px">${(next[o.status] || []).filter((s) => !(o.status === 'ready' && o.method === 'delivery' && o.driver)).map((s) => `<button type="button" class="btn sm ${s === 'rejected' || s === 'cancelled' ? 'danger' : ''}" data-act="ostatus" data-id="${o.id}" data-v="${s}">${ACTION_LABEL[s]}</button>`).join('')}</div></div>`;
}

async function loadMyProducts() {
  const box = $('#tabbody'); if (!box) return;
  try {
    const { products } = await api('/api/my/products');
    state.myProducts = products;
    const e = state.dash.edit;
    box.innerHTML = `<div class="stack">
      <form class="card" data-form="product"><h3>${e ? 'تعديل المنتج' : 'إضافة منتج جديد'}</h3><div id="perr"></div>
        <div class="grid2"><div class="field"><label>اسم المنتج</label><input name="name" maxlength="80" value="${esc(e?.name)}" required></div>
        <div class="field"><label>السعر (ر.س)</label><input name="price" type="number" step="0.5" min="0.5" value="${esc(e?.price)}" required></div></div>
        <div class="field"><label>وصف مختصر</label><input name="description" maxlength="300" value="${esc(e?.description)}"></div>
        <div class="grid2"><div class="field"><label>أيقونة (إيموجي)</label><input name="emoji" maxlength="8" value="${esc(e?.emoji || '🍽️')}"></div>
        <div class="field"><label>ساعات التجهيز المطلوبة</label><input name="prep_hours" type="number" min="0" max="720" value="${esc(e?.prep_hours ?? 2)}" required></div></div>
        <div class="field"><label>📏 الأحجام (اختياري) — سطر لكل حجم: الاسم | الزيادة بالريال</label><textarea name="opt_sizes" rows="3" placeholder="فردي\nعائلي | 45">${esc(optLines((parseOptJson(e && e.options) || {}).sizes))}</textarea></div>
        <div class="field"><label>➕ الإضافات (اختياري) — سطر لكل إضافة: الاسم | السعر</label><textarea name="opt_addons" rows="3" placeholder="سلطة | 5\nلبن | 6">${esc(optLines((parseOptJson(e && e.options) || {}).addons))}</textarea></div>
        <div class="field"><label>🏷️ السعر قبل الخصم (اختياري — يظهر في «عروض اليوم»)</label><input name="old_price" type="number" step="0.5" min="0" value="${e && e.old_price != null ? e.old_price : ''}"></div>
        <div class="field"><label>🔥 الكمية المتاحة اليوم (فارغة = بدون حد)</label><input name="stock" type="number" min="0" max="1000" value="${e && e.stock != null ? e.stock : ''}" placeholder="مثال: 10 أطباق"></div>
        <div class="field"><label>صورة المنتج (اختياري)</label><input type="file" name="img" accept="image/*">${e && e.image_v ? `<div class="row" style="margin-top:8px">${pimg(e)}<label class="check"><input type="checkbox" name="rmimg"> حذف الصورة الحالية</label></div>` : ''}</div>
        <label class="check field"><input type="checkbox" name="available" ${e && !e.available ? '' : 'checked'}> متوفر للطلب</label>
        <div class="row"><button class="btn" type="submit">${e ? 'حفظ التعديل' : 'إضافة'}</button>${e ? '<button type="button" class="btn alt" data-act="pcancel">إلغاء</button>' : ''}</div></form>
      <div class="card">${products.length ? products.map((p) => `<div class="prod ${p.available ? '' : 'closed'}"><div class="pe">${pimg(p)}</div><div class="grow"><b>${esc(p.name)}</b> ${p.available ? '' : '<span class="tag red">غير متوفر</span>'}<div class="small muted">تجهيز ${p.prep_hours} ساعة${p.stock != null ? ' · 🔥 المتبقي ' + p.stock : ''}</div><div class="price">${money(p.price)}</div></div>
        <button type="button" class="btn sm alt" data-act="pedit" data-id="${p.id}">تعديل</button><button type="button" class="btn sm danger" data-act="pdel" data-id="${p.id}">حذف</button></div>`).join('') : '<div class="muted">أضف أول منتج لمتجرك 👆</div>'}</div></div>`;
  } catch (er) { box.innerHTML = errBox(er.message); }
}

async function loadSettings() {
  const box = $('#tabbody'); if (!box) return;
  try {
    const { profile: p } = await api('/api/my/profile');
    const days = p.working_days.split(',').filter(Boolean).map(Number);
    box.innerHTML = `<div class="stack">${brandCard(state.me)}<div class="card"><div class="small muted">رابط صفحة متجرك للمشاركة:</div><div class="row"><input readonly value="${esc(location.origin + '/#/family/' + p.id)}" id="plink" style="flex:1"><button type="button" class="btn alt" data-act="copylink">نسخ</button></div></div>
      <form class="card" data-form="profile"><div id="serr"></div>
        <label class="check field"><input type="checkbox" name="is_open" ${p.is_open ? 'checked' : ''}> أستقبل الطلبات الآن (أوقفها عند الإجازة)</label>
        <div class="grid2"><div class="field"><label>اسم الأسرة</label><input name="name" value="${esc(p.name)}" maxlength="60" required></div><div class="field"><label>المدينة</label><input name="city" value="${esc(p.city)}" maxlength="40" required></div></div>
        <div class="field"><label>نبذة</label><textarea name="bio" maxlength="500">${esc(p.bio)}</textarea></div>
        <div class="grid2"><div class="field"><label>الجوال</label><input name="phone" value="${esc(p.phone)}" inputmode="tel" required></div><div class="field"><label>أيقونة المتجر</label><input name="emoji" value="${esc(p.emoji)}" maxlength="8"></div></div>
        <h3>الجدولة والسعة</h3>
        <div class="field"><label>أيام العمل</label><div class="days7">${DAY_NAMES.map((n, i) => `<label><input type="checkbox" name="day" value="${i}" ${days.includes(i) ? 'checked' : ''}> ${n}</label>`).join('')}</div></div>
        <div class="grid2"><div class="field"><label>بداية الدوام</label><input type="time" name="slot_start" value="${esc(p.slot_start)}" required></div><div class="field"><label>نهاية الدوام</label><input type="time" name="slot_end" value="${esc(p.slot_end)}" required></div></div>
        <div class="grid2"><div class="field"><label>أقصى عدد طلبات في اليوم</label><input type="number" name="daily_capacity" min="1" max="200" value="${p.daily_capacity}" required></div><div class="field"><label>أقل مدة تجهيز (ساعات)</label><input type="number" name="min_lead_hours" min="0" max="168" value="${p.min_lead_hours}" required></div></div>
        <h3>الاستلام والتوصيل</h3>
        <div class="row field"><label class="check"><input type="checkbox" name="allows_pickup" ${p.allows_pickup ? 'checked' : ''}> استلام من عندي</label><label class="check"><input type="checkbox" name="allows_delivery" ${p.allows_delivery ? 'checked' : ''}> توصيل</label></div>
        <div class="field"><label>رسوم التوصيل (ر.س)</label><input type="number" name="delivery_fee" min="0" max="500" step="0.5" value="${p.delivery_fee}"></div>
        <button class="btn" type="submit">حفظ الإعدادات</button></form></div>`;
  } catch (e) { box.innerHTML = errBox(e.message); }
}

// ---------- التوجيه ----------
function clearTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }
async function router() {
  clearTimer(); cleanupMaps(); closeModal();
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  const parts = path.split('/').filter(Boolean), r = parts[0] || '';
  window.scrollTo(0, 0);
  if (r !== 'driver') stopGeo();
  // تمييز التبويب الحالي في الشريط السفلي
  const tab = ['', 'family', 'cart', 'search'].includes(r) ? '' : ['track', 'orders'].includes(r) ? 'orders' : r === 'favorites' ? 'favorites' : ['join', 'register', 'driver'].includes(r) ? 'partners' : 'account';
  document.querySelectorAll('#bnav a').forEach((a) => a.classList.toggle('on', a.dataset.r === tab));
  try {
    if (!r) { await viewHome(); loadSpecials(); }
    else if (r === 'family' && parts[1]) await viewFamily(parts[1]);
    else if (r === 'cart') await viewCart();
    else if (r === 'track') await viewTrack(new URLSearchParams(query));
    else if (r === 'search') viewSearch();
    else if (r === 'orders') await viewOrders();
    else if (r === 'account') viewAccount();
    else if (r === 'join') viewJoin();
    else if (r === 'favorites') await viewFavorites();
    else if (r === 'support') await viewSupport(new URLSearchParams(query));
    else if (r === 'login') viewLogin();
    else if (r === 'register') viewRegister();
    else if (r === 'dashboard') await viewDashboard();
    else if (r === 'driver') await viewDriver();
    else if (r === 'admin') await viewAdmin();
    else view('<div class="empty"><div class="big">🤷</div><h2>الصفحة غير موجودة</h2><a class="btn" href="#/">الرئيسية</a></div>');
  } catch (e) { view(errBox(e.message)); }
  updateCartBar();
}

// ---------- الأحداث ----------
const actions = {
  cat(el) { state.cat = el.dataset.v; document.querySelectorAll('#chips .chip').forEach((c) => c.classList.toggle('on', c === el)); loadGrid(); },
  inc(el) { const p = currentFamily.products.find((x) => x.id == el.dataset.id); if (changeCart(currentFamily.family, p, 1)) renderProds(); },
  dec(el) { const p = currentFamily.products.find((x) => x.id == el.dataset.id); if (changeCart(currentFamily.family, p, -1)) renderProds(); },
  cinc(el) { const p = cart.items.find((i) => (i.key || String(i.id)) === el.dataset.id); p.qty = Math.min(50, p.qty + 1); saveCart(); renderCartItems(); renderSummary(); },
  cdec(el) {
    const i = cart.items.find((x) => (x.key || String(x.id)) === el.dataset.id); i.qty -= 1;
    cart.items = cart.items.filter((x) => x.qty > 0);
    if (!cart.items.length) { cart = { family_id: null, family_name: '', items: [] }; saveCart(); return viewCart(); }
    saveCart(); renderCartItems(); renderSummary(); loadSchedule();
  },
  pickday(el) { state.co.date = el.dataset.d; state.co.slot = ''; renderSchedule(); },
  pickslot(el) { state.co.slot = el.dataset.v; renderSchedule(); },
  async logout() { await api('/api/auth/logout', 'POST'); state.me = null; renderNav(); location.hash = '#/'; toast('تم تسجيل الخروج'); },
  tab(el) { state.dash.tab = el.dataset.v; state.dash.edit = null; router(); },
  ofilter(el) { state.dash.filter = el.dataset.v; loadOrders(); },
  async ostatus(el) {
    if (['rejected', 'cancelled'].includes(el.dataset.v) && !confirm('متأكد؟ ما تقدر ترجع عن هذا الإجراء.')) return;
    try { await api('/api/my/orders/' + el.dataset.id, 'PATCH', { status: el.dataset.v }); await loadOrders(); loadStats(); toast('تم تحديث الطلب'); } catch (e) { toast(e.message); }
  },
  pedit(el) { state.dash.edit = state.myProducts.find((p) => p.id == el.dataset.id); loadMyProducts().then(() => window.scrollTo(0, 0)); },
  pcancel() { state.dash.edit = null; loadMyProducts(); },
  async pdel(el) { if (!confirm('حذف المنتج؟')) return; try { await api('/api/my/products/' + el.dataset.id, 'DELETE'); loadMyProducts(); toast('تم الحذف'); } catch (e) { toast(e.message); } },
  copylink() { const i = $('#plink'); i.select(); navigator.clipboard?.writeText(i.value).then(() => toast('تم نسخ الرابط')).catch(() => document.execCommand('copy')); },
  star(el) { pickedRating = +el.dataset.n; document.querySelectorAll('#starpick button').forEach((b) => b.classList.toggle('on', +b.dataset.n <= pickedRating)); },
};
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el && actions[el.dataset.act]) actions[el.dataset.act](el, e); });
document.addEventListener('change', (e) => {
  if (e.target.id === 'city') { state.city = e.target.value; loadGrid(); }
});
document.addEventListener('input', (e) => {
  const k = e.target.dataset?.ck;
  if (k && k !== 'method') state.co[k] = e.target.value;
});
document.addEventListener('change', (e) => {
  if (e.target.dataset?.ck === 'method') { state.co.method = e.target.value; renderAddr(); renderSummary(); }
});

const formHandlers = {
  search(f) { state.q = f.q.value.trim(); loadGrid(); loadProductHits(); },
  order(f) { submitOrder(f); },
  track(f) { runTrack(f); },
  async review(f) {
    if (!pickedRating) { $('#reverr').innerHTML = errBox('اختر عدد النجوم'); return; }
    try {
      await api('/api/orders/review', 'POST', { code: f.dataset.code, phone: f.dataset.phone, rating: pickedRating, comment: f.comment.value, items: Object.entries(pickedItems).map(([product_id, rating]) => ({ product_id: +product_id, rating })) });
      toast('شكراً على تقييمك 💚'); $('form[data-form=track]').requestSubmit();
    } catch (e) { $('#reverr').innerHTML = errBox(e.message); }
  },
  async login(f) {
    try { await api('/api/auth/login', 'POST', { email: f.email.value, password: f.password.value }); await refreshMe(); location.hash = '#/dashboard'; }
    catch (e) { $('#autherr').innerHTML = errBox(e.message); }
  },
  async register(f) {
    try {
      await api('/api/auth/register', 'POST', regBody(f));
      await refreshMe(); location.hash = '#/dashboard'; toast('أهلاً فيك في سفرة! ابدأ بإضافة منتجاتك');
      state.dash.tab = 'products';
    } catch (e) { $('#autherr').innerHTML = errBox(e.message); }
  },
  async product(f) {
    const fd = new FormData(f), e = state.dash.edit;
    const body = { name: fd.get('name'), price: +fd.get('price'), description: fd.get('description'), emoji: fd.get('emoji'), prep_hours: +fd.get('prep_hours'), available: fd.get('available') === 'on', stock: fd.get('stock') === '' ? null : +fd.get('stock'), old_price: fd.get('old_price') === '' ? null : +fd.get('old_price'), options: parseOptLines(fd.get('opt_sizes'), fd.get('opt_addons')) };
    try {
      const rs = await api(e ? '/api/my/products/' + e.id : '/api/my/products', e ? 'PUT' : 'POST', body);
      const pid = e ? e.id : rs.id, file = fd.get('img');
      if (file && file.size) await api(`/api/my/products/${pid}/image`, 'PUT', { data: await compressImage(file) });
      else if (e && fd.get('rmimg')) await api(`/api/my/products/${pid}/image`, 'DELETE');
      state.dash.edit = null; await loadMyProducts(); toast('تم الحفظ ✅');
    } catch (er) { $('#perr').innerHTML = errBox(er.message); }
  },
  async profile(f) {
    const fd = new FormData(f);
    const body = {
      name: fd.get('name'), city: fd.get('city'), bio: fd.get('bio'), phone: fd.get('phone'), emoji: fd.get('emoji'),
      working_days: fd.getAll('day').map(Number), slot_start: fd.get('slot_start'), slot_end: fd.get('slot_end'),
      daily_capacity: +fd.get('daily_capacity'), min_lead_hours: +fd.get('min_lead_hours'), delivery_fee: +fd.get('delivery_fee'),
      allows_pickup: fd.get('allows_pickup') === 'on', allows_delivery: fd.get('allows_delivery') === 'on', is_open: fd.get('is_open') === 'on',
    };
    try { await api('/api/my/profile', 'PUT', body); await refreshMe(); toast('تم حفظ الإعدادات ✅'); $('#serr').innerHTML = ''; }
    catch (e) { $('#serr').innerHTML = errBox(e.message); window.scrollTo(0, 0); }
  },
};
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault(); formHandlers[f.dataset.form]?.(f);
});

// ======================= تبويب الطلبات (طلباتي) =======================
// ======================= تبويب البحث =======================
function viewSearch() {
  const cats = Object.entries(state.meta.categories);
  view(`<form data-form="search" class="search" style="margin-bottom:10px"><input id="sq" type="search" name="q" placeholder="ابحث عن أكلة أو منتج أو أسرة..." value="${esc(state.q)}"></form>
    <div class="row between"><div class="chips" id="chips"><button type="button" class="chip ${!state.cat ? 'on' : ''}" data-act="cat" data-v="">الكل</button>
    ${cats.map(([k, c]) => `<button type="button" class="chip ${state.cat === k ? 'on' : ''}" data-act="cat" data-v="${k}">${c.emoji} ${esc(c.label)}</button>`).join('')}</div>
    <select id="city" style="width:auto;min-width:120px"><option value="">كل المدن</option></select></div><div id="grid" class="cards"></div><div id="phits"></div>`);
  loadGrid(); loadProductHits(); $('#sq').focus();
}
let sqT;
document.addEventListener('input', (e) => { if (e.target.id === 'sq') { state.q = e.target.value.trim(); clearTimeout(sqT); sqT = setTimeout(() => { loadGrid(); loadProductHits(); }, 300); } });

// ======================= حسابي =======================
function viewAccount() {
  const me = state.me;
  view(`<h1>حسابي</h1><div class="stack" style="max-width:560px">
    <div class="card menu">${me
      ? `<div class="row"><span class="avatar sm" style="background:var(--green)">${esc(me.emoji)}</span><div class="grow"><b>${esc(me.name)}</b><div class="small muted">${esc(me.email)}</div></div></div>
         <a href="#/dashboard">📋 لوحة تحكم الأسرة</a><button type="button" data-act="logout">🚪 تسجيل الخروج</button>`
      : `<a href="#/login">🏠 دخول الأسر المنتجة</a><a href="#/join">✨ انضم لسفرة كأسرة أو متجر</a>`}
      <a href="#/favorites">❤️ المفضلة</a><a href="#/admin">🔐 دخول الإدارة والموظفين</a><button type="button" data-act="install">📲 ثبّت التطبيق على جوالك</button><a href="#/support">💬 الدعم الفني (محادثة مباشرة)</a><a href="#/driver">🚚 بوابة المناديب (دخول / تسجيل مندوب)</a><a href="#/orders">🧾 طلباتي</a></div>
    <form class="card" data-form="complaint"><h3>💬 شكوى أو اقتراح</h3><div id="cerr"></div>
      <div class="grid2"><div class="field"><label>الاسم</label><input name="name" maxlength="60" required></div><div class="field"><label>الجوال</label><input name="phone" inputmode="tel" required></div></div>
      <div class="field"><label>رقم الطلب (اختياري)</label><input name="order_code" maxlength="12"></div>
      <div class="field"><label>رسالتك</label><textarea name="message" maxlength="800" required></textarea></div><button class="btn block" type="submit">إرسال</button></form></div>`);
}

// ======================= بوابة المناديب =======================
const drv = { me: null, mode: 'login' };
async function viewDriver() {
  drv.me = (await api('/api/driver/me')).driver;
  if (!drv.me) {
    const reg = drv.mode === 'register';
    return view(`<div class="card" style="max-width:460px;margin:16px auto"><h1>🚚 بوابة المناديب</h1>
      <div class="tabs"><button type="button" class="${reg ? '' : 'on'}" data-act="dmode" data-v="login">دخول</button><button type="button" class="${reg ? 'on' : ''}" data-act="dmode" data-v="register">تسجيل مندوب جديد</button></div>
      <form data-form="${reg ? 'driverreg' : 'driverlogin'}"><div id="autherr"></div>
      ${reg ? '<div class="field"><label>الاسم</label><input name="name" maxlength="60" required></div>' : ''}
      <div class="field"><label>رقم الجوال</label><input name="phone" inputmode="tel" placeholder="05xxxxxxxx" required></div>
      ${reg ? `<div class="grid2"><div class="field"><label>نوع السيارة</label><select name="vehicle">${state.meta.vehicles.map((v) => `<option>${esc(v)}</option>`).join('')}</select></div><div class="field"><label>المدينة</label><input name="city" maxlength="40" required></div></div>` : ''}
      <div class="field"><label>كلمة المرور${reg ? ' (8 خانات على الأقل)' : ''}</label><input name="password" type="password" minlength="${reg ? 8 : 1}" required></div>
      <button class="btn block" type="submit">${reg ? 'إرسال طلب التسجيل' : 'دخول'}</button></form>
      ${reg ? '<p class="small muted">بعد التسجيل تراجع الإدارة طلبك، وتقدر تدخل وتستقبل الطلبات بمجرد الموافقة.</p>' : ''}</div>`);
  }
  const d = drv.me, ap = d.status === 'approved';
  view(`<div class="card row between"><div><h2 style="margin:0">أهلاً ${esc(d.name)}</h2><div class="small muted">${esc(d.vehicle)} · ${esc(d.city)}</div></div>
    <div class="row">${ap ? `<button type="button" class="btn ${d.available ? '' : 'alt'}" data-act="davail">${d.available ? '🟢 متاح' : '⚪ غير متاح'}</button>` : `<span class="tag gold">${d.status === 'pending' ? 'قيد المراجعة' : 'غير مفعّل'}</span>`}
    <button type="button" class="btn sm alt" data-act="dlogout">خروج</button></div></div><div id="dbody" style="margin-top:14px"></div>`);
  loadDriver(); state.timer = setInterval(loadDriver, 10000);
}
async function loadDriver() {
  const box = $('#dbody'); if (!box) return;
  try {
    const d = await api('/api/driver/orders');
    if (d.my_orders.length && drv.me.status === 'approved') startGeo(); else stopGeo();
    box.innerHTML = `${d.my_orders.length ? '<div class="ok">📡 موقعك يُشارك مع العميل مباشرة. أبقِ هذي الصفحة مفتوحة والشاشة شغالة.</div>' : ''}<h3>طلباتي الحالية</h3>${d.my_orders.length ? d.my_orders.map((o) => `<div class="card order"><div class="row between"><b>${esc(o.code)}</b><span class="tag blue">${esc(STATUS[o.status][0])}</span></div>
      <div class="small">🏠 الاستلام من: <b>${esc(o.family.name)}</b> (${esc(o.family.city)}) <a href="tel:${esc(o.family.phone)}">📞</a></div>
      <div class="small">📍 ${o.gift_to ? '🎁 هدية: ' + esc(o.gift_to) + ' <a href="tel:' + esc(o.gift_phone) + '">📞</a>' : esc(o.customer_name)} — ${esc(o.customer_address)} <a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${o.dest_lat != null ? o.dest_lat + ',' + o.dest_lng : encodeURIComponent(o.customer_address)}">🧭 ابدأ الملاحة</a></div>
      ${o.notes ? `<div class="small">📝 ${esc(o.notes)}</div>` : ''}<div class="row between" style="margin-top:8px"><span>${o.payment_status === 'paid' ? '✅ مدفوع إلكترونياً — لا تحصّل مبلغاً' : '💵 يحصّل <b>' + money(o.total) + '</b>'}</span><span class="row"><a class="btn sm alt" href="tel:${esc(o.customer_phone)}">📞 العميل</a>
      <button type="button" class="btn sm" data-act="dstat" data-id="${o.id}" data-v="${o.status === 'ready' ? 'on_the_way' : 'delivered'}">${o.status === 'ready' ? 'استلمت الطلب وفي الطريق' : 'تم التوصيل'}</button></span></div></div>`).join('') : '<div class="muted">لا توجد طلبات حالية.</div>'}
      <h3 style="margin-top:18px">طلبات جاهزة للاستلام في ${esc(drv.me.city)}</h3>${drv.me.available ? (d.available_orders.length ? d.available_orders.map((o) => `<div class="card order"><div class="row between"><b>${esc(o.code)}</b><span class="price">أجرة التوصيل ${money(o.delivery_fee)}</span></div>
      <div class="small">🏠 ${esc(o.family.name)} — ${esc(o.family.city)}</div><button type="button" class="btn block" style="margin-top:8px" data-act="dacc" data-id="${o.id}">قبول التوصيل</button></div>`).join('') : '<div class="muted">لا توجد طلبات جاهزة الآن، تتحدث القائمة تلقائياً.</div>') : '<div class="muted">فعّل حالة «متاح» لترى الطلبات.</div>'}
      <p class="small muted">✅ أنجزت ${d.delivered_count} توصيلة</p>`;
  } catch (e) { box.innerHTML = errBox(e.message); }
}

// ======================= لوحة الإدارة (صفحة مخفية: #/admin) =======================
const adm = { tab: 'stats', of: 'active', q: '', fam: null, th: null, map: null, mk: {} };
const ORDER_LBL = { ready: 'جاهز', on_the_way: 'في الطريق' };
const ATABS = [['stats', '📊 الإحصائيات'], ['orders', '📦 الطلبات'], ['families', '🏠 الأسر'], ['drivers', '🚚 المناديب'], ['customers', '👥 العملاء'], ['live', '🗺️ الخريطة'], ['finance', '💰 المالية'], ['support', '🎧 الدعم'], ['complaints', '📝 الشكاوى'], ['coupons', '🎟️ الكوبونات'], ['reports', '📈 التقارير'], ['staff', '🧑‍💼 الموظفون'], ['audit', '📜 السجل']];
const APPR = { pending: ['بانتظار القبول', 'gold'], approved: ['معتمد', ''], rejected: ['مرفوض', 'red'], blocked: ['محظور', 'red'] };
// زر عام ينفّذ طلب API ثم يحدّث الصفحة (يستخدمه الأدمن لكل الإجراءات)
const aBtn = (label, url, body, cls = '', m = 'PATCH', ask = '') => `<button type="button" class="btn sm ${cls}" data-act="aset" data-u="${url}" data-m="${m}" data-b="${esc(JSON.stringify(body))}" data-c="${esc(ask)}">${label}</button>`;
async function viewAdmin() {
  let ok = false; try { const me = await api('/api/admin/me'); ok = me.admin; adm.role = me.role; } catch { /* */ }
  if (!ok) return view(`<div class="card" style="max-width:400px;margin:30px auto"><h1>🔐 الإدارة</h1><form data-form="adminlogin"><div id="autherr"></div><div class="field"><label>اسم المستخدم (للموظفين فقط — اتركه فارغاً للمالك)</label><input name="username" autocomplete="username" autocapitalize="off"></div><div class="field"><label>كلمة المرور</label><input name="password" type="password" required autocomplete="current-password"></div><button class="btn block" type="submit">دخول</button></form></div>`);
  view(`<div class="row between"><h1>لوحة الإدارة</h1><button type="button" class="btn sm alt" data-act="alogout">خروج</button></div>
    <div class="tabs">${visTabs().map(([k, l]) => `<button type="button" class="${adm.tab === k ? 'on' : ''}" data-act="atab" data-v="${k}">${l}</button>`).join('')}</div><div id="abody"></div>`);
  await loadAdmin();
  if (['stats', 'orders', 'live', 'support'].includes(adm.tab)) state.timer = setInterval(() => loadAdmin(true), 15000);
}
async function loadAdmin(silent) {
  const box = $('#abody'); if (!box) return;
  try {
    if (adm.tab === 'stats') {
      const s = await api('/api/admin/stats');
      const L = [['orders_today', 'طلبات اليوم'], ['sales_today', 'مبيعات اليوم', 1], ['profit_today', 'أرباح المنصة اليوم', 1], ['active_orders', 'طلبات نشطة'], ['families_active', 'أسر نشطة'], ['families_pending', 'أسر بانتظار القبول'], ['drivers_approved', 'المناديب'], ['drivers_available', 'مناديب متاحون الآن'], ['drivers_pending', 'مناديب بانتظار القبول'], ['customers', 'العملاء'], ['orders_total', 'إجمالي الطلبات'], ['profit_total', 'إجمالي الأرباح', 1], ['complaints_open', 'شكاوى مفتوحة'], ['support_open', 'رسائل دعم جديدة'], ['online_paid_total', 'مدفوعات إلكترونية', 1]];
      box.innerHTML = `<div class="stats">${L.map(([k, l, m]) => `<div class="card stat"><b>${m ? money(s[k]) : s[k]}</b><span>${l}</span></div>`).join('')}</div>${barsHtml(s.daily)}`;
    } else if (adm.tab === 'orders') {
      if (!silent || !$('#olist')) box.innerHTML = `<input id="aq" type="search" placeholder="بحث برقم الطلب أو اسم/جوال العميل" value="${esc(adm.q)}" style="margin-bottom:10px"><div class="chips">${[['active', 'النشطة'], ['', 'الكل'], ['delivered', 'المكتملة'], ['cancelled', 'الملغية']].map(([k, l]) => `<button type="button" class="chip ${adm.of === k ? 'on' : ''}" data-act="aof" data-v="${k}">${l}</button>`).join('')}</div><div id="olist"></div>`;
      const [{ orders, statuses }, { drivers }] = await Promise.all([api(`/api/admin/orders?status=${adm.of}&q=${encodeURIComponent(adm.q)}`), api('/api/admin/drivers')]);
      const ds = drivers.filter((d) => d.status === 'approved');
      $('#olist').innerHTML = orders.length ? orders.map((o) => `<div class="card order"><div class="row between"><b>${esc(o.code)} · ${esc(o.family_name)}</b><span class="tag ${(STATUS[o.status] || [0, ''])[1]}">${esc(statuses[o.status])}</span>${o.payment_method === 'online' ? ` <span class="tag ${o.payment_status === 'paid' ? '' : 'gold'}">💳 ${PAYLBL[o.payment_status] || o.payment_status}</span>` : ''}${o.payment_status === 'refund_failed' ? aBtn('إعادة الاسترداد', '/api/admin/orders/' + o.id + '/refund', {}, 'danger', 'POST') : ''}</div>
        <div class="small muted">👤 ${esc(o.customer_name)} · ${esc(o.customer_phone)} · ${o.method === 'delivery' ? '🚚 ' + esc(o.customer_address) : '🏠 استلام'} · ${money(o.total)}</div>
        <div class="grid2" style="margin-top:8px"><div><label class="small">الحالة</label><select data-ao="status" data-id="${o.id}">${Object.entries(statuses).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
        <div><label class="small">المندوب</label><select data-ao="driver" data-id="${o.id}"><option value="0">— بدون —</option>${ds.map((d) => `<option value="${d.id}" ${d.id === o.driver_id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div></div></div>`).join('') : '<div class="empty">لا توجد طلبات.</div>';
    } else if (adm.tab === 'families') {
      if (adm.fam) {
        const { products } = await api(`/api/admin/families/${adm.fam}/products`);
        box.innerHTML = `<button type="button" class="btn sm alt" data-act="afamback">← رجوع للأسر</button><h3 style="margin-top:12px">وجبات الأسرة</h3>
          <form class="card" data-form="aprod"><div class="grid2"><div class="field"><label>الاسم</label><input name="name" required></div><div class="field"><label>السعر</label><input name="price" type="number" step="0.5" required></div></div><input type="hidden" name="prep_hours" value="2"><button class="btn sm" type="submit">➕ إضافة وجبة</button></form>
          ${products.map((p) => `<div class="card arow"><span>${esc(p.emoji)} <b>${esc(p.name)}</b> ${p.available ? '' : '<span class="tag red">موقوفة</span>'}</span><span class="row"><input id="pp${p.id}" type="number" step="0.5" value="${p.price}" style="width:90px"><button type="button" class="btn sm" data-act="aprice" data-id="${p.id}">حفظ السعر</button><label class="btn sm alt">📷<input type="file" accept="image/*" data-aimg="${p.id}" hidden></label>${aBtn(p.available ? 'إيقاف' : 'تفعيل', '/api/admin/products/' + p.id, { available: !p.available }, 'alt', 'PUT')}${aBtn('حذف', '/api/admin/products/' + p.id, {}, 'danger', 'DELETE', 'حذف الوجبة؟')}</span></div>`).join('')}`;
      } else {
        const { families } = await api('/api/admin/families');
        box.innerHTML = families.map((f) => `<div class="card arow"><div><b>${esc(f.name)}</b> <span class="tag ${APPR[f.approval][1]}">${APPR[f.approval][0]}</span> ${f.suspended ? '<span class="tag red">موقوفة</span>' : ''}<div class="small muted">${esc(f.city)} · ${esc(f.phone)} · ${f.orders_count} طلب</div></div>
          <div class="row">${f.approval !== 'approved' ? aBtn('قبول', '/api/admin/families/' + f.id, { approval: 'approved' }) : ''}${f.approval === 'pending' ? aBtn('رفض', '/api/admin/families/' + f.id, { approval: 'rejected' }, 'danger') : ''}
          ${aBtn(f.suspended ? 'إلغاء الإيقاف' : 'إيقاف المتجر', '/api/admin/families/' + f.id, { suspended: !f.suspended }, 'alt')}${aBtn(f.verified ? 'إلغاء التوثيق' : '✓ توثيق', '/api/admin/families/' + f.id, { verified: !f.verified }, 'alt')}<button type="button" class="btn sm alt" data-act="afam" data-id="${f.id}">الوجبات</button></div></div>`).join('') || '<div class="empty">لا توجد أسر.</div>';
      }
    } else if (adm.tab === 'drivers') {
      const { drivers } = await api('/api/admin/drivers');
      box.innerHTML = drivers.map((d) => `<div class="card arow"><div><b>${esc(d.name)}</b> <span class="tag ${APPR[d.status][1]}">${APPR[d.status][0]}</span> ${d.available ? '<span class="tag">متاح</span>' : ''}<div class="small muted">${esc(d.phone)} · ${esc(d.vehicle)} · ${esc(d.city)} · ✅ ${d.delivered} · 🔄 ${d.active}</div></div>
        <div class="row">${d.status === 'pending' ? aBtn('قبول', '/api/admin/drivers/' + d.id, { status: 'approved' }) + aBtn('رفض', '/api/admin/drivers/' + d.id, { status: 'rejected' }, 'danger') : ''}${d.status === 'approved' ? aBtn('حظر', '/api/admin/drivers/' + d.id, { status: 'blocked' }, 'danger', 'PATCH', 'حظر المندوب؟') : ''}${d.status === 'blocked' || d.status === 'rejected' ? aBtn('تفعيل', '/api/admin/drivers/' + d.id, { status: 'approved' }) : ''}</div></div>`).join('') || '<div class="empty">لا يوجد مناديب.</div>';
    } else if (adm.tab === 'live') {
      if (!$('#amap')) { box.innerHTML = '<div id="amap" class="map tall"></div><div id="alive" class="row small muted" style="margin-top:8px;gap:16px"></div>'; adm.map = mkMap('amap'); adm.mk = {}; adm.fit = true; }
      const d = await api('/api/admin/live'), seen = new Set(), pts = [];
      const put = (k, ll, ic, tip) => { seen.add(k); pts.push(ll); if (adm.mk[k]) { adm.mk[k].setLatLng(ll); adm.mk[k].setTooltipContent(tip); } else adm.mk[k] = L.marker(ll, { icon: ic }).bindTooltip(tip).addTo(adm.map); };
      d.drivers.forEach((x) => put('d' + x.id, [x.lat, x.lng], mkIcon('drv', x.active ? '🚚' : '🟢'), `${x.name} · ${x.active ? x.active + ' طلب' : 'متاح'}`));
      d.orders.forEach((o) => { if (o.dest_lat != null) put('o' + o.id, [o.dest_lat, o.dest_lng], mkIcon('dst', '📍'), `${o.code} · ${ORDER_LBL[o.status]}`); if (o.fam_lat != null) put('f' + o.id, [o.fam_lat, o.fam_lng], mkIcon('shop', '🏠'), o.family_name); });
      for (const k of Object.keys(adm.mk)) if (!seen.has(k)) { adm.mk[k].remove(); delete adm.mk[k]; }
      if (adm.fit && pts.length) { adm.map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 15 }); adm.fit = false; }
      $('#alive').innerHTML = `<span>🚚 مناديب على الخريطة: <b>${d.drivers.length}</b></span><span>📦 طلبات جارية: <b>${d.orders.length}</b></span>`;
    } else if (adm.tab === 'support') {
      if (adm.th) {
        const d = await api('/api/admin/support/' + adm.th);
        if (!$('#achat') || !silent) { box.innerHTML = `<button type="button" class="btn sm alt" data-act="asupback">← المحادثات</button><div class="card chatbox" style="margin-top:10px"><div class="row between" style="padding:12px 14px;border-bottom:1px solid var(--line)"><div><b>${esc(d.thread.name)}</b> <span class="tag">${esc(d.thread.kind)}</span><div class="small muted">${esc(d.thread.phone)}${d.thread.order_code ? ' · طلب ' + esc(d.thread.order_code) : ''}</div></div>${aBtn(d.thread.status === 'open' ? 'إغلاق' : 'إعادة فتح', '/api/admin/support/' + d.thread.id, { status: d.thread.status === 'open' ? 'closed' : 'open' }, 'alt')}</div><div id="achat" class="chat"></div><form data-form="areply" class="chatform"><input name="body" maxlength="1000" placeholder="اكتب الرد..." autocomplete="off" required><button class="btn" type="submit">إرسال</button></form></div>`; achatN = -1; }
        if (d.messages.length !== achatN) { achatN = d.messages.length; $('#achat').innerHTML = bubbles(d.messages, 'admin'); $('#achat').scrollTop = 1e9; }
      } else {
        const { threads } = await api('/api/admin/support');
        box.innerHTML = threads.map((t) => `<button type="button" class="card arow thr" data-act="athread" data-id="${t.id}"><div><b>${esc(t.name)}</b> <span class="tag ${t.status === 'open' ? '' : 'red'}">${t.status === 'open' ? esc(t.kind) : 'مغلقة'}</span><div class="small muted">${esc((t.last || '').slice(0, 70))}</div></div>${t.unread_admin ? `<span class="badge">${t.unread_admin}</span>` : ''}</button>`).join('') || '<div class="empty"><div class="big">🎧</div>لا توجد محادثات دعم بعد.</div>';
      }
    } else if (adm.tab === 'coupons') {
      const { coupons, families } = await api('/api/admin/coupons');
      box.innerHTML = `<form class="card" data-form="acoupon"><h3 style="margin-top:0">🎟️ إنشاء كوبون</h3><div class="grid2"><div class="field"><label>الرمز</label><input name="code" maxlength="20" required placeholder="RAMADAN20" style="text-transform:uppercase"></div><div class="field"><label>النوع</label><select name="kind"><option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت</option></select></div></div>
        <div class="grid2"><div class="field"><label>القيمة</label><input name="value" type="number" step="0.5" required></div><div class="field"><label>حد أدنى للطلب</label><input name="min_order" type="number" value="0"></div></div>
        <div class="grid2"><div class="field"><label>أقصى خصم (اختياري)</label><input name="max_discount" type="number"></div><div class="field"><label>عدد الاستخدامات (اختياري)</label><input name="usage_limit" type="number"></div></div>
        <div class="grid2"><div class="field"><label>ينتهي في (اختياري)</label><input name="ends_at" type="date"></div><div class="field"><label>متجر محدد (اختياري)</label><select name="family_id"><option value="">كل المتاجر</option>${families.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select></div></div>
        <button class="btn sm" type="submit">إضافة الكوبون</button></form>
        ${coupons.map((c) => `<div class="card arow"><div><b>${esc(c.code)}</b> <span class="tag ${c.active ? '' : 'red'}">${c.active ? 'فعّال' : 'موقوف'}</span><div class="small muted">${c.kind === 'percent' ? c.value + '%' : money(c.value)} · حد أدنى ${money(c.min_order)} · استُخدم ${c.used}${c.usage_limit ? '/' + c.usage_limit : ''}${c.ends_at ? ' · حتى ' + esc(c.ends_at) : ''}${c.family_name ? ' · ' + esc(c.family_name) : ''}</div></div>
        <div class="row">${aBtn(c.active ? 'إيقاف' : 'تفعيل', '/api/admin/coupons/' + c.id, { active: !c.active }, 'alt')}${aBtn('حذف', '/api/admin/coupons/' + c.id, {}, 'danger', 'DELETE', 'حذف الكوبون؟')}</div></div>`).join('')}`;
    } else if (adm.tab === 'reports') {
      const r = await api('/api/admin/reports');
      box.innerHTML = `<div class="card"><h3 style="margin-top:0">أعلى المتاجر مبيعاً (30 يوماً)</h3>${r.top_families.map((x) => `<div class="row between small" style="padding:6px 0"><span>${esc(x.name)} · ${x.orders} طلب</span><b>${money(x.sales)}</b></div>`).join('') || '<div class="muted">لا بيانات بعد.</div>'}</div>
        <div class="card" style="margin-top:12px"><h3 style="margin-top:0">أكثر المنتجات طلباً (30 يوماً)</h3>${r.top_products.map((x) => `<div class="row between small" style="padding:6px 0"><span>${esc(x.name)} · ${x.qty} قطعة</span><b>${money(x.sales)}</b></div>`).join('') || '<div class="muted">لا بيانات بعد.</div>'}</div>
        ${(r.waitlist || []).length ? `<div class="card" style="margin-top:12px"><h3 style="margin-top:0">📍 مدن ينتظر عملاؤها أسراً</h3>${r.waitlist.map((x) => `<div class="row between small" style="padding:4px 0"><span>${esc(x.city)}</span><b>${x.n} عميل</b></div>`).join('')}</div>` : ''}
        <div class="card" style="margin-top:12px"><b>الكوبونات:</b> ${r.coupons.n} طلب بخصم إجمالي ${money(r.coupons.discount)}</div>`;
    } else if (adm.tab === 'staff') {
      const { staff } = await api('/api/admin/staff');
      box.innerHTML = `<form class="card" data-form="astaff"><h3 style="margin-top:0">🧑‍💼 إضافة موظف</h3><div class="grid2"><div class="field"><label>الاسم</label><input name="name" maxlength="60" required></div><div class="field"><label>اسم المستخدم</label><input name="username" maxlength="30" required autocapitalize="off"></div></div>
        <div class="grid2"><div class="field"><label>كلمة المرور (8 خانات+)</label><input name="password" type="text" minlength="8" required></div><div class="field"><label>الصلاحية</label><select name="role"><option value="support">دعم فني (محادثات وشكاوى، يشاهد الطلبات)</option><option value="operations">عمليات (طلبات ومناديب ومتاجر)</option><option value="finance">مالية (مستحقات وتقارير)</option></select></div></div>
        <button class="btn sm" type="submit">إضافة</button></form>
        ${staff.map((s) => `<div class="card arow"><div><b>${esc(s.name)}</b> <span class="tag">${ROLE_LBL[s.role] || esc(s.role)}</span> ${s.active ? '' : '<span class="tag red">موقوف</span>'}<div class="small muted">@${esc(s.username)}</div></div><div class="row">${aBtn(s.active ? 'إيقاف' : 'تفعيل', '/api/admin/staff/' + s.id, { active: !s.active }, 'alt')}</div></div>`).join('') || '<div class="empty">لا يوجد موظفون بعد.</div>'}`;
    } else if (adm.tab === 'audit') {
      const { log } = await api('/api/admin/audit');
      box.innerHTML = `<p class="muted small">آخر 200 عملية إدارية (تُسجَّل تلقائياً).</p>${log.map((l) => `<div class="card" style="margin-bottom:8px;padding:10px 14px"><div class="row between small"><b>${esc(l.actor)}</b><span class="muted">${esc(l.created_at)}</span></div><div class="small" dir="ltr" style="text-align:left">${esc(l.action)}</div><div class="small muted" dir="ltr" style="text-align:left;word-break:break-all">${esc(l.detail)}</div></div>`).join('') || '<div class="empty">لا توجد عمليات.</div>'}`;
    } else if (adm.tab === 'finance') {
      const { rows, pending_refunds } = await api('/api/admin/finance');
      box.innerHTML = `${pending_refunds ? `<div class="err">⚠️ ${pending_refunds} طلب فشل استرداده، افتح «الطلبات» وأعد المحاولة.</div>` : ''}<p class="muted small">مستحقات الأسر عن الطلبات المدفوعة إلكترونياً والمسلَّمة (بعد خصم عمولة المنصة، وبدون رسوم التوصيل). بعد تحويل المبلغ للأسرة اضغط «تم التحويل».</p>${rows.map((r) => `<div class="card arow"><div><b>${esc(r.name)}</b><div class="small muted">${r.orders} طلب · مبيعات ${money(r.sales)} · عمولة ${money(r.fees)}${r.credit ? ' · تعويض كوبونات ' + money(r.credit) : ''}</div></div><div class="row"><b class="price">${money(r.due)}</b>${aBtn('تم التحويل', '/api/admin/finance/payout', { family_id: r.family_id }, '', 'POST', 'تأكيد أنك حوّلت ' + money(r.due) + ' إلى ' + r.name + '؟')}</div></div>`).join('') || '<div class="empty"><div class="big">💰</div>لا توجد مستحقات معلّقة.</div>'}`;
    } else if (adm.tab === 'customers') {
      const { customers } = await api('/api/admin/customers');
      box.innerHTML = customers.map((c) => `<div class="card arow"><div><b>${esc(c.name)}</b><div class="small muted">${esc(c.phone)}</div></div><div class="small">${c.orders} طلب · ${money(c.spent)}</div></div>`).join('') || '<div class="empty">لا يوجد عملاء بعد.</div>';
    } else {
      const { complaints } = await api('/api/admin/complaints');
      box.innerHTML = complaints.map((c) => `<div class="card"><div class="row between"><b>${esc(c.name)} · ${esc(c.phone)}</b><span class="tag ${c.status === 'open' ? 'gold' : ''}">${c.status === 'open' ? 'مفتوحة' : 'تمت'}</span></div>${c.order_code ? `<div class="small muted">طلب ${esc(c.order_code)}</div>` : ''}<p>${esc(c.message)}</p>${aBtn(c.status === 'open' ? 'تمت المعالجة' : 'إعادة فتح', '/api/admin/complaints/' + c.id, { status: c.status === 'open' ? 'resolved' : 'open' }, 'alt')}</div>`).join('') || '<div class="empty">لا توجد شكاوى.</div>';
    }
  } catch (e) { if (!silent) box.innerHTML = errBox(e.message); }
}
let aqT;
document.addEventListener('input', (e) => { if (e.target.id === 'aq') { adm.q = e.target.value.trim(); clearTimeout(aqT); aqT = setTimeout(() => loadAdmin(true), 400); } });
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-ao]'); if (!el) return;
  try { await api('/api/admin/orders/' + el.dataset.id, 'PATCH', el.dataset.ao === 'status' ? { status: el.value } : { driver_id: +el.value }); toast('تم التحديث ✅'); loadAdmin(true); } catch (er) { toast(er.message); }
});

// ======================= أحداث الشاشات الجديدة =======================
Object.assign(actions, {
  dmode(el) { drv.mode = el.dataset.v; viewDriver(); },
  async dlogout() { await api('/api/driver/logout', 'POST'); viewDriver(); },
  async davail() { try { await api('/api/driver/availability', 'PATCH', { available: !drv.me.available }); viewDriver(); } catch (e) { toast(e.message); } },
  async dacc(el) { try { await api(`/api/driver/orders/${el.dataset.id}/accept`, 'POST'); toast('تم قبول الطلب 🚚'); loadDriver(); } catch (e) { toast(e.message); loadDriver(); } },
  async dstat(el) { try { await api('/api/driver/orders/' + el.dataset.id, 'PATCH', { status: el.dataset.v }); toast('تم التحديث ✅'); loadDriver(); } catch (e) { toast(e.message); } },
  async alogout() { await api('/api/admin/logout', 'POST'); viewAdmin(); },
  atab(el) { adm.tab = el.dataset.v; adm.fam = null; router(); },
  aof(el) { adm.of = el.dataset.v; router(); },
  afam(el) { adm.fam = el.dataset.id; loadAdmin(); },
  afamback() { adm.fam = null; loadAdmin(); },
  async aset(el) {
    if (el.dataset.c && !confirm(el.dataset.c)) return;
    try { await api(el.dataset.u, el.dataset.m, JSON.parse(el.dataset.b)); toast('تم ✅'); loadAdmin(true); } catch (e) { toast(e.message); }
  },
  async aprice(el) { try { await api('/api/admin/products/' + el.dataset.id, 'PUT', { price: +$('#pp' + el.dataset.id).value }); toast('تم حفظ السعر ✅'); } catch (e) { toast(e.message); } },
});
Object.assign(formHandlers, {
  async complaint(f) { try { await api('/api/complaints', 'POST', Object.fromEntries(new FormData(f))); f.reset(); toast('وصلت رسالتك، شكراً لك 💚'); } catch (e) { $('#cerr').innerHTML = errBox(e.message); } },
  async driverlogin(f) { try { await api('/api/driver/login', 'POST', Object.fromEntries(new FormData(f))); viewDriver(); } catch (e) { $('#autherr').innerHTML = errBox(e.message); } },
  async driverreg(f) { try { await api('/api/driver/register', 'POST', Object.fromEntries(new FormData(f))); toast('تم إرسال طلبك للإدارة'); viewDriver(); } catch (e) { $('#autherr').innerHTML = errBox(e.message); } },
  async adminlogin(f) { try { await api('/api/admin/login', 'POST', Object.fromEntries(new FormData(f))); viewAdmin(); } catch (e) { $('#autherr').innerHTML = errBox(e.message); } },
  async aprod(f) { try { const b = Object.fromEntries(new FormData(f)); await api(`/api/admin/families/${adm.fam}/products`, 'POST', { name: b.name, price: +b.price, prep_hours: 2 }); toast('تمت الإضافة ✅'); loadAdmin(); } catch (e) { toast(e.message); } },
});

// ======================= صور المنتجات =======================
// نصغّر الصورة داخل الجوال (حتى 800px) ونضغطها قبل الرفع حتى تكون خفيفة وسريعة
function compressImage(file, max = 800, limit = 380000) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      let q = 0.85, out = cv.toDataURL('image/jpeg', q);
      while (out.length > limit && q > 0.4) { q -= 0.1; out = cv.toDataURL('image/jpeg', q); }
      out.length > limit + 20000 ? reject(new Error('الصورة كبيرة جداً، اختر صورة أخرى')) : resolve(out);
    };
    img.onerror = () => reject(new Error('تعذّر قراءة الصورة، جرّب صورة JPG أو PNG'));
    img.src = url;
  });
}
const pimg = (p) => (p.image_v ? `<img class="pimg" src="/api/products/${p.id}/image?v=${p.image_v}" alt="${esc(p.name || '')}" loading="lazy">` : esc(p.emoji));
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-aimg]'); if (!el || !el.files[0]) return;
  try { await api(`/api/admin/products/${el.dataset.aimg}/image`, 'PUT', { data: await compressImage(el.files[0]) }); toast('تم رفع الصورة ✅'); loadAdmin(true); } catch (er) { toast(er.message); }
});

// ======================= الخرائط (مكتبة Leaflet من ملفات موقعك نفسه) =======================
const RIYADH = [24.7136, 46.6753];
function mkMap(id, center = RIYADH, zoom = 12) {
  const m = L.map(id, { zoomControl: false }).setView(center, zoom);
  L.control.zoom({ position: 'bottomleft' }).addTo(m);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
  setTimeout(() => m.invalidateSize(), 80);
  return m;
}
// أيقونات الخريطة: drv=المندوب (يتحرك بسلاسة)، dst=العميل، shop=الأسرة
const mkIcon = (cls, emoji) => L.divIcon({ className: cls === 'drv' ? 'drvmk' : '', html: `<div class="mk ${cls}">${emoji}</div>`, iconSize: [42, 42], iconAnchor: [21, 21] });
function cleanupMaps() {
  if (state.tmap) { state.tmap.remove(); state.tmap = null; state.tmk = null; }
  if (adm.map) { adm.map.remove(); adm.map = null; adm.mk = {}; }
}
// خريطة تتبع الطلب عند العميل: تظهر فقط حين يكون المندوب «في الطريق» ويرسل موقعه
function updateTrackMap(d) {
  const wrap = $('#trackmapwrap'); if (!wrap) return;
  if (!d.live) { if (state.tmap) cleanupMaps(); wrap.innerHTML = ''; return; }
  const me = [d.live.lat, d.live.lng];
  if (!state.tmap) {
    wrap.innerHTML = '<div id="tmap" class="map"></div>';
    state.tmap = mkMap('tmap', me, 15); state.tmk = {};
    if (d.pickup) L.marker([d.pickup.lat, d.pickup.lng], { icon: mkIcon('shop', '🏠') }).addTo(state.tmap);
    if (d.dest) L.marker([d.dest.lat, d.dest.lng], { icon: mkIcon('dst', '📍') }).addTo(state.tmap);
    state.tmk.drv = L.marker(me, { icon: mkIcon('drv', '🚚'), zIndexOffset: 1000 }).addTo(state.tmap);
    if (d.dest) state.tmap.fitBounds(L.latLngBounds([me, [d.dest.lat, d.dest.lng]]).pad(0.35), { maxZoom: 16 });
  } else {
    state.tmk.drv.setLatLng(me);
    if (!state.tmap.getBounds().contains(me)) state.tmap.panTo(me);
  }
}

// ======================= مشاركة موقع المندوب أثناء التوصيل =======================
let geoW = null, wake = null, lastSend = 0;
function startGeo() {
  if (geoW !== null || !navigator.geolocation) return;
  geoW = navigator.geolocation.watchPosition((p) => {
    if (Date.now() - lastSend < 4000) return; lastSend = Date.now();
    api('/api/driver/location', 'POST', { lat: p.coords.latitude, lng: p.coords.longitude }).catch(() => {});
  }, () => toast('فعّل خدمة الموقع للمتصفح لتتبع التوصيل'), { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
  navigator.wakeLock?.request('screen').then((w) => { wake = w; }).catch(() => {}); // يمنع انطفاء الشاشة
}
function stopGeo() {
  if (geoW !== null) { navigator.geolocation.clearWatch(geoW); geoW = null; }
  wake?.release().catch(() => {}); wake = null;
}

// ======================= الدعم الفني (جهة العميل/الأسرة/المندوب) =======================
const SUPK = 'sufra_support'; let chatN = -1;
const bubbles = (ms, me) => ms.map((m) => `<div class="bub ${m.sender === me ? 'me' : 'them'}">${esc(m.body)}<small>${fmtClock(m.created_at)}</small></div>`).join('');
async function viewSupport(params) {
  chatN = -1;
  if (!localStorage.getItem(SUPK)) {
    const c = (() => { try { return JSON.parse(localStorage.getItem('sufra_cust')) || {}; } catch { return {}; } })();
    return view(`<h1>💬 الدعم الفني</h1><form class="card stack" data-form="supstart" style="max-width:520px"><p class="muted" style="margin:0">فريقنا يرد عليك هنا مباشرة. اكتب مشكلتك أو استفسارك.</p><div id="serr"></div>
      <div class="grid2"><div class="field"><label>الاسم</label><input name="name" value="${esc(c.name || state.me?.name || '')}" maxlength="60" required></div><div class="field"><label>الجوال</label><input name="phone" value="${esc(c.phone || '')}" inputmode="tel" required></div></div>
      <div class="field"><label>رقم الطلب (اختياري)</label><input name="order_code" value="${esc(params.get('order') || '')}" maxlength="12"></div>
      <div class="field"><label>رسالتك</label><textarea name="message" maxlength="1000" required></textarea></div><button class="btn block" type="submit">بدء المحادثة</button></form>`);
  }
  view(`<div class="row between"><h1>💬 الدعم الفني</h1><button type="button" class="btn sm alt" data-act="supnew">محادثة جديدة</button></div>
    <div class="card chatbox"><div id="chat" class="chat"></div><form data-form="supsend" class="chatform"><input name="body" maxlength="1000" placeholder="اكتب رسالتك..." autocomplete="off" required><button class="btn" type="submit">إرسال</button></form></div>`);
  await loadChat(); state.timer = setInterval(loadChat, 4000);
}
async function loadChat() {
  const box = $('#chat'); if (!box) return;
  try {
    const d = await api('/api/support/messages?t=' + encodeURIComponent(localStorage.getItem(SUPK)));
    if (d.messages.length !== chatN) { chatN = d.messages.length; box.innerHTML = bubbles(d.messages, 'user') + (d.messages.every((m) => m.sender === 'user') ? '<div class="bub them">أهلاً بك في سفرة 💚 وصلتنا رسالتك، وسنرد عليك خلال دقائق.</div>' : '') + (d.status === 'closed' ? '<div class="center small muted">تم إغلاق المحادثة، اكتب رسالة لإعادة فتحها.</div>' : ''); box.scrollTop = box.scrollHeight; }
  } catch (e) { if (/غير موجودة/.test(e.message)) { localStorage.removeItem(SUPK); viewSupport(new URLSearchParams()); } }
}

// ======================= دخول الأدمن بالضغط 5 مرات على الشعار (للجوال) =======================
let logoTaps = 0, logoT;
document.addEventListener('click', (e) => {
  if (!e.target.closest('.brand')) return;
  logoTaps++; clearTimeout(logoT); logoT = setTimeout(() => { logoTaps = 0; }, 1500);
  if (logoTaps >= 5) { logoTaps = 0; location.hash = '#/admin'; }
});

const barsHtml = (days) => { const mx = Math.max(1, ...days.map((x) => x.n)); return `<div class="card" style="margin-top:12px"><h3 style="margin-top:0">الطلبات آخر 7 أيام</h3><div class="bars">${days.map((x) => `<div><b>${x.n}</b><i style="height:${Math.max(4, (x.n / mx) * 100)}%"></i><small>${x.d}</small></div>`).join('')}</div></div>`; };
let achatN = -1;
Object.assign(actions, {
  myloc() { navigator.geolocation?.getCurrentPosition((p) => { state.co.lat = p.coords.latitude; state.co.lng = p.coords.longitude; $('#locok').textContent = '✅ تم تحديد موقعك'; }, () => toast('فعّل خدمة الموقع في المتصفح'), { enableHighAccuracy: true, timeout: 15000 }); },
  setloc() { navigator.geolocation?.getCurrentPosition(async (p) => { try { await api('/api/my/location', 'PUT', { lat: p.coords.latitude, lng: p.coords.longitude }); toast('تم تحديد موقع متجرك ✅'); } catch (e) { toast(e.message); } }, () => toast('فعّل خدمة الموقع في المتصفح'), { enableHighAccuracy: true, timeout: 15000 }); },
  supnew() { localStorage.removeItem(SUPK); viewSupport(new URLSearchParams()); },
  athread(el) { adm.th = el.dataset.id; achatN = -1; loadAdmin(); },
  asupback() { adm.th = null; loadAdmin(); },
});
Object.assign(formHandlers, {
  async supstart(f) { try { const r = await api('/api/support/start', 'POST', { ...Object.fromEntries(new FormData(f)), kind: state.me ? 'family' : 'customer' }); localStorage.setItem(SUPK, r.token); viewSupport(new URLSearchParams()); } catch (e) { $('#serr').innerHTML = errBox(e.message); } },
  async supsend(f) { const body = f.body.value.trim(); if (!body) return; f.body.value = ''; try { await api('/api/support/send', 'POST', { t: localStorage.getItem(SUPK), body }); loadChat(); } catch (e) { toast(e.message); } },
  async areply(f) { const body = f.body.value.trim(); if (!body) return; f.body.value = ''; try { await api(`/api/admin/support/${adm.th}/reply`, 'POST', { body }); loadAdmin(true); } catch (e) { toast(e.message); } },
});

// ======================= الدفع الإلكتروني (واجهة) =======================
const PAYLBL = { pending: 'بانتظار الدفع', paid: 'مدفوع', refunding: 'جاري الاسترداد', refunded: 'تم الاسترداد', refund_failed: 'فشل الاسترداد', expired: 'انتهت المهلة', failed: 'فشل' };
function payBanner(d) {
  const p = d.payment; if (!p || p.method !== 'online') return '';
  if (p.status === 'pending') return `<div class="err">⏳ بانتظار إتمام الدفع. لن تصل الأسرة طلبك قبل الدفع. <a class="btn sm" href="${esc(p.url)}">أكمل الدفع الآن</a></div>`;
  if (p.status === 'paid') return '<div class="ok">✅ تم الدفع إلكترونياً</div>';
  if (p.status === 'refunding' || p.status === 'refunded') return '<div class="ok">↩️ تم استرداد مبلغك كاملاً، يظهر في حسابك حسب بنكك خلال أيام العمل.</div>';
  if (p.status === 'refund_failed') return '<div class="err">⚠️ نعالج استرداد مبلغك، وسنتواصل معك قريباً.</div>';
  if (p.status === 'expired' || p.status === 'failed') return '<div class="err">❌ لم يكتمل الدفع وأُلغي الطلب. تقدر تطلب من جديد.</div>';
  return '';
}
document.addEventListener('change', (e) => {
  if (e.target.dataset?.ck !== 'pay') return;
  const on = e.target.value === 'online';
  const note = $('#paynote'), btn = $('#submitbtn');
  if (note) note.textContent = on ? '🔒 تدفع في صفحة آمنة (Apple Pay تظهر في سفاري وآيفون). لا يصل طلبك للأسرة إلا بعد نجاح الدفع.' : '💵 الدفع عند الاستلام. الأسرة بتأكد طلبك وتوصلك إشعار عبر صفحة التتبع.';
  if (btn) btn.textContent = on ? 'ادفع وأكّد الطلب' : 'تأكيد الطلب';
});

// ======================= ميزات سفرة الخاصة =======================
// «كميات محدودة اليوم»: أطباق تحضّرها الأسرة بكمية محدودة وتنتهي بسرعة
document.addEventListener('change', (e) => { if (e.target.dataset?.gift !== undefined) { state.co.gift = e.target.checked; renderAddr(); } });

// ======================= التثبيت كتطبيق (PWA) =======================
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
let installEv = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; });
Object.assign(actions, {
  install() {
    if (installEv) { installEv.prompt(); installEv = null; }
    else if (/iphone|ipad/i.test(navigator.userAgent)) toast('في سفاري: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»');
    else toast('من قائمة المتصفح ⋮ اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»');
  },
  async share(el) {
    const url = `${location.origin}/#/family/${el.dataset.id}`, text = `جرّب أكل ${el.dataset.name} على سفرة 🍽️`;
    if (navigator.share) { try { await navigator.share({ title: 'سفرة', text, url }); } catch { /* ألغى المستخدم */ } }
    else window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank', 'noopener');
  },
});

// ======================= المفضلة (محفوظة في جوال العميل) =======================
const favs = () => { try { return JSON.parse(localStorage.getItem('sufra_fav')) || { f: [], p: [] }; } catch { return { f: [], p: [] }; } };
const isFav = (t, id) => favs()[t].includes(+id);
const heart = (t, id) => `<button type="button" class="heart ${isFav(t, id) ? 'on' : ''}" data-fav="${t}" data-id="${id}" aria-label="المفضلة">${isFav(t, id) ? '❤️' : '🤍'}</button>`;
document.addEventListener('click', (e) => { // في مرحلة الالتقاط حتى لا يفتح القلب رابط البطاقة
  const b = e.target.closest('[data-fav]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const d = favs(), t = b.dataset.fav, id = +b.dataset.id;
  d[t] = d[t].includes(id) ? d[t].filter((x) => x !== id) : [...d[t], id];
  localStorage.setItem('sufra_fav', JSON.stringify(d));
  b.classList.toggle('on', d[t].includes(id)); b.textContent = d[t].includes(id) ? '❤️' : '🤍';
  if (location.hash.startsWith('#/favorites')) viewFavorites();
}, true);
async function viewFavorites() {
  const d = favs();
  view('<h1>❤️ المفضلة</h1><div id="favbody"></div>');
  if (!d.f.length && !d.p.length) { $('#favbody').innerHTML = '<div class="empty"><div class="big">🤍</div>ما أضفت شيئاً للمفضلة بعد.<br>اضغط 🤍 على أي متجر أو منتج.</div>'; return; }
  const r = await api(`/api/favorites?f=${d.f.join(',')}&p=${d.p.join(',')}`);
  $('#favbody').innerHTML = (r.families.length ? `<h3>المتاجر</h3><div class="cards">${r.families.map(famCard).join('')}</div>` : '') + (r.products.length ? `<h3>المنتجات</h3><div class="sp-grid">${r.products.map(prodCard).join('')}</div>` : '') || '<div class="empty">لا توجد عناصر متاحة حالياً.</div>';
}

// ======================= بطاقة منتج + أقسام الرئيسية =======================
const prodCard = (p) => `<a class="sp" href="#/family/${p.family_id}"><div class="sp-img">${pimg(p)}${p.old_price > p.price ? `<span class="off">-${Math.round((1 - p.price / p.old_price) * 100)}%</span>` : ''}${heart('p', p.id)}</div>
  <b>${esc(p.name)}</b><div class="small muted">${esc(p.family_name)}</div>
  <div class="row between" style="margin-top:6px"><span><span class="price">${money(p.price)}</span>${p.old_price > p.price ? ` <s class="small muted">${money(p.old_price)}</s>` : ''}</span>${p.stock != null ? `<span class="tag red">متبقي ${p.stock}</span>` : ''}</div></a>`;
async function loadSpecials() {
  const box = $('#specials'); if (!box) return;
  try {
    const [h, s] = await Promise.all([api('/api/home'), api('/api/specials')]);
    const sec = (title, sub, items) => (items.length ? `<div class="hsec"><div class="row between"><h2 style="margin:0">${title}</h2><span class="small muted">${sub}</span></div><div class="sp-row">${items.map(prodCard).join('')}</div></div>` : '');
    box.innerHTML = couponStrip(h.coupons) + sec('🏷️ عروض اليوم', 'خصومات لفترة محدودة', h.deals) + sec('🔥 كميات محدودة اليوم', 'تنتهي بسرعة', s.items) + sec('⭐ الأكثر طلباً', 'آخر 30 يوماً', h.popular) + sec('🆕 وصل حديثاً', 'أحدث المنتجات', h.newest);
  } catch { /* اختياري */ }
}
async function loadProductHits() {
  const box = $('#phits'); if (!box) return;
  if ((state.q || '').length < 2) { box.innerHTML = ''; return; }
  try { const { products } = await api('/api/search/products?q=' + encodeURIComponent(state.q)); box.innerHTML = products.length ? `<h3>منتجات تطابق بحثك</h3><div class="sp-grid">${products.map(prodCard).join('')}</div>` : ''; } catch { /* */ }
}

// ======================= طلباتي + إعادة الطلب + إشعارات التتبع =======================
async function viewOrders() {
  const l = myOrders();
  view(`<h1>طلباتي</h1><div id="olist" class="stack">${l.length ? '<div class="empty">⏳</div>' : '<div class="empty"><div class="big">🧾</div>ما عندك طلبات على هذا الجوال.<br><br><a class="btn" href="#/">اطلب الآن</a></div>'}</div>
    <p class="center small muted" style="margin-top:16px"><a href="#/track">تتبع طلب برقمه وجواله</a></p>`);
  if (!l.length) return;
  const rs = await Promise.allSettled(l.map((o) => api(`/api/orders/track?code=${encodeURIComponent(o.code)}&phone=${encodeURIComponent(o.phone)}`)));
  $('#olist').innerHTML = rs.map((r, i) => {
    if (r.status !== 'fulfilled') return '';
    const d = r.value, o = d.order, st = STATUS[o.status] || [o.status, ''], fin = FINAL.includes(o.status);
    return `<div class="card order"><a href="#/track?code=${esc(o.code)}&phone=${esc(l[i].phone)}" style="display:block;color:inherit">
      <div class="row between"><b>طلب سفرة #${esc(o.code)}</b><span class="tag ${st[1]}">${esc(d.status_label)}</span></div>
      <div class="small muted">${esc(d.family.name)} · ${money(o.total)} · ${esc(fmtShortDate.format(dateOf(o.scheduled_date)))}</div>
      ${fin || d.eta_minutes === null ? '' : `<div class="small" style="margin-top:6px">⏱️ ${d.eta_minutes ? d.eta_minutes + ' دقيقة تقريباً' : 'جاهز للاستلام'}</div>`}</a>
      <div class="row" style="margin-top:10px;gap:8px"><a class="btn sm alt" href="#/track?code=${esc(o.code)}&phone=${esc(l[i].phone)}">📍 تتبع الطلب</a>${fin ? `<button type="button" class="btn sm" data-act="reorder" data-code="${esc(o.code)}" data-phone="${esc(o.customer_phone)}">🔁 إعادة الطلب</button>` : ''}</div></div>`;
  }).join('');
}
function trackActions(d) {
  const o = d.order, fin = FINAL.includes(o.status);
  const push = !fin && 'PushManager' in window && !localStorage.getItem('sufra_push_' + o.code)
    ? `<button type="button" class="btn sm alt" data-act="pushon" data-code="${esc(o.code)}" data-phone="${esc(o.customer_phone)}">🔔 فعّل إشعارات هذا الطلب</button>` : '';
  return `<div class="row" style="gap:8px;flex-wrap:wrap">${fin ? `<button type="button" class="btn sm" data-act="reorder" data-code="${esc(o.code)}" data-phone="${esc(o.customer_phone)}">🔁 إعادة الطلب</button>` : ''}${push}<a class="btn sm alt" href="#/support?order=${esc(o.code)}">💬 الدعم</a></div>`;
}
const urlB64 = (s) => Uint8Array.from(atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// ======================= صفحة الانضمام + تجهيز المتجر =======================
function viewJoin() {
  const steps = [['📝', 'سجّل', 'أدخل بيانات أسرتك أو متجرك ومدينتك'], ['📸', 'ارفع صورك', 'شعار وغلاف وصور منتجاتك من الجوال'], ['✅', 'مراجعة سريعة', 'تراجع الإدارة طلبك وتتابع حالته'], ['🚀', 'ابدأ البيع', 'تحصل على لوحة متجرك وتستقبل الطلبات']];
  const perks = [['💸', 'بدون رسوم اشتراك', `عمولة ${state.meta.fee_percent}% فقط على ما تبيعه`], ['🚚', 'مناديب توصيل', 'ونتتبع الطلب على الخريطة'], ['💳', 'دفع إلكتروني', 'Apple Pay ومدى وSTC Pay'], ['🔔', 'إشعارات فورية', 'لكل طلب جديد وتحديث'], ['🎟️', 'عروض وكوبونات', 'تجلب لك عملاء أكثر'], ['🎧', 'دعم فني', 'محادثة مباشرة معك']];
  view(`<section class="hero joinhero"><h1>انضم لسفرة 🍽️</h1><p>حوّل مطبخك أو متجرك لمشروع يوصل لعملاء أكثر، بدون رسوم اشتراك.</p><a class="btn gold" href="#/register">سجّل أسرتك أو متجرك الآن</a></section>
    <h2>كيف تبدأ؟</h2><div class="steps4">${steps.map(([e, t, d], i) => `<div class="card"><div class="big">${e}</div><b>${i + 1}. ${t}</b><div class="small muted">${d}</div></div>`).join('')}</div>
    <h2>ليش سفرة؟</h2><div class="perks">${perks.map(([e, t, d]) => `<div class="card"><span class="big">${e}</span><div><b>${t}</b><div class="small muted">${d}</div></div></div>`).join('')}</div>
    <div class="card center stack" style="margin-top:16px"><b>سجّلت قبل؟</b><span class="muted small">ادخل لمتابعة حالة طلب انضمامك وتجهيز متجرك.</span><a class="btn alt" href="#/login">تابع حالة طلب الانضمام</a></div>
    <div class="card center stack" style="margin-top:12px"><b>تبي توصّل الطلبات؟</b><a class="btn alt" href="#/driver">🚚 سجّل كمندوب</a></div>`);
}
async function loadOnboarding() {
  const box = $('#onboard'); if (!box || !state.me) return; const m = state.me;
  let n = 0; try { n = (await api('/api/my/products')).products.length; } catch { /* */ }
  const steps = [['تم تسجيل متجرك', true], ['ارفع شعارك وصورة غلاف متجرك', !!(m.logo_v && m.cover_v), 'settings'], ['أضف منتجاتك بصورها وأسعارها', n > 0, 'products'], ['مراجعة الإدارة لطلب الانضمام', m.approval === 'approved'], ['ابدأ استقبال الطلبات 🎉', m.approval === 'approved' && n > 0]];
  const done = steps.filter((s) => s[1]).length; if (done === steps.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="card onboard"><div class="row between"><h3 style="margin:0">🚀 جهّز متجرك</h3><b>${done}/${steps.length}</b></div><div class="bar"><i style="width:${(done / steps.length) * 100}%"></i></div>
    ${steps.map(([l, ok, tab]) => `<div class="step ${ok ? 'ok' : ''}"><span>${ok ? '✅' : '⬜'}</span> ${esc(l)}${!ok && tab ? ` <button type="button" class="btn sm alt" data-act="tab" data-v="${tab}">افتح</button>` : ''}</div>`).join('')}</div>`;
}
function brandCard(m) {
  return `<div class="card"><h3 style="margin-top:0">🎨 هوية المتجر</h3>
    <div class="brand-cover" style="${m.cover_v ? '' : `background:linear-gradient(135deg,${esc(m.color)},${esc(m.color)}b0)`}">${m.cover_v ? `<img src="/api/families/${m.id}/image/cover?v=${m.cover_v}" alt="">` : ''}</div>
    <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap"><div class="logo-prev">${m.logo_v ? `<img src="/api/families/${m.id}/image/logo?v=${m.logo_v}" alt="">` : esc(m.emoji)}</div>
      <label class="btn sm alt">🖼️ ${m.logo_v ? 'تغيير الشعار' : 'رفع الشعار'}<input type="file" accept="image/*" data-fimg="logo" hidden></label>
      <label class="btn sm alt">🏞️ ${m.cover_v ? 'تغيير الغلاف' : 'رفع صورة الغلاف'}<input type="file" accept="image/*" data-fimg="cover" hidden></label>
      ${m.logo_v ? '<button type="button" class="btn sm danger" data-act="rmimg" data-k="logo">حذف الشعار</button>' : ''}${m.cover_v ? '<button type="button" class="btn sm danger" data-act="rmimg" data-k="cover">حذف الغلاف</button>' : ''}</div></div>`;
}
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-fimg]'); if (!el || !el.files[0]) return;
  const k = el.dataset.fimg;
  try {
    await api('/api/my/images/' + k, 'PUT', { data: await compressImage(el.files[0], k === 'cover' ? 1200 : 400, k === 'cover' ? 440000 : 190000) });
    await refreshMe(); toast('تم رفع الصورة ✅'); if ($('#tabbody')) { loadSettings(); loadOnboarding(); }
  } catch (er) { toast(er.message); }
});

// ======================= أقسام إدارة جديدة =======================
const ROLE_TABS = { support: ['stats', 'orders', 'customers', 'support', 'complaints'], operations: ['stats', 'orders', 'families', 'drivers', 'live', 'customers', 'support', 'complaints', 'coupons', 'reports'], finance: ['stats', 'orders', 'finance', 'reports', 'customers'] };
const ROLE_LBL = { support: 'دعم فني', operations: 'عمليات', finance: 'مالية' };
const visTabs = () => ATABS.filter(([k]) => !adm.role || adm.role === 'owner' || (ROLE_TABS[adm.role] || []).includes(k));
let pickedItems = {};
Object.assign(actions, {
  async reorder(el) {
    try {
      const r = await api(`/api/orders/reorder?code=${encodeURIComponent(el.dataset.code)}&phone=${encodeURIComponent(el.dataset.phone)}`);
      cart = { family_id: r.family_id, family_name: r.family_name, items: r.items }; saveCart();
      toast(r.skipped ? `أُضيفت المنتجات المتوفرة (${r.skipped} غير متوفر)` : 'أُضيفت المنتجات للسلة 🛒'); location.hash = '#/cart';
    } catch (e) { toast(e.message); }
  },
  async pushon(el) {
    try {
      const reg = await navigator.serviceWorker.ready;
      if ((await Notification.requestPermission()) !== 'granted') return toast('لم يتم السماح بالإشعارات');
      const { key } = await api('/api/push/key');
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(key) });
      await api('/api/push/subscribe', 'POST', { code: el.dataset.code, phone: el.dataset.phone, sub: sub.toJSON() });
      localStorage.setItem('sufra_push_' + el.dataset.code, '1'); toast('تم تفعيل الإشعارات 🔔'); el.remove();
    } catch { toast('تعذّر تفعيل الإشعارات على هذا الجهاز'); }
  },
  async applycoupon() {
    const code = ($('#cpn').value || '').trim().toUpperCase(); if (!code) return;
    try {
      const r = await api('/api/coupons/check', 'POST', { code, family_id: state.fam.id, subtotal: cartSubtotal(), phone: state.co.phone });
      state.co.coupon = code; state.co.discount = r.discount; $('#cpnmsg').innerHTML = `<span class="ok-text">✅ ${esc(r.label)}</span>`;
    } catch (e) { state.co.coupon = ''; state.co.discount = 0; $('#cpnmsg').innerHTML = `<span class="err-text">${esc(e.message)}</span>`; }
    renderSummary();
  },
  istar(el) { pickedItems[el.dataset.p] = +el.dataset.n; el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.n <= +el.dataset.n)); },
  async rmimg(el) { try { await api('/api/my/images/' + el.dataset.k, 'DELETE'); await refreshMe(); loadSettings(); loadOnboarding(); } catch (e) { toast(e.message); } },
});
Object.assign(formHandlers, {
  async acoupon(f) { try { await api('/api/admin/coupons', 'POST', Object.fromEntries(new FormData(f))); toast('تمت إضافة الكوبون ✅'); loadAdmin(); } catch (e) { toast(e.message); } },
  async astaff(f) { try { await api('/api/admin/staff', 'POST', Object.fromEntries(new FormData(f))); toast('تمت إضافة الموظف ✅'); loadAdmin(); } catch (e) { toast(e.message); } },
});

// ======================= نافذة منبثقة عامة =======================
function openModal(title, html) {
  closeModal();
  const m = document.createElement('div'); m.id = 'modal'; m.className = 'modal-bd';
  m.innerHTML = `<div class="modal-pn"><div class="row between" style="margin-bottom:12px"><h3 style="margin:0">${esc(title)}</h3><button type="button" class="btn sm alt" data-act="closemodal" aria-label="إغلاق">✕</button></div><div id="modalbody">${html}</div></div>`;
  m.addEventListener('click', (e) => { if (e.target === m) closeModal(); });
  document.body.appendChild(m);
}
function closeModal() { $('#modal')?.remove(); }

// ======================= خيارات الصنف: الحجم والإضافات والملاحظات =======================
const parseOptJson = (o) => { if (!o) return null; if (typeof o === 'string') { try { return JSON.parse(o); } catch { return null; } } return o; };
const optLines = (arr) => (arr || []).map((x) => (x.extra ? `${x.name} | ${x.extra}` : x.name)).join('\n');
const parseLines = (t) => String(t || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [n, e] = l.split('|'); return { name: n.trim(), extra: Number((e || '0').trim()) || 0 }; });
const parseOptLines = (s, a) => { const sizes = parseLines(s), addons = parseLines(a); return sizes.length || addons.length ? { sizes, addons } : null; };
const hasOpts = (p) => !!(p.options && ((p.options.sizes || []).length || (p.options.addons || []).length));
const lineKey = (id, opt, note) => `${id}|${opt?.size ?? ''}|${(opt?.addons || []).join(',')}|${note || ''}`;
function unitPrice(p, opt) { const o = p.options || {}; let u = p.price; if ((o.sizes || []).length) u += o.sizes[opt?.size ?? 0]?.extra || 0; for (const i of opt?.addons || []) u += o.addons?.[i]?.extra || 0; return u; }
function lineLabel(p, opt) {
  const o = p.options || {}; let l = p.name;
  if ((o.sizes || []).length && o.sizes[opt?.size ?? 0]) l += ` (${o.sizes[opt?.size ?? 0].name})`;
  const ad = (opt?.addons || []).map((i) => o.addons?.[i]?.name).filter(Boolean);
  return ad.length ? l + ' + ' + ad.join('، ') : l;
}
function addLine(family, p, opt, note, qty) {
  if (cart.family_id !== family.id) {
    if (cart.items.length && !confirm('عندك سلة من أسرة ثانية. تبي تفرّغها وتبدأ سلة جديدة من هذي الأسرة؟')) return false;
    cart = { family_id: family.id, family_name: family.name, items: [] };
  }
  const key = lineKey(p.id, opt, note);
  let it = cart.items.find((i) => (i.key || String(i.id)) === key);
  if (!it) { it = { key, id: p.id, name: p.name, label: lineLabel(p, opt), price: unitPrice(p, opt), emoji: p.emoji, image_v: p.image_v, prep: p.prep_hours, opt, note, qty: 0 }; cart.items.push(it); }
  it.qty = Math.min(50, it.qty + qty); saveCart(); return true;
}

// ======================= المدينة والمناطق + قائمة الانتظار =======================
function emptyCity() {
  if (!state.city || state.q || state.cat) return '<div class="empty" style="grid-column:1/-1"><div class="big">🔍</div>ما لقينا نتائج، جرّب بحث ثاني.</div>';
  return `<div class="empty" style="grid-column:1/-1"><div class="big">📍</div><h3>ما فيه أسر منتجة في ${esc(state.city)} حالياً</h3><p class="muted">نتوسع قريباً. اترك جوالك ونرسل لك فور انضمام أسر في مدينتك.</p>
    <form data-form="waitlist" class="row" style="justify-content:center;gap:8px;max-width:360px;margin:12px auto"><input name="phone" inputmode="tel" placeholder="05xxxxxxxx" required style="flex:1"><button class="btn" type="submit">أشعرني</button></form>
    <div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap"><a class="btn alt" href="#/join">سجّل أسرتك في ${esc(state.city)}</a><button type="button" class="btn alt" data-act="allcities">عرض كل المدن</button></div></div>`;
}
const regBody = (f) => { const b = Object.fromEntries(new FormData(f)); if (b.city === '__other') b.city = (f.city_other.value || '').trim(); delete b.city_other; return b; };
const cityOptions = (region) => (state.meta.regions[region] || []).map((c) => `<option>${esc(c)}</option>`).join('') + '<option value="__other">مدينة أخرى...</option>';
document.addEventListener('change', (e) => {
  if (e.target.dataset?.regsel !== undefined) { const c = $('#rci'); if (c) c.innerHTML = cityOptions(e.target.value); $('#rcoth')?.classList.add('hide'); }
  if (e.target.id === 'rci') $('#rcoth')?.classList.toggle('hide', e.target.value !== '__other');
});
const couponStrip = (cs) => (cs && cs.length ? `<div class="cpstrip">${cs.map((c) => `<button type="button" class="cpcard" data-act="usecoupon" data-code="${esc(c.code)}"><div><b>${c.kind === 'percent' ? 'خصم ' + c.value + '%' : 'خصم ' + money(c.value)}</b><div class="small muted">${c.min_order ? 'للطلبات فوق ' + money(c.min_order) : 'اضغط لنسخ الكود'}</div></div><span class="cpcode">${esc(c.code)}</span></button>`).join('')}</div>` : '');

Object.assign(actions, {
  closemodal() { closeModal(); },
  pickcity() {
    const R = state.meta.regions, cur = Object.keys(R).find((r) => R[r].includes(state.city)) || Object.keys(R)[0];
    openModal('اختر منطقتك ومدينتك', `<div class="field"><label>المنطقة</label><select id="mreg">${Object.keys(R).map((r) => `<option ${r === cur ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></div><div class="field"><label>المدينة</label><select id="mcity"></select></div><button type="button" class="btn block" data-act="savecity">اعتماد</button>`);
    const fill = () => { $('#mcity').innerHTML = '<option value="">كل المدن</option>' + R[$('#mreg').value].map((c) => `<option ${c === state.city ? 'selected' : ''}>${esc(c)}</option>`).join(''); };
    $('#mreg').onchange = fill; fill();
  },
  savecity() { state.city = $('#mcity').value; if (state.city) localStorage.setItem('sufra_city', state.city); else localStorage.removeItem('sufra_city'); closeModal(); renderNav(); router(); },
  allcities() { state.city = ''; localStorage.removeItem('sufra_city'); renderNav(); loadGrid(); },
  sort(el) { state.sort = state.sort === el.dataset.v ? '' : el.dataset.v; document.querySelectorAll('#sorts .chip').forEach((c) => c.classList.toggle('on', c.dataset.v === state.sort)); loadGrid(); },
  usecoupon(el) { localStorage.setItem('sufra_coupon', el.dataset.code); navigator.clipboard?.writeText(el.dataset.code).catch(() => {}); toast(`تم نسخ الكود ${el.dataset.code} وسيظهر عند الدفع`); },
  custom(el) {
    const p = currentFamily.products.find((x) => x.id == el.dataset.id), o = p.options || {}, f = currentFamily.family;
    openModal(p.name, `${p.image_v ? `<img class="mimg" src="/api/products/${p.id}/image?v=${p.image_v}" alt="">` : ''}${p.description ? `<p class="muted">${esc(p.description)}</p>` : ''}
      ${(o.sizes || []).length ? `<div class="optgrp"><b>اختر الحجم</b>${o.sizes.map((s, i) => `<label class="optrow"><span><input type="radio" name="osz" value="${i}" ${i === 0 ? 'checked' : ''}> ${esc(s.name)}</span><span>${s.extra ? '+' + money(s.extra) : 'أساسي'}</span></label>`).join('')}</div>` : ''}
      ${(o.addons || []).length ? `<div class="optgrp"><b>إضافات اختيارية</b>${o.addons.map((s, i) => `<label class="optrow"><span><input type="checkbox" class="oad" value="${i}"> ${esc(s.name)}</span><span>+${money(s.extra)}</span></label>`).join('')}</div>` : ''}
      <div class="field"><label>ملاحظات للتحضير</label><input id="onote" maxlength="120" placeholder="مثال: بدون فلفل"></div>
      <div class="row between"><div class="qty"><button type="button" id="omin">−</button><span id="oq">1</span><button type="button" id="oplus">+</button></div><button type="button" class="btn grow" id="oadd" style="margin-inline-start:12px">أضف للسلة · <span id="otot"></span></button></div>`);
    let q = 1;
    const sel = () => { const opt = {}; if ((o.sizes || []).length) opt.size = +(document.querySelector('input[name=osz]:checked')?.value || 0); const ads = [...document.querySelectorAll('.oad:checked')].map((c) => +c.value); if (ads.length) opt.addons = ads; return opt; };
    const refresh = () => { $('#oq').textContent = q; $('#otot').textContent = money(unitPrice(p, sel()) * q); };
    document.querySelectorAll('#modalbody input').forEach((i) => i.addEventListener('change', refresh));
    $('#omin').onclick = () => { if (q > 1) { q--; refresh(); } };
    $('#oplus').onclick = () => { q = Math.min(50, q + 1); refresh(); };
    $('#oadd').onclick = () => { if (addLine(f, p, sel(), $('#onote').value.trim(), q)) { closeModal(); toast('تمت الإضافة للسلة 🛒'); renderProds(); } };
    refresh();
  },
});
Object.assign(formHandlers, {
  async waitlist(f) { try { await api('/api/waitlist', 'POST', { city: state.city, phone: f.phone.value }); toast('تم تسجيل جوالك، سنخبرك فور توفر أسر 💚'); f.reset(); } catch (e) { toast(e.message); } },
});

async function refreshMe() { state.me = (await api('/api/me')).family; renderNav(); }

(async function init() {
  try { [state.meta] = await Promise.all([api('/api/meta'), refreshMe()]); }
  catch (e) { return view(errBox(e.message)); }
  window.addEventListener('hashchange', router);
  router();
})();
