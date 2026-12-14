// ============================================================
//  Kirti & Amol's bucket list
//
//  Data lives in Firebase Realtime Database:
//    wishes/{id}  { title, desc, owner, status, category, createdAt,
//                   targetDate?  'YYYY-MM-DD',
//                   location?    { name, lat, lng },
//                   hearts?      { kirti: true, amol: true }   ("Me too!" votes)
//                   completedAt? ms timestamp,
//                   memory?      short note,
//                   hasPhoto?    true when photos/{id} exists }
//    photos/{id}  compressed JPEG (data URL) for a wish's memory photo,
//                 kept apart so the wish list itself stays light to sync
//    settings     { togetherSince? 'YYYY-MM-DD' }   (the day you met)
//
//  Open the site with ?demo at the end of the address to try everything
//  with sample wishes that are never saved anywhere.
// ============================================================

const firebaseConfig = {
  apiKey: "AIzaSyAVorM-j93BkCNcTzpS54xzevhxHFtyYWI",
  authDomain: "test-1-bcddf.firebaseapp.com",
  databaseURL: "https://test-1-bcddf-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "test-1-bcddf",
  storageBucket: "test-1-bcddf.firebasestorage.app",
  messagingSenderId: "977777408468",
  appId: "1:977777408468:web:2319ec4bda8b267693be41"
};

// ---------- OPTIONAL SIGN-IN ----------
// Off until it's set up in the Firebase console — follow DATABASE-SETUP.md first,
// otherwise turning this on locks everyone out.
const REQUIRE_SIGN_IN = false;
// The Google accounts allowed in, and who each one is.
const ALLOWED_ACCOUNTS = {
  // "kirti.example@gmail.com": "kirti",
  // "amol.example@gmail.com": "amol",
};

const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/12.18.0/";
const DEMO = new URLSearchParams(location.search).has('demo');

// The day Kirti & Amol met. Used for the friendship counter unless a different
// date is saved from the app (that needs the "settings" rule in DATABASE-SETUP.md).
const DAY_WE_MET = '2026-05-28';
const dayWeMet = () => isYMD(settings.togetherSince) ? settings.togetherSince : (DEMO ? null : DAY_WE_MET);

const DEFAULT_CATEGORIES = ["Places to visit", "Movie watchlist", "Things to buy", "Things to do"];
const UNCATEGORIZED = "Uncategorized";
const OWNERS = ['kirti', 'amol', 'together'];
const PEOPLE = { kirti: 'Kirti', amol: 'Amol' };
const DAY = 86400000;
const RING_C = 2 * Math.PI * 19;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- STATE ----------
let store = null;
let wishes = [];
let settings = {};
let me = PEOPLE[localStorage.getItem('wishlist.me')] ? localStorage.getItem('wishlist.me') : null;
let page = 'main';
let selectedOwner = 'kirti';
let selectedCategory = DEFAULT_CATEGORIES[0];
let showArchived = false;
let mainFilter = 'all';
let completedFilter = 'all';
let searchQuery = '';
let expandedCardId = null;
let surpriseTimer = null;
const collapsedCategories = new Set();
const photoCache = new Map();

const $ = id => document.getElementById(id);

// ============================================================
//  DATA STORES — same interface for Firebase and demo mode
// ============================================================
async function createFirebaseStore(){
  const { initializeApp } = await import(FIREBASE_SDK + "firebase-app.js");
  const D = await import(FIREBASE_SDK + "firebase-database.js");
  const app = initializeApp(firebaseConfig);
  if(REQUIRE_SIGN_IN) await requireSignIn(app);
  const db = D.getDatabase(app);
  const wishesRef = D.ref(db, 'wishes');
  return {
    onWishes(cb, onError){
      D.onValue(wishesRef, snap => {
        const data = snap.val() || {};
        cb(Object.keys(data).map(id => ({ id, ...data[id] })));
      }, onError);
    },
    onSettings(cb){ D.onValue(D.ref(db, 'settings'), snap => cb(snap.val() || {}), err => console.error(err)); },
    add(w){ const r = D.push(wishesRef); return D.set(r, w).then(() => r.key); },
    update(id, patch){ return D.update(D.ref(db, `wishes/${id}`), patch); },
    remove(id){ return Promise.all([D.remove(D.ref(db, `wishes/${id}`)), D.remove(D.ref(db, `photos/${id}`))]); },
    setPhoto(id, dataUrl){ return dataUrl ? D.set(D.ref(db, `photos/${id}`), dataUrl) : D.remove(D.ref(db, `photos/${id}`)); },
    async getPhoto(id){ return (await D.get(D.ref(db, `photos/${id}`))).val(); },
    setSetting(key, value){ return D.update(D.ref(db, 'settings'), { [key]: value }); },
  };
}

function createDemoStore(){
  const now = Date.now();
  const inDays = n => ymd(new Date(now + n * DAY));
  const wishesById = {
    d1: { title: "See the Northern Lights", desc: "Somewhere cold, dark and quiet. Bring the thick blankets.", owner: 'kirti', status: 'active', category: "Places to visit", createdAt: now - 9 * DAY, targetDate: inDays(40), location: { name: "Tromsø, Norway", lat: 69.6496, lng: 18.956 }, hearts: { amol: true } },
    d2: { title: "Learn to make fresh pasta", desc: "", owner: 'amol', status: 'active', category: "Things to do", createdAt: now - 8 * DAY },
    d3: { title: "Coastal road trip with no plan", desc: "Just a car, snacks and a playlist.", owner: 'together', status: 'active', category: "Places to visit", createdAt: now - 7 * DAY, location: { name: "Goa, India", lat: 15.4909, lng: 73.8278 }, hearts: { kirti: true, amol: true } },
    d4: { title: "Classic movie marathon weekend", desc: "", owner: 'amol', status: 'active', category: "Movie watchlist", createdAt: now - 6 * DAY },
    d5: { title: "Buy a vintage film camera", desc: "", owner: 'kirti', status: 'active', category: "Things to buy", createdAt: now - 5 * DAY, targetDate: inDays(5) },
    d6: { title: "Watch the sunrise from a hilltop", desc: "", owner: 'together', status: 'active', category: "Things to do", createdAt: now - 4 * DAY, targetDate: inDays(-2) },
    d7: { title: "Visit Kyoto in cherry blossom season", desc: "", owner: 'amol', status: 'active', category: "Places to visit", createdAt: now - 3 * DAY, hearts: { kirti: true } },
    d8: { title: "Stargazing night in the desert", desc: "", owner: 'together', status: 'completed', category: "Places to visit", createdAt: now - 300 * DAY, completedAt: now - 60 * DAY, memory: "Counted eleven shooting stars and lost count after that.", hasPhoto: true, location: { name: "Jaisalmer, India", lat: 26.9157, lng: 70.9083 } },
    d9: { title: "Run a 10K", desc: "", owner: 'kirti', status: 'completed', category: "Things to do", createdAt: now - 260 * DAY, completedAt: now - 120 * DAY, memory: "58 minutes. Legs gone, heart full." },
    d10: { title: "Plant sunflowers", desc: "", owner: 'amol', status: 'completed', category: "Things to do", createdAt: now - 400 * DAY, completedAt: now - 200 * DAY },
    d11: { title: "Learn to juggle", desc: "", owner: 'together', status: 'archived', category: "Things to do", createdAt: now - 500 * DAY, completedAt: now - 400 * DAY, memory: "Dropped everything. Laughed the whole time." },
  };
  let demoSettings = { togetherSince: ymd(new Date(now - 1234 * DAY)) };
  const photos = { d8: demoPhoto() };
  const wishListeners = [], settingListeners = [];
  const list = () => Object.keys(wishesById).map(id => ({ id, ...structuredClone(wishesById[id]) }));
  const emit = () => wishListeners.forEach(cb => cb(list()));
  const later = fn => new Promise(resolve => setTimeout(() => resolve(fn()), 80));
  return {
    onWishes(cb){ wishListeners.push(cb); setTimeout(() => cb(list()), 120); },
    onSettings(cb){ settingListeners.push(cb); setTimeout(() => cb({ ...demoSettings }), 120); },
    add(w){ const id = 'demo-' + Math.random().toString(36).slice(2, 9); return later(() => { wishesById[id] = structuredClone(w); emit(); return id; }); },
    update(id, patch){
      return later(() => {
        if(!wishesById[id]) return;
        for(const [path, value] of Object.entries(patch)){
          const keys = path.split('/');
          let node = wishesById[id];
          keys.slice(0, -1).forEach(k => { node = node[k] = node[k] || {}; });
          const last = keys[keys.length - 1];
          if(value === null) delete node[last]; else node[last] = structuredClone(value);
        }
        emit();
      });
    },
    remove(id){ return later(() => { delete wishesById[id]; delete photos[id]; emit(); }); },
    setPhoto(id, dataUrl){ return later(() => { if(dataUrl) photos[id] = dataUrl; else delete photos[id]; }); },
    getPhoto(id){ return later(() => photos[id] || null); },
    setSetting(key, value){ return later(() => { if(value === null) delete demoSettings[key]; else demoSettings[key] = value; settingListeners.forEach(cb => cb({ ...demoSettings })); }); },
  };
}

// A little generated night-sky "photo" for the demo memory.
function demoPhoto(){
  const c = document.createElement('canvas');
  c.width = 640; c.height = 420;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 420);
  sky.addColorStop(0, '#0b1030'); sky.addColorStop(0.7, '#3b2a6b'); sky.addColorStop(1, '#d9825b');
  g.fillStyle = sky; g.fillRect(0, 0, 640, 420);
  for(let i = 0; i < 220; i++){
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.9})`;
    g.fillRect(Math.random() * 640, Math.random() * 300, Math.random() * 2, Math.random() * 2);
  }
  g.fillStyle = '#1a1020';
  g.beginPath(); g.moveTo(0, 420); g.quadraticCurveTo(160, 330, 330, 370); g.quadraticCurveTo(500, 400, 640, 340); g.lineTo(640, 420); g.fill();
  return c.toDataURL('image/jpeg', 0.8);
}

// ---------- SIGN-IN GATE (only used when REQUIRE_SIGN_IN is true) ----------
async function requireSignIn(app){
  const A = await import(FIREBASE_SDK + "firebase-auth.js");
  const auth = A.getAuth(app);
  const gate = $('auth-gate');
  const allowed = email => {
    const list = Object.keys(ALLOWED_ACCOUNTS).map(e => e.toLowerCase());
    return !list.length || list.includes((email || '').toLowerCase());
  };
  return new Promise(resolve => {
    let resolved = false;
    A.onAuthStateChanged(auth, user => {
      if(user && allowed(user.email)){
        gate.hidden = true;
        const who = Object.entries(ALLOWED_ACCOUNTS).find(([e]) => e.toLowerCase() === user.email.toLowerCase());
        if(who && PEOPLE[who[1]]) setMe(who[1]);
        if(!resolved){ resolved = true; resolve(); }
        return;
      }
      if(resolved){ location.reload(); return; }
      gate.hidden = false;
      gate.innerHTML = `
        <div class="sheet auth-card">
          <div class="panel-head"><div class="panel-icon">🔒</div><div>
            <h2>${user ? 'Not on the list' : 'Just the two of us'}</h2>
            <p>${user ? `${esc(user.email)} can't open this list.` : 'Sign in to see your bucket list.'}</p>
          </div></div>
          <div class="sheet-actions">
            ${user ? '<button class="ghost-btn" id="auth-out">Use another account</button>' : '<button class="add-btn" id="auth-in">Sign in with Google</button>'}
          </div>
        </div>`;
      const inBtn = $('auth-in'), outBtn = $('auth-out');
      if(inBtn) inBtn.onclick = () => A.signInWithPopup(auth, new A.GoogleAuthProvider()).catch(err => toast('Sign-in failed: ' + err.message));
      if(outBtn) outBtn.onclick = () => A.signOut(auth);
    });
  });
}

// ============================================================
//  HELPERS
// ============================================================
function esc(str){
  return String(str ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function ownerClass(owner){ return OWNERS.includes(owner) ? owner : 'together'; }
function ownerLabel(owner){
  if(owner === 'kirti') return "Kirti's wish";
  if(owner === 'amol') return "Amol's wish";
  return "Kirti & Amol's wish";
}
function stampText(w){ return w.status === 'completed' ? 'DONE' : (w.status === 'archived' ? 'ARCHIVED' : 'ACTIVE'); }
function findWish(id){ return wishes.find(w => w.id === id); }
function categoryOf(w){ return w.category || UNCATEGORIZED; }
function heartCount(w){ return w.hearts ? Object.keys(PEOPLE).filter(p => w.hearts[p]).length : 0; }
function doneTime(w){ return w.completedAt || w.createdAt || 0; }

function todayStart(){ const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function parseYMD(s){ const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
function isYMD(s){ return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); }
function ymd(date){ return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function daysBetween(a, b){ return Math.round((b - a) / DAY); }
function daysUntil(s){ return daysBetween(todayStart(), parseYMD(s)); }
function relDays(n){
  if(n === 0) return 'today';
  if(n === 1) return 'tomorrow';
  if(n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
function fmtDate(ts){ return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); }
function fmtYMD(s){ return fmtDate(parseYMD(s)); }
function dateInputToTs(value){ if(!isYMD(value)) return null; const d = parseYMD(value); d.setHours(12); return d.getTime(); }
function ordinal(n){
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function toast(message){
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = message;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3000);
}
const isPermissionError = err => /permission/i.test(`${err && (err.code || '')} ${err && (err.message || '')}`);
const failed = what => err => {
  console.error(err);
  toast(isPermissionError(err)
    ? `${what} — the database rules don't allow this yet (see DATABASE-SETUP.md).`
    : `${what} — check your connection.`);
};

function setStatus(text, offline = false, extra = ''){
  const el = $('connection-status');
  if(!el) return;
  el.textContent = text;
  el.className = `connection-status${offline ? ' offline' : ''}${extra ? ' ' + extra : ''}`;
}

// ============================================================
//  STARRY BACKGROUND: a few randomized shooting stars
// ============================================================
function spawnShootingStars(){
  const field = $('star-field');
  if(!field) return;
  for(let i = 0; i < 3; i++){
    const star = document.createElement('div');
    star.className = 'shooting-star';
    // Travel takes ~45% of an 11–15s cycle (≈5–7s).
    const duration = 11 + Math.random() * 4;
    star.style.setProperty('--y', `${-5 + Math.random() * 35}%`);
    star.style.setProperty('--x', `${-15 + Math.random() * 45}%`);
    star.style.setProperty('--angle', `${18 + Math.random() * 20}deg`);
    star.style.setProperty('--delay', `${-Math.random() * duration}s`);
    star.style.animationDuration = `${duration}s`;
    field.appendChild(star);
  }
}

// ============================================================
//  CONFETTI
// ============================================================
const PALETTES = {
  kirti: ['#d4af37', '#f5d76e', '#fff4c2', '#b8962c', '#ffffff'],
  amol: ['#ff8ba7', '#7dd3c0', '#ffc857', '#6a82fb', '#ff5f6d'],
  together: ['#d35b3f', '#b8442f', '#f4ead9', '#ffc857', '#ff8ba7'],
  sparkles: ['#ffe9a8', '#a78bfa', '#7dd3fc', '#f9a8d4', '#ffffff'],
};

function celebrate(kind, { count = 170, x, y } = {}){
  if(reducedMotion) return;
  const colors = PALETTES[kind] || PALETTES.together;
  const hearts = kind === 'sparkles'; // small, gentle burst of ✦ stars
  const W = window.innerWidth, H = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti-canvas';
  canvas.width = W * dpr; canvas.height = H * dpr;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const ox = x ?? W / 2, oy = y ?? H * 0.45;
  const shapes = ['rect', 'rect', 'circle', 'star'];
  const parts = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * (hearts ? 0.9 : 1.5);
    const speed = hearts ? 2.5 + Math.random() * 4 : 6 + Math.random() * 10;
    return {
      x: ox, y: oy,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      rot: Math.random() * Math.PI, vrot: (Math.random() - 0.5) * 0.3,
      size: hearts ? 10 + Math.random() * 8 : 5 + Math.random() * 6,
      color: colors[i % colors.length],
      shape: hearts ? 'heart' : shapes[Math.floor(Math.random() * shapes.length)],
      life: 0, max: (hearts ? 60 : 110) + Math.random() * 70, wobble: Math.random() * 10,
    };
  });
  const drawStar = s => {
    ctx.beginPath();
    for(let i = 0; i < 10; i++){
      const r = i % 2 ? s * 0.45 : s, a = (i * Math.PI) / 5;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill();
  };
  // Physics is in "60fps frames", scaled by real elapsed time so the effect
  // lasts the same on slow phones and 120Hz screens alike.
  let last = performance.now();
  const started = last;
  const step = now => {
    if(performance.now() - started > 6000){ canvas.remove(); return; } // hard stop on very slow devices
    const dt = Math.min(4, ((now ?? performance.now()) - last) / 16.667);
    last = now ?? performance.now();
    ctx.clearRect(0, 0, W, H);
    let alive = 0;
    for(const p of parts){
      p.life += dt;
      if(p.life > p.max) continue;
      alive++;
      const drag = Math.pow(0.985, dt);
      p.vy += (hearts ? 0.08 : 0.22) * dt;
      p.vx *= drag; p.vy *= drag;
      p.x += (p.vx + Math.sin((p.life + p.wobble) / 8) * 0.6) * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (p.max - p.life) / 30));
      ctx.translate(p.x, p.y);
      ctx.rotate(hearts ? p.rot * 0.2 : p.rot);
      ctx.fillStyle = p.color;
      if(p.shape === 'rect'){ ctx.scale(1, Math.cos(p.life / 6)); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
      else if(p.shape === 'circle'){ ctx.beginPath(); ctx.arc(0, 0, p.size / 3, 0, Math.PI * 2); ctx.fill(); }
      else if(p.shape === 'star'){ drawStar(p.size / 1.6); }
      else { ctx.font = `${p.size}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('✦', 0, 0); }
      ctx.restore();
    }
    if(alive) requestAnimationFrame(step); else canvas.remove();
  };
  step();
}

// ============================================================
//  CATEGORY UI (add form chips + filter dropdowns)
// ============================================================
function allCategories(){
  const set = new Set([...DEFAULT_CATEGORIES, ...wishes.map(categoryOf)]);
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function populateCategoryUI(){
  const cats = allCategories();
  const chipContainer = $('category-chips');
  const customInput = $('new-category-custom');
  const isCustom = selectedCategory === '__custom__';
  chipContainer.innerHTML = cats.map(c => `
    <button type="button" class="category-chip${selectedCategory === c ? ' selected' : ''}" data-category="${esc(c)}">${esc(c)}</button>
  `).join('') + `
    <button type="button" class="category-chip new-chip${isCustom ? ' selected' : ''}" data-category="__custom__">+ New</button>`;
  chipContainer.querySelectorAll('.category-chip').forEach(chip => {
    chip.onclick = () => {
      selectedCategory = chip.dataset.category;
      const showCustom = selectedCategory === '__custom__';
      customInput.style.display = showCustom ? '' : 'none';
      if(showCustom) customInput.focus();
      populateCategoryUI();
    };
  });

  [['main-filter', mainFilter], ['completed-filter', completedFilter]].forEach(([id, current]) => {
    const sel = $(id);
    sel.innerHTML = `<option value="all">All categories</option>` +
      cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    sel.value = (current === 'all' || cats.includes(current)) ? current : 'all';
  });
}

// ============================================================
//  NAVIGATION
// ============================================================
const PAGES = ['main', 'completed', 'timeline', 'map'];
function showPage(next){
  page = next;
  PAGES.forEach(p => {
    $('page-' + p).style.display = p === next ? '' : 'none';
    $('nav-' + p).classList.toggle('active', p === next);
  });
  render();
}

// ============================================================
//  ADD A WISH
// ============================================================
function setOwnerButtons(owner){
  selectedOwner = owner;
  $('pick-kirti').classList.toggle('sel-kirti', owner === 'kirti');
  $('pick-amol').classList.toggle('sel-amol', owner === 'amol');
  $('pick-together').classList.toggle('sel-together', owner === 'together');
}

function flagEmpty(el){
  el.focus();
  el.style.borderColor = '#ff5f6d';
  setTimeout(() => el.style.borderColor = '', 900);
}

function addWish(){
  if(!store) return toast('Still connecting…');
  const titleEl = $('new-title'), descEl = $('new-desc'), customCatEl = $('new-category-custom'), dateEl = $('new-date');
  const title = titleEl.value.trim();
  if(!title) return flagEmpty(titleEl);

  let category;
  if(selectedCategory === '__custom__'){
    category = customCatEl.value.trim();
    if(!category) return flagEmpty(customCatEl);
  } else {
    category = selectedCategory || UNCATEGORIZED;
  }

  const wish = { title, desc: descEl.value.trim(), owner: selectedOwner, status: 'active', category, createdAt: Date.now() };
  if(isYMD(dateEl.value)) wish.targetDate = dateEl.value;
  store.add(wish)
    .then(id => { if(isPlaceCategory(category)) autoPin(id, title); })
    .catch(failed('Could not save the wish'));

  titleEl.value = ''; descEl.value = ''; customCatEl.value = ''; dateEl.value = '';
  selectedCategory = DEFAULT_CATEGORIES[0];
  customCatEl.style.display = 'none';
  populateCategoryUI();
  if(!reducedMotion){
    const btn = $('add-wish').getBoundingClientRect();
    celebrate('sparkles', { count: 18, x: btn.left + btn.width / 2, y: btn.top });
  }
}

// New wishes in a "places" category get a pin automatically when the place is found.
async function autoPin(id, title){
  try{
    const place = await lookupPlace(title);
    if(!place) return;
    const w = findWish(id);
    if(!w || w.location) return;
    await store.update(id, { location: { name: place.name, lat: place.lat, lng: place.lng } });
    toast(`📍 Pinned on the map: ${place.name}`);
  }catch(err){
    console.error('Auto-pin failed:', err);
  }
}

// Looks up every unpinned place wish, shows what was found, and pins the ticked ones.
function openFindPlacesSheet(){
  const targets = unpinnedPlaceWishes();
  if(!targets.length) return toast('Every place already has a pin ✦');
  const sheet = openSheet(`
    <div class="panel-head">
      <div class="panel-icon">🗺️</div>
      <div><h2>Find our places</h2><p>Looking up each wish on the map — untick any wrong match.</p></div>
    </div>
    <div class="find-list">
      ${targets.map(w => `
        <label class="find-row" data-row="${w.id}">
          <input type="checkbox" disabled>
          <span class="find-text"><b>${esc(w.title)}</b><span class="find-result dim">Waiting…</span></span>
        </label>`).join('')}
    </div>
    <div class="sheet-actions">
      <span class="dim" id="find-progress">Searching 0 of ${targets.length}…</span>
      <span class="spacer"></span>
      <button class="ghost-btn" data-sheet-close>Cancel</button>
      <button class="add-btn" id="find-save" disabled>Pin places</button>
    </div>`);
  const found = {};
  const rowOf = id => sheet.querySelector(`[data-row="${id}"]`);
  const updateSaveButton = () => {
    const n = sheet.querySelectorAll('.find-row input:checked').length;
    const btn = $('find-save');
    if(!btn) return;
    btn.disabled = !n;
    btn.textContent = n ? `Pin ${n} place${n === 1 ? '' : 's'}` : 'Pin places';
  };

  (async () => {
    let done = 0;
    for(const w of targets){
      if(!sheet.isConnected) return; // sheet closed — stop looking things up
      const row = rowOf(w.id);
      const result = row.querySelector('.find-result');
      result.textContent = 'Searching…';
      try{
        const place = await lookupPlace(w.title);
        if(!sheet.isConnected) return;
        if(place){
          found[w.id] = place;
          result.textContent = `📍 ${place.full}`;
          result.classList.remove('dim');
          const box = row.querySelector('input');
          box.disabled = false;
          box.checked = true;
          box.onchange = updateSaveButton;
        }else{
          result.textContent = 'Not found — use “Pin it” to search by hand.';
        }
      }catch(err){
        console.error(err);
        result.textContent = 'Search failed — try again later.';
      }
      done++;
      $('find-progress').textContent = done < targets.length ? `Searching ${done} of ${targets.length}…` : `Found ${Object.keys(found).length} of ${targets.length}`;
      updateSaveButton();
    }
  })();

  $('find-save').onclick = async () => {
    const ids = [...sheet.querySelectorAll('.find-row input:checked')].map(b => b.closest('[data-row]').dataset.row);
    const btn = $('find-save');
    btn.disabled = true; btn.textContent = 'Pinning…';
    try{
      await Promise.all(ids.map(id => {
        const p = found[id];
        return store.update(id, { location: { name: p.name, lat: p.lat, lng: p.lng } });
      }));
      mapState.fitted = false; // zoom the map out to show all the new pins
      closeSheet();
      toast(`📍 Pinned ${ids.length} place${ids.length === 1 ? '' : 's'}`);
    }catch(err){
      failed('Could not save the pins')(err);
      updateSaveButton();
    }
  };
}

function unpinnedPlaceWishes(){
  return wishes.filter(w => w.status === 'active' && !w.location && isPlaceCategory(categoryOf(w)));
}

// ============================================================
//  WISH ACTIONS
// ============================================================
function completeWish(id){
  const w = findWish(id);
  if(!w) return;
  closeWishModal();
  store.update(id, { status: 'completed', completedAt: Date.now() }).catch(failed('Could not update the wish'));
  celebrate(ownerClass(w.owner));
  openMemorySheet(id, true);
}
function deleteWish(id){
  const w = findWish(id);
  if(!w || !confirm(`Delete “${w.title}” for good?`)) return;
  if(expandedCardId === id) closeWishModal();
  photoCache.delete(id);
  store.remove(id).catch(failed('Could not delete the wish'));
}
function setStatusOf(id, status, extra = {}){
  if(expandedCardId === id) closeWishModal();
  store.update(id, { status, ...extra }).catch(failed('Could not update the wish'));
}
function toggleHeart(id, sourceEl){
  if(!me) return openWhoSheet(() => toggleHeart(id, sourceEl));
  const w = findWish(id);
  if(!w) return;
  const on = !(w.hearts && w.hearts[me]);
  store.update(id, { [`hearts/${me}`]: on ? true : null }).catch(failed('Could not save your vote'));
  if(on && sourceEl){
    const r = sourceEl.getBoundingClientRect();
    celebrate('sparkles', { count: 22, x: r.left + r.width / 2, y: r.top });
  }
}

// ============================================================
//  PHOTOS
// ============================================================
function getPhoto(id){
  if(!photoCache.has(id)){
    photoCache.set(id, store.getPhoto(id).catch(err => { console.error(err); photoCache.delete(id); return null; }));
  }
  return photoCache.get(id);
}
function loadPhotos(root){
  root.querySelectorAll('img[data-photo-id]').forEach(img => {
    getPhoto(img.dataset.photoId).then(src => { if(src) img.src = src; else img.remove(); });
  });
}
function compressImage(file, max = 1000, quality = 0.78){
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Unreadable image')); };
    img.src = url;
  });
}
function photoFieldHTML(){
  return `
    <div class="field">
      <span>A photo <em>(optional)</em></span>
      <div class="photo-field">
        <img class="photo-preview" alt="Memory photo" hidden>
        <div class="photo-buttons">
          <label class="photo-drop"><input type="file" accept="image/*" hidden><span class="photo-drop-text">📷 Add a photo</span></label>
          <button type="button" class="ghost-btn photo-remove" hidden>Remove</button>
        </div>
      </div>
    </div>`;
}
function bindPhotoField(root, w){
  const state = { changed: false, dataUrl: null };
  const img = root.querySelector('.photo-preview');
  const input = root.querySelector('.photo-field input[type=file]');
  const removeBtn = root.querySelector('.photo-remove');
  const label = root.querySelector('.photo-drop-text');
  const show = src => {
    img.hidden = !src;
    if(src) img.src = src;
    removeBtn.hidden = !src;
    label.textContent = src ? '📷 Change photo' : '📷 Add a photo';
  };
  if(w.hasPhoto) getPhoto(w.id).then(src => { if(!state.changed) show(src); });
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if(!file) return;
    label.textContent = 'Shrinking photo…';
    try{
      state.dataUrl = await compressImage(file);
      state.changed = true;
      show(state.dataUrl);
    }catch{
      toast("Couldn't read that photo");
      label.textContent = img.hidden ? '📷 Add a photo' : '📷 Change photo';
    }
  };
  removeBtn.onclick = () => { state.changed = true; state.dataUrl = null; show(null); };
  return state;
}
// Saves the photo (if it changed) and returns the hasPhoto patch to merge in.
// A failed photo never blocks the rest of the save: the note and dates still go through.
async function savePhoto(id, state){
  if(!state || !state.changed) return {};
  try{
    await store.setPhoto(id, state.dataUrl);
  }catch(err){
    failed("The photo couldn't be saved, but the rest was")(err);
    return null;
  }
  if(state.dataUrl) photoCache.set(id, Promise.resolve(state.dataUrl)); else photoCache.delete(id);
  return { hasPhoto: state.dataUrl ? true : null };
}

// ============================================================
//  SHEETS (form dialogs) + WISH DETAIL MODAL
// ============================================================
function openSheet(html, { className = '' } = {}){
  closeSheet();
  const backdrop = document.createElement('div');
  backdrop.id = 'sheet-backdrop';
  backdrop.className = 'card-backdrop sheet-backdrop';
  backdrop.onclick = closeSheet;
  const sheet = document.createElement('div');
  sheet.id = 'sheet';
  sheet.className = `sheet ${className}`;
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.innerHTML = html;
  document.body.append(backdrop, sheet);
  sheet.querySelectorAll('[data-sheet-close]').forEach(b => b.onclick = closeSheet);
  return sheet;
}
function closeSheet(){
  clearTimeout(surpriseTimer);
  $('sheet')?.remove();
  $('sheet-backdrop')?.remove();
}

function openWishModal(id){
  const w = findWish(id);
  if(!w) return;
  closeWishModal();
  expandedCardId = id;
  const backdrop = document.createElement('div');
  backdrop.id = 'card-backdrop';
  backdrop.className = 'card-backdrop';
  backdrop.onclick = closeWishModal;
  const modal = document.createElement('div');
  modal.id = 'wish-modal';
  modal.setAttribute('role', 'dialog');
  document.body.append(backdrop, modal);
  refreshWishModal(true);
}
function refreshWishModal(force = false){
  const modal = $('wish-modal');
  if(!modal) return;
  const w = findWish(expandedCardId);
  if(!w){ closeWishModal(); return; }
  document.querySelector(`.grid .card[data-id="${w.id}"]`)?.classList.add('blurred');
  const signature = JSON.stringify(w) + me;
  if(!force && modal.dataset.sig === signature) return;
  modal.dataset.sig = signature;
  modal.className = `card wish-modal ${ownerClass(w.owner)}`;
  modal.dataset.id = w.id;
  modal.innerHTML = wishDetailHTML(w);
  loadPhotos(modal);
}
function closeWishModal(){
  if(expandedCardId) document.querySelector(`.card[data-id="${expandedCardId}"]`)?.classList.remove('blurred');
  expandedCardId = null;
  $('card-backdrop')?.remove();
  $('wish-modal')?.remove();
}

function heartsRowHTML(w){
  const mine = !!(me && w.hearts && w.hearts[me]);
  const others = Object.keys(PEOPLE).filter(p => p !== me && w.hearts && w.hearts[p]).map(p => PEOPLE[p]);
  let note = '';
  if(mine && others.length) note = "You're both in ✦";
  else if(others.length) note = `${others.join(' & ')} is in too`;
  return `
    <div class="metoo-row">
      <button type="button" class="metoo-btn${mine ? ' on' : ''}" data-action="heart" data-id="${w.id}">${mine ? "🙌 You're in!" : '🙋 Me too!'}</button>
      ${note ? `<span class="metoo-note">${note}</span>` : ''}
    </div>`;
}

function actionsHTML(w){
  const b = (action, label, cls = 'btn-ghost') => `<button class="${cls}" data-action="${action}" data-id="${w.id}">${label}</button>`;
  if(w.status === 'active'){
    return `<div class="card-actions">${b('complete', '✓ Complete', 'btn-primary')}${b('edit', 'Edit')}${b('delete', 'Delete', 'btn-danger')}</div>`;
  }
  if(w.status === 'completed'){
    return `<div class="card-actions">${b('memory', w.memory || w.hasPhoto ? '✎ Memory' : '+ Memory', 'btn-primary')}${b('edit', 'Edit')}${b('revert', 'Revert')}${b('archive', 'Archive')}${b('delete', 'Delete', 'btn-danger')}</div>`;
  }
  if(w.status === 'archived'){
    return `<div class="card-actions">${b('unarchive', 'Unarchive')}${b('edit', 'Edit')}${b('delete', 'Delete', 'btn-danger')}</div>`;
  }
  return '';
}

function wishDetailHTML(w){
  const done = w.status !== 'active';
  const meta = [];
  if(!done && isYMD(w.targetDate)) meta.push(`<li>📅 ${fmtYMD(w.targetDate)} · <b>${relDays(daysUntil(w.targetDate))}</b></li>`);
  if(done && w.completedAt) meta.push(`<li>✓ Came true on ${fmtDate(w.completedAt)}</li>`);
  if(w.location && w.location.name) meta.push(`<li>📍 ${esc(w.location.name)}</li>`);
  const memory = done && (w.memory || w.hasPhoto) ? `
    <div class="memory">
      <div class="memory-label">✦ Memory</div>
      ${w.memory ? `<div class="memory-note">${esc(w.memory)}</div>` : ''}
      ${w.hasPhoto ? `<img class="memory-photo" data-photo-id="${w.id}" alt="Memory photo">` : ''}
    </div>` : '';
  return `
    <div class="stamp">${stampText(w)}</div>
    <div class="owner-tag">${ownerLabel(w.owner)}</div>
    <span class="cat-chip">${esc(categoryOf(w))}</span>
    <h3>${esc(w.title)}</h3>
    ${w.desc ? `<p>${esc(w.desc)}</p>` : ''}
    ${meta.length ? `<ul class="meta-list">${meta.join('')}</ul>` : ''}
    ${memory}
    ${w.status === 'active' ? heartsRowHTML(w) : ''}
    ${actionsHTML(w)}`;
}

// ---------- Memory sheet (shown right after completing, or from a completed wish) ----------
function openMemorySheet(id, justCompleted = false){
  const w = findWish(id);
  if(!w) return;
  const when = ymd(new Date(w.completedAt || Date.now()));
  const sheet = openSheet(`
    <div class="panel-head">
      <div class="panel-icon">${justCompleted ? '🎉' : '✎'}</div>
      <div><h2>${justCompleted ? 'Wish come true!' : 'Your memory'}</h2><p>${esc(w.title)}</p></div>
    </div>
    ${justCompleted ? '<p class="sheet-intro">Save a little memory of it — it goes on your timeline.</p>' : ''}
    <label class="field"><span>When did it happen?</span><input type="date" class="input" id="mem-date" value="${when}" max="${ymd(new Date())}"></label>
    <label class="field"><span>A note to remember it by</span><textarea class="input" id="mem-note" maxlength="500" placeholder="What made it special?">${esc(w.memory || '')}</textarea></label>
    ${photoFieldHTML()}
    <div class="sheet-actions">
      <button class="ghost-btn" data-sheet-close>${justCompleted ? 'Skip for now' : 'Cancel'}</button>
      <button class="add-btn" id="mem-save">Save memory</button>
    </div>`);
  const photo = bindPhotoField(sheet, w);
  $('mem-save').onclick = async () => {
    const btn = $('mem-save');
    btn.disabled = true; btn.textContent = 'Saving…';
    try{
      const photoPatch = await savePhoto(id, photo);
      const patch = {
        completedAt: dateInputToTs($('mem-date').value) || w.completedAt || Date.now(),
        memory: $('mem-note').value.trim() || null,
        ...(photoPatch || {}),
      };
      await store.update(id, patch);
      closeSheet();
      if(photoPatch) toast('Memory saved ✦');
    }catch(err){
      failed('Could not save the memory')(err);
      btn.disabled = false; btn.textContent = 'Save memory';
    }
  };
}

// ---------- Edit sheet ----------
function openEditSheet(id, { focusLocation = false } = {}){
  const w = findWish(id);
  if(!w) return;
  const done = w.status !== 'active';
  let owner = ownerClass(w.owner);
  let loc = w.location && isFinite(w.location.lat) ? { ...w.location } : null;
  const ownerBtns = OWNERS.map(o => `<button type="button" data-owner="${o}" class="${owner === o ? 'sel-' + o : ''}">${o === 'together' ? 'US' : PEOPLE[o].toUpperCase()}</button>`).join('');
  const sheet = openSheet(`
    <div class="panel-head">
      <div class="panel-icon">✎</div>
      <div><h2>Edit wish</h2><p>Changes sync to both of you instantly.</p></div>
    </div>
    <label class="field"><span>Wish</span><input type="text" class="input" id="ed-title" maxlength="120" value="${esc(w.title)}"></label>
    <label class="field"><span>Details</span><textarea class="input" id="ed-desc">${esc(w.desc || '')}</textarea></label>
    <div class="field">
      <span>Category</span>
      <input type="text" class="input" id="ed-cat" maxlength="40" value="${esc(categoryOf(w))}">
      <div class="mini-chips">${allCategories().map(c => `<button type="button" class="mini-chip" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    </div>
    <div class="field-row">
      <div class="field"><span>Whose wish?</span><div class="who-toggle" id="ed-owner">${ownerBtns}</div></div>
      ${done ? '' : `<label class="field"><span>Target date</span><input type="date" class="input" id="ed-date" value="${isYMD(w.targetDate) ? w.targetDate : ''}"></label>`}
    </div>
    <div class="field">
      <span>Place on the map</span>
      <div class="loc-row">
        <input type="text" class="input" id="ed-loc" placeholder="Search a place, e.g. Kyoto" value="${esc(loc ? loc.name : '')}">
        <button type="button" class="ghost-btn" id="ed-loc-find">Find</button>
      </div>
      <div id="ed-loc-results" class="loc-results"></div>
      <div id="ed-loc-current" class="loc-current"></div>
    </div>
    ${done ? `
      <label class="field"><span>Came true on</span><input type="date" class="input" id="ed-done" value="${ymd(new Date(doneTime(w)))}" max="${ymd(new Date())}"></label>
      <label class="field"><span>Memory</span><textarea class="input" id="ed-memory" maxlength="500" placeholder="What made it special?">${esc(w.memory || '')}</textarea></label>
      ${photoFieldHTML()}` : ''}
    <div class="sheet-actions">
      <button class="ghost-btn" data-sheet-close>Cancel</button>
      <button class="add-btn" id="ed-save">Save changes</button>
    </div>`);

  const photo = done ? bindPhotoField(sheet, w) : null;

  sheet.querySelectorAll('.mini-chip').forEach(chip => chip.onclick = () => { $('ed-cat').value = chip.dataset.cat; });
  sheet.querySelectorAll('#ed-owner button').forEach(btn => btn.onclick = () => {
    owner = btn.dataset.owner;
    sheet.querySelectorAll('#ed-owner button').forEach(b => b.className = b.dataset.owner === owner ? 'sel-' + owner : '');
  });

  const showLoc = () => {
    $('ed-loc-current').innerHTML = loc
      ? `<span>📍 Pinned: <b>${esc(loc.name)}</b></span><button type="button" class="link-btn" id="ed-loc-clear">Remove pin</button>`
      : '<span class="dim">No pin yet — search a place and pick it.</span>';
    const clear = $('ed-loc-clear');
    if(clear) clear.onclick = () => { loc = null; $('ed-loc').value = ''; showLoc(); };
  };
  showLoc();

  const find = async () => {
    const q = $('ed-loc').value.trim();
    const box = $('ed-loc-results');
    if(!q) return;
    box.innerHTML = '<div class="dim">Searching…</div>';
    try{
      const results = await geocode(q);
      if(!results.length){ box.innerHTML = '<div class="dim">No places found — try another spelling.</div>'; return; }
      box.innerHTML = results.map((r, i) => `<button type="button" data-i="${i}">📍 ${esc(r.full)}</button>`).join('');
      box.querySelectorAll('button').forEach(b => b.onclick = () => {
        const r = results[+b.dataset.i];
        loc = { name: r.name, lat: r.lat, lng: r.lng };
        $('ed-loc').value = r.name;
        box.innerHTML = '';
        showLoc();
      });
    }catch(err){
      console.error(err);
      box.innerHTML = '<div class="dim">Place search is unavailable right now.</div>';
    }
  };
  $('ed-loc-find').onclick = find;
  $('ed-loc').onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); find(); } };
  if(focusLocation){
    // Coming from "Pin it": search for the wish's own title straight away.
    if(!loc){
      $('ed-loc').value = placeQueries(w.title)[0] || '';
      if($('ed-loc').value) find();
    }
    setTimeout(() => $('ed-loc').scrollIntoView({ block: 'center' }), 50);
  }

  $('ed-save').onclick = async () => {
    const title = $('ed-title').value.trim();
    if(!title) return flagEmpty($('ed-title'));
    const btn = $('ed-save');
    btn.disabled = true; btn.textContent = 'Saving…';
    const patch = {
      title,
      desc: $('ed-desc').value.trim(),
      category: $('ed-cat').value.trim() || UNCATEGORIZED,
      owner,
      location: loc,
    };
    if(!done) patch.targetDate = isYMD($('ed-date').value) ? $('ed-date').value : null;
    let photoPatch = {};
    try{
      if(done){
        patch.completedAt = dateInputToTs($('ed-done').value) || doneTime(w);
        patch.memory = $('ed-memory').value.trim() || null;
        photoPatch = await savePhoto(id, photo);
        Object.assign(patch, photoPatch || {});
      }
      await store.update(id, patch);
      closeSheet();
      if(photoPatch) toast('Saved ✦');
    }catch(err){
      failed('Could not save changes')(err);
      btn.disabled = false; btn.textContent = 'Save changes';
    }
  };
}

// Place search via OpenStreetMap's free geocoder. Its fair-use policy allows
// about one search per second, so searches queue up behind each other.
let geocodeQueue = Promise.resolve();
let lastGeocodeAt = 0;
function geocode(q){
  const run = async () => {
    const wait = lastGeocodeAt + 1100 - Date.now();
    if(wait > 0) await new Promise(r => setTimeout(r, wait));
    lastGeocodeAt = Date.now();
    try{
      return await geocodeNow(q);
    }catch(err){
      // One gentle retry: the free service sometimes hiccups or asks us to slow down.
      await new Promise(r => setTimeout(r, 2500));
      lastGeocodeAt = Date.now();
      return geocodeNow(q);
    }
  };
  const result = geocodeQueue.then(run, run);
  geocodeQueue = result.catch(() => {});
  return result;
}

// Wish titles often carry emojis ("Ladakh 🗻") or alternatives ("Road to Heaven/Last Road of India").
function placeQueries(title){
  const clean = String(title || '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = clean.split(/[\/|,(]/).map(s => s.replace(/[)]/g, '').trim()).filter(s => s.length > 1);
  const candidates = [clean, ...parts];
  const CAP = "[A-Z][\\w'’.-]*";
  // "Durga Pooja in Kolkata" → "Kolkata", "Trip to New York" → "New York"
  for(const m of clean.matchAll(new RegExp(`\\b(?:in|to|at|of|from|near)\\s+(${CAP}(?:\\s+${CAP})*)`, 'g'))) candidates.push(m[1]);
  // Capitalised names, minus leading verbs: "Visit Kyoto in cherry…" → "Kyoto"
  const SKIP = /^(visit|go|see|trip|travel|explore|watch|take|the|a|an|our|my|road|last|first|plan|witness)$/i;
  for(const m of clean.matchAll(new RegExp(`${CAP}(?:\\s+${CAP})*`, 'g'))){
    const words = m[0].split(/\s+/);
    while(words.length && SKIP.test(words[0])) words.shift();
    if(words.join(' ').length > 2) candidates.push(words.join(' '));
  }
  const seen = new Set();
  return candidates.filter(c => {
    const key = c.toLowerCase();
    if(!c || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 4);
}
// Best guess for where a wish is: tries the cleaned title, then each part of it.
// Automatic guesses skip obscure matches (a shop or tiny village that happens to share
// the name); searching by hand in the edit form still shows everything.
const MIN_AUTO_IMPORTANCE = 0.3;
// Real geography only — never a shop, club, street or office that happens to share a name.
const GEOGRAPHIC_KINDS = new Set(['place', 'boundary', 'natural', 'tourism', 'historic', 'waterway', 'leisure', 'mountain_pass']);
async function lookupPlace(title){
  for(const q of placeQueries(title)){
    const results = (await geocode(q)).filter(r =>
      (r.importance == null || r.importance >= MIN_AUTO_IMPORTANCE) &&
      (!r.kind || GEOGRAPHIC_KINDS.has(r.kind)));
    if(results.length) return results[0];
  }
  return null;
}
function isPlaceCategory(category){ return /place|visit|travel|trip|destination/i.test(category || ''); }

async function geocodeNow(q){
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`);
  if(!res.ok) throw new Error('Geocoder HTTP ' + res.status);
  const data = await res.json();
  return data
    .map(r => {
      const parts = r.display_name.split(',').map(s => s.trim());
      const name = parts.length > 2 ? `${parts[0]}, ${parts[parts.length - 1]}` : r.display_name;
      return { name, full: r.display_name, lat: +r.lat, lng: +r.lon, importance: typeof r.importance === 'number' ? r.importance : null, kind: r.category || '' };
    })
    // Most prominent first, so "Kashmir" means the region, not a village that shares the name.
    .sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0));
}

// ---------- Who am I? ----------
function setMe(who){
  me = who;
  localStorage.setItem('wishlist.me', who);
  renderHeader();
  refreshWishModal(true);
}
function openWhoSheet(then){
  const sheet = openSheet(`
    <div class="panel-head">
      <div class="panel-icon">👋</div>
      <div><h2>Who's this?</h2><p>So “Me too!” votes know who they're from. Remembered on this device only.</p></div>
    </div>
    <div class="who-big">
      <button type="button" class="who-pick kirti" data-who="kirti"><span class="who-initial">K</span>Kirti</button>
      <button type="button" class="who-pick amol" data-who="amol"><span class="who-initial">A</span>Amol</button>
    </div>`);
  sheet.querySelectorAll('[data-who]').forEach(b => b.onclick = () => {
    setMe(b.dataset.who);
    closeSheet();
    if(then) then();
  });
}

// ---------- The day we met ----------
function openTogetherSheet(){
  openSheet(`
    <div class="panel-head">
      <div class="panel-icon">🤝</div>
      <div><h2>The day we met</h2><p>When the friendship started — the header counts from here.</p></div>
    </div>
    <label class="field"><span>Date</span><input type="date" class="input" id="tg-date" value="${dayWeMet() || ''}" max="${ymd(new Date())}"></label>
    <div class="sheet-actions">
      ${settings.togetherSince ? '<button class="link-btn" id="tg-clear">Clear date</button><span class="spacer"></span>' : ''}
      <button class="ghost-btn" data-sheet-close>Cancel</button>
      <button class="add-btn" id="tg-save">Save</button>
    </div>`);
  const save = value => {
    if(!store) return toast('Still connecting…');
    store.setSetting('togetherSince', value).then(() => { closeSheet(); toast(value ? 'Saved ✦' : 'Cleared'); }).catch(failed('Could not save the date'));
  };
  $('tg-save').onclick = () => { const v = $('tg-date').value; if(!isYMD(v)) return flagEmpty($('tg-date')); save(v); };
  const clear = $('tg-clear');
  if(clear) clear.onclick = () => save(null);
}

function togetherText(){
  const since = dayWeMet();
  if(!isYMD(since)) return '✦ Add the day we met';
  const start = parseYMD(since), today = todayStart();
  const days = daysBetween(start, today);
  if(days < 0) return `✦ We meet in ${-days} day${days === -1 ? '' : 's'}`;
  let next = new Date(today.getFullYear(), start.getMonth(), start.getDate());
  if(next < today) next = new Date(today.getFullYear() + 1, start.getMonth(), start.getDate());
  const years = next.getFullYear() - start.getFullYear();
  const until = daysBetween(today, next);
  let milestone = '';
  if(years > 0) milestone = until === 0
    ? ` · ${years} year${years === 1 ? '' : 's'} today! 🎉`
    : ` · ${years} year${years === 1 ? '' : 's'} in ${until} day${until === 1 ? '' : 's'}`;
  return `🤝 ${days.toLocaleString()} day${days === 1 ? '' : 's'} of friendship${milestone}`;
}

// ---------- Surprise me ----------
function surpriseMe(){
  const pool = wishes.filter(w => w.status === 'active');
  if(!pool.length) return toast('Add a wish first ✦');
  openSheet(`
    <div class="surprise">
      <div class="surprise-label" id="sp-label">✦ Shuffling the stars…</div>
      <div class="slot" id="sp-slot"><div class="slot-text" id="sp-text"></div></div>
      <div class="surprise-meta" id="sp-meta">&nbsp;</div>
      <div class="sheet-actions center" id="sp-actions" hidden>
        <button class="ghost-btn" id="sp-again">🎲 Spin again</button>
        <button class="add-btn" id="sp-open">Open this wish</button>
      </div>
    </div>`, { className: 'surprise-sheet' });
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const text = $('sp-text');
  const show = (w, final) => {
    text.textContent = w.title;
    text.className = 'slot-text' + (final ? ' ' + ownerClass(w.owner) : '');
    void text.offsetWidth;
    text.classList.add(final ? 'land' : 'tick');
  };
  let steps = reducedMotion ? 0 : 16 + Math.floor(Math.random() * 6);
  let delay = 55;
  const tick = () => {
    if(steps-- > 0){
      show(pool[Math.floor(Math.random() * pool.length)], false);
      delay *= 1.13;
      surpriseTimer = setTimeout(tick, delay);
      return;
    }
    show(pick, true);
    $('sp-slot').classList.add('landed');
    $('sp-label').textContent = '✦ Your next adventure ✦';
    $('sp-meta').textContent = `${ownerLabel(pick.owner)} · ${categoryOf(pick)}`;
    $('sp-actions').hidden = false;
    const r = $('sp-slot').getBoundingClientRect();
    celebrate(ownerClass(pick.owner), { count: 80, x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };
  $('sp-again').onclick = surpriseMe;
  $('sp-open').onclick = () => { closeSheet(); openWishModal(pick.id); };
  tick();
}

// ============================================================
//  RENDERING
// ============================================================
function cardBadgesHTML(w){
  const badges = [];
  if(w.status === 'active' && isYMD(w.targetDate)){
    const n = daysUntil(w.targetDate);
    const cls = n < 0 ? 'overdue' : n <= 7 ? 'soon' : '';
    badges.push(`<span class="badge ${cls}">📅 ${relDays(n)}</span>`);
  }
  if(w.status !== 'active' && w.completedAt){
    badges.push(`<span class="badge">✓ ${new Date(w.completedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span>`);
  }
  if(w.location) badges.push('<span class="badge" title="Pinned on the map">📍</span>');
  if(w.hasPhoto) badges.push('<span class="badge" title="Has a photo">📷</span>');
  if(w.memory && !w.hasPhoto) badges.push('<span class="badge" title="Has a memory">✎</span>');
  if(heartCount(w)){
    const icons = Object.keys(PEOPLE).filter(p => w.hearts[p]).map(p => `<i class="v-${p}">${PEOPLE[p][0]}</i>`).join('');
    const who = Object.keys(PEOPLE).filter(p => w.hearts[p]).map(p => PEOPLE[p]).join(' & ');
    badges.push(`<span class="badge votes" title="${who} said “me too!”">🙋${icons}</span>`);
  }
  return badges.length ? `<div class="card-badges">${badges.join('')}</div>` : '';
}

function cardHTML(w){
  return `
    <div class="card ${ownerClass(w.owner)}" data-id="${w.id}" data-action="open">
      <div class="stamp">${stampText(w)}</div>
      <div class="owner-tag">${ownerLabel(w.owner)}</div>
      <span class="cat-chip">${esc(categoryOf(w))}</span>
      <h3>${esc(w.title)}</h3>
      ${cardBadgesHTML(w)}
      <div class="tap-hint">tap for options</div>
    </div>`;
}

function groupByCategory(list){
  const groups = {};
  list.forEach(w => { (groups[categoryOf(w)] ||= []).push(w); });
  return Object.keys(groups).sort((a, b) => a.localeCompare(b)).map(cat => ({ cat, items: groups[cat] }));
}

function renderGrouped(container, list, prefix){
  container.innerHTML = groupByCategory(list).map(g => {
    const key = `${prefix}::${g.cat}`;
    return `
      <div class="category-block${collapsedCategories.has(key) ? ' collapsed' : ''}">
        <div class="category-heading" data-action="toggle-cat" data-key="${esc(key)}">
          <span class="chevron">▾</span>
          <h2>${esc(g.cat)}</h2>
          <span class="count">${g.items.length}</span>
        </div>
        <div class="grid">${g.items.map(cardHTML).join('')}</div>
      </div>`;
  }).join('');
}

function matchesFilter(w, filter){ return filter === 'all' || categoryOf(w) === filter; }
function matchesSearch(w, q){
  if(!q) return true;
  return [w.title, w.desc, categoryOf(w), w.memory, w.location && w.location.name]
    .some(v => v && String(v).toLowerCase().includes(q));
}

function setEmpty(el, show, searching, title, text){
  el.style.display = show ? '' : 'none';
  if(!show) return;
  el.querySelector('h3').textContent = searching ? 'No matches' : title;
  el.querySelector('p').textContent = searching ? 'Try a different word or category.' : text;
}

function renderHeader(){
  const total = wishes.length;
  const done = wishes.filter(w => w.status !== 'active').length;
  const pct = total ? done / total : 0;
  const fill = $('ring-fill');
  fill.style.strokeDasharray = RING_C;
  fill.style.strokeDashoffset = RING_C * (1 - pct);
  $('ring-text').textContent = `${Math.round(pct * 100)}%`;
  $('progress-label').innerHTML = `<b>${done} of ${total}</b>wishes done`;
  $('progress').title = `${done} of ${total} wishes done`;
  const meBtn = $('me-btn');
  meBtn.textContent = me ? PEOPLE[me][0] : '?';
  meBtn.className = `me-btn ${me || ''}`;
  meBtn.title = me ? `You're ${PEOPLE[me]} — tap to switch` : 'Who are you? Tap to choose';
  $('together-chip').textContent = togetherText();
}

function render(){
  populateCategoryUI();
  renderHeader();
  const q = searchQuery.trim().toLowerCase();

  const active = wishes
    .filter(w => w.status === 'active' && matchesFilter(w, mainFilter) && matchesSearch(w, q))
    .sort((a, b) => heartCount(b) - heartCount(a) || (b.createdAt || 0) - (a.createdAt || 0));
  renderGrouped($('main-grid'), active, 'main');
  setEmpty($('main-empty'), !active.length, (q || mainFilter !== 'all') && wishes.some(w => w.status === 'active'),
    'Nothing here yet', "Add the first wish above — it'll show up in your own style.");

  const completed = wishes
    .filter(w => w.status === 'completed' && matchesFilter(w, completedFilter) && matchesSearch(w, q))
    .sort((a, b) => doneTime(b) - doneTime(a));
  renderGrouped($('completed-grid'), completed, 'completed');
  setEmpty($('completed-empty'), !completed.length, (q || completedFilter !== 'all') && wishes.some(w => w.status === 'completed'),
    'Nothing completed yet', "Finish a wish on the main page and it'll land here.");

  const archived = wishes.filter(w => w.status === 'archived' && matchesSearch(w, q)).sort((a, b) => doneTime(b) - doneTime(a));
  renderGrouped($('archived-grid'), archived, 'archived');
  $('archived-section').style.display = showArchived ? '' : 'none';
  $('toggle-archived').textContent = showArchived ? 'Hide archived' : `Show archived (${archived.length})`;

  if(page === 'timeline') renderTimeline();
  if(page === 'map') renderMap();
  if(expandedCardId) refreshWishModal();
}

// ---------- Timeline ----------
function renderTimeline(){
  const done = wishes.filter(w => w.status !== 'active').sort((a, b) => doneTime(b) - doneTime(a));
  $('timeline-empty').style.display = done.length ? 'none' : '';
  const months = [];
  done.forEach(w => {
    const label = new Date(doneTime(w)).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    if(!months.length || months[months.length - 1].label !== label) months.push({ label, items: [] });
    months[months.length - 1].items.push(w);
  });
  const el = $('timeline');
  el.className = done.length ? 'timeline' : '';
  el.innerHTML = months.map(m => `
    <section class="tl-month">
      <div class="tl-month-label">${esc(m.label)}<span>${m.items.length}</span></div>
      ${m.items.map(w => `
        <div class="tl-item ${ownerClass(w.owner)}" data-action="open" data-id="${w.id}">
          <div class="tl-dot"></div>
          <div class="tl-card">
            <div class="tl-date">${w.completedAt ? fmtDate(w.completedAt) : 'Date unknown'}${w.status === 'archived' ? ' · archived' : ''}</div>
            <h3>${esc(w.title)}</h3>
            <div class="tl-meta">${ownerLabel(w.owner)} · ${esc(categoryOf(w))}${w.location ? ` · 📍 ${esc(w.location.name)}` : ''}</div>
            ${w.memory ? `<p class="tl-note">“${esc(w.memory)}”</p>` : ''}
            ${w.hasPhoto ? `<img class="tl-photo" data-photo-id="${w.id}" alt="Memory photo" loading="lazy">` : ''}
          </div>
        </div>`).join('')}
    </section>`).join('');
  loadPhotos(el);
}

// ---------- Map ----------
const mapState = { map: null, layer: null, loading: null, fitted: false };
function loadLeaflet(){
  if(window.L) return Promise.resolve();
  if(mapState.loading) return mapState.loading;
  mapState.loading = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.onload = resolve;
    script.onerror = () => { mapState.loading = null; reject(new Error('Leaflet failed to load')); };
    document.head.appendChild(script);
  });
  return mapState.loading;
}

async function renderMap(){
  const pinned = wishes.filter(w => w.location && isFinite(w.location.lat) && isFinite(w.location.lng));
  $('map-count').textContent = pinned.length
    ? `${pinned.length} place${pinned.length === 1 ? '' : 's'} pinned · ✦ dreams, ✓ already been`
    : 'Pin a place on any wish (Edit → Place on the map) and it shows up here.';

  const unpinned = unpinnedPlaceWishes();
  $('map-callout').innerHTML = unpinned.length ? `
    <div class="map-callout">
      <span>🗺️ <b>${unpinned.length} place${unpinned.length === 1 ? '' : 's'}</b> on your list ${unpinned.length === 1 ? "isn't" : "aren't"} on the map yet.</span>
      <button type="button" class="add-btn" data-action="find-places">✦ Find ${unpinned.length === 1 ? 'it' : 'them'} for me</button>
    </div>` : '';
  $('map-unpinned').innerHTML = unpinned.length ? `
    <div class="section-label">Places without a pin</div>
    <div class="unpinned">${unpinned.map(w => `
      <button type="button" class="unpinned-item ${ownerClass(w.owner)}" data-action="pin" data-id="${w.id}">
        <span>${esc(w.title)}</span><b>📍 Pin it</b>
      </button>`).join('')}</div>` : '';

  try{ await loadLeaflet(); }
  catch{ $('map').innerHTML = '<div class="map-error">The map couldn’t load — check your connection.</div>'; return; }
  if(page !== 'map') return;

  const L = window.L;
  if(!mapState.map){
    mapState.map = L.map('map', { worldCopyJump: true, zoomControl: true }).setView([22, 40], 2);
    // Free OpenStreetMap tiles (no key needed), darkened in CSS to match the night sky.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
      className: 'night-tiles',
    }).addTo(mapState.map);
    mapState.layer = L.layerGroup().addTo(mapState.map);
    mapState.map.on('popupopen', e => {
      const btn = e.popup.getElement().querySelector('[data-open-id]');
      if(btn) btn.onclick = () => openWishModal(btn.dataset.openId);
    });
  }
  setTimeout(() => mapState.map.invalidateSize(), 60);
  mapState.layer.clearLayers();
  pinned.forEach(w => {
    const done = w.status !== 'active';
    const icon = L.divIcon({
      className: 'pin-wrap',
      html: `<div class="pin ${ownerClass(w.owner)}${done ? ' done' : ''}"><span>${done ? '✓' : '✦'}</span></div>`,
      iconSize: [30, 30], iconAnchor: [15, 30], popupAnchor: [0, -30],
    });
    L.marker([w.location.lat, w.location.lng], { icon, title: w.title })
      .bindPopup(`<div class="pin-pop"><div class="pin-pop-owner">${ownerLabel(w.owner)}${done ? ' · done ✓' : ''}</div><b>${esc(w.title)}</b><div class="pin-pop-place">📍 ${esc(w.location.name)}</div><button type="button" data-open-id="${w.id}">Open wish</button></div>`)
      .addTo(mapState.layer);
  });
  if(pinned.length && !mapState.fitted){
    mapState.fitted = true;
    mapState.map.fitBounds(L.latLngBounds(pinned.map(w => [w.location.lat, w.location.lng])), { padding: [50, 50], maxZoom: 5 });
  }
}

// ============================================================
//  EVENTS
// ============================================================
function bindStaticUI(){
  PAGES.forEach(p => $('nav-' + p).onclick = () => showPage(p));
  $('pick-kirti').onclick = () => setOwnerButtons('kirti');
  $('pick-amol').onclick = () => setOwnerButtons('amol');
  $('pick-together').onclick = () => setOwnerButtons('together');
  $('add-wish').onclick = addWish;
  $('new-title').onkeydown = e => { if(e.key === 'Enter') addWish(); };
  $('toggle-archived').onclick = () => { showArchived = !showArchived; render(); };
  $('main-filter').onchange = e => { mainFilter = e.target.value; render(); };
  $('completed-filter').onchange = e => { completedFilter = e.target.value; render(); };
  ['search-main', 'search-completed'].forEach(id => {
    $(id).oninput = e => {
      searchQuery = e.target.value;
      ['search-main', 'search-completed'].forEach(other => { if(other !== id) $(other).value = searchQuery; });
      render();
    };
  });
  $('me-btn').onclick = () => openWhoSheet();

  // One click handler for everything rendered dynamically (cards, modal buttons, timeline…)
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if(!el) return;
    const id = el.dataset.id;
    const needsStore = !['open', 'toggle-cat', 'set-together'].includes(el.dataset.action);
    if(needsStore && !store) return toast('Still connecting…');
    switch(el.dataset.action){
      case 'open': openWishModal(id); break;
      case 'toggle-cat': {
        const key = el.dataset.key;
        if(collapsedCategories.has(key)) collapsedCategories.delete(key); else collapsedCategories.add(key);
        render();
        break;
      }
      case 'complete': completeWish(id); break;
      case 'edit': openEditSheet(id); break;
      case 'pin': openEditSheet(id, { focusLocation: true }); break;
      case 'find-places': openFindPlacesSheet(); break;
      case 'memory': openMemorySheet(id); break;
      case 'delete': deleteWish(id); break;
      case 'revert': setStatusOf(id, 'active', { completedAt: null }); break;
      case 'archive': setStatusOf(id, 'archived'); break;
      case 'unarchive': setStatusOf(id, 'completed'); break;
      case 'heart': toggleHeart(id, el); break;
      case 'surprise': surpriseMe(); break;
      case 'set-together': openTogetherSheet(); break;
    }
  });

  document.addEventListener('keydown', e => {
    if(e.key !== 'Escape') return;
    if($('sheet')) closeSheet(); else closeWishModal();
  });
}

// ============================================================
//  FLOATING HEADER — slims down once you scroll.
//  The header keeps its full height reserved while slim, so the page never jumps.
// ============================================================
function setupCompactHeader(){
  const header = document.querySelector('header');
  const inner = header.querySelector('.header-inner');
  let compact = false;
  let settlingUntil = 0;
  const reserveHeight = () => {
    if(compact || Date.now() < settlingUntil) return;
    header.style.height = '';
    header.style.height = header.offsetHeight + 'px';
  };
  const onScroll = () => {
    const y = window.scrollY;
    const next = compact ? y > 24 : y > 90;   // a gap between the two so it never flickers
    if(next === compact) return;
    if(next) reserveHeight();
    compact = next;
    header.classList.toggle('compact', compact);
    settlingUntil = Date.now() + 450;
    setTimeout(reserveHeight, 460);
  };
  new ResizeObserver(reserveHeight).observe(inner);
  window.addEventListener('resize', () => {
    if(!compact) return;
    // Measure the full-size header instantly (no animation), then slim it again.
    header.classList.add('no-anim');
    header.classList.remove('compact');
    header.style.height = '';
    header.style.height = header.offsetHeight + 'px';
    header.classList.add('compact');
    void header.offsetHeight;
    header.classList.remove('no-anim');
  });
  window.addEventListener('scroll', onScroll, { passive: true });
  reserveHeight();
  onScroll();
}

// ============================================================
//  BOOT
// ============================================================
async function boot(){
  spawnShootingStars();
  setupCompactHeader();
  bindStaticUI();
  render();
  try{
    store = DEMO ? createDemoStore() : await createFirebaseStore();
  }catch(err){
    console.error('Could not start Firebase:', err);
    setStatus('Offline / sync error', true);
    return;
  }
  if(DEMO) setStatus('Demo · not saved', false, 'demo');
  store.onWishes(list => {
    wishes = list;
    if(!DEMO) setStatus('Synced');
    render();
  }, err => {
    console.error('Firebase read failed:', err);
    setStatus('Offline / sync error', true);
  });
  store.onSettings(s => { settings = s || {}; renderHeader(); });
}
boot();
