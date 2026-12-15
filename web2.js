/* EETime Web 2 (design "網頁版新設計", approved by Nicky 2026-12-15).
   Loaded BEFORE app.js: everything here is only called later, when app.js (api, esc, store, $app, momentCard …) is there.
   Adds: the three-column shell, notifications, friends, profiles, saved posts, trips, footprints map, search,
   post menu (copy link / save / delete), deleting own comments, light / dark, phone layout.
   Every answer of the server is read defensively (lists may arrive as an array, or under list / data),
   because this was written without being able to log in and try it. */
'use strict';

/* ---------- small helpers ---------- */
const ck2 = {
  arr(d) { if (Array.isArray(d)) return d; if (d && Array.isArray(d.list)) return d.list; if (d && Array.isArray(d.data)) return d.data; return []; },
  av(u) { return u ? fixUrl(u.avatar_text || u.avatar || '') : ''; },
  avHtml(u, cls = 'ck2-av') { const a = ck2.av(u); return a ? `<img class="${cls}" src="${esc(a)}" alt="" loading="lazy">` : `<span class="${cls}"></span>`; },
  myId() { const u = store.user || {}; return String(u.id ?? u.user_id ?? ''); },
  date(t) {
    if (!t) return null;
    const n = Number(t);
    if (n) return new Date(n < 1e12 ? n * 1000 : n);
    const d = new Date(String(t).replace(' ', 'T'));
    return isNaN(d) ? null : d;
  },
  day(t) { const d = ck2.date(t); return d ? d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : ''; },
  toast(msg) {
    document.querySelectorAll('.ck2-toast').forEach((n) => n.remove());
    const n = document.createElement('div'); n.className = 'ck2-toast'; n.textContent = msg; document.body.appendChild(n);
    setTimeout(() => n.remove(), 2200);
  },
  page(title, right = '') { return `<div class="ck2-head"><h2>${esc(title)}</h2><div>${right}</div></div>`; },
  empty(text) { return `<div class="card center muted">${esc(text)}</div>`; },
  loading(text = 'Loading…') { $app.innerHTML = `<div class="card center muted">${esc(text)}</div>`; },
  err(e) {
    if (e && e.code === 10086) { store.token = ''; store.user = null; renderUserBox(); location.hash = '#/login'; return; }
    $app.innerHTML = `<div class="error">${esc((e && e.message) || 'Something went wrong.')}</div><div class="card center"><button class="ck2-btn ghost" onclick="route()">Try again</button></div>`;
  },
  ago(t) {   // "2 hours ago", like the approved look
    const d = ck2.date(t); if (!d) return '';
    const m = Math.floor((Date.now() - d) / 60000);
    if (m < 1) return 'Just now'; if (m < 60) return m + ' min ago';
    const h = Math.floor(m / 60); if (h < 24) return h + ' hour' + (h === 1 ? '' : 's') + ' ago';
    const dy = Math.floor(h / 24); if (dy < 7) return dy + ' day' + (dy === 1 ? '' : 's') + ' ago';
    return d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  },
  first(images) { return fixUrl(String(images || '').split(',')[0].trim()); },
};

/* ---------- light / dark ---------- */
(function () {
  let t = 'light';
  try { t = localStorage.getItem('eetime_theme') || 'light'; if (t !== 'light') t = 'night'; } catch (e) { }
  document.documentElement.dataset.theme = t;
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.getElementById('ck2Theme');
    if (b) b.textContent = document.documentElement.dataset.theme === 'night' ? '🌙' : '☀️';
    if (b) b.onclick = () => {
      const n = document.documentElement.dataset.theme === 'night' ? 'light' : 'night';   // Web 4: day and night, the two pictures Nicky sent
      b.textContent = n === 'night' ? '🌙' : '☀️';
      document.documentElement.dataset.theme = n;
      try { localStorage.setItem('eetime_theme', n); } catch (e) { }
    };
    const f = document.getElementById('ck2Search');
    if (f) f.onsubmit = (ev) => { ev.preventDefault(); const q = document.getElementById('ck2SearchInput').value.trim(); if (q) location.hash = '#/search/' + encodeURIComponent(q); };
  });
})();

/* ---------- the shell: left menu + right rail ---------- */
const CK2_MENU = [
  ['feed', '#/feed', '🏠', 'Home'],
  ['friends', '#/friends', '👥', 'Friends'],
  ['notifications', '#/notifications', '🔔', 'Notifications'],
  ['square', '#/square', '🧭', 'Guides'],   // Nicky 2026-12-15: this page is called Guides (攻略), not Square
  ['trips', '#/trips', '🧳', 'Trips'],
  ['footprints', '#/footprints', '📍', 'Footprints'],
  ['saved', '#/saved', '⭐', 'Saved'],
  ['goals', '#/goals', '🎯', 'Goals'],
  ['me', '#/me', '⚙️', 'Settings'],
];
let ck2RailFor = '';
function ck2Badge() { const b = document.getElementById('ck4Badge'); if (b) { b.textContent = ck2.unread > 99 ? '99+' : String(ck2.unread || ''); b.classList.toggle('hidden', !(ck2.unread > 0)); } }
function ck2Shell() {
  const shell = document.getElementById('ck2Shell'), left = document.getElementById('ck2Left'), right = document.getElementById('ck2Right');
  if (!shell) return;
  const inApp = !!store.token;
  shell.classList.toggle('ck2-in', inApp);
  document.body.classList.toggle('ck2-logged', inApp);
  left.classList.toggle('hidden', !inApp); right.classList.toggle('hidden', !inApp);
  document.getElementById('ck2Bell').classList.toggle('hidden', !inApp);
  document.getElementById('ck2Tabs').classList.toggle('hidden', !inApp);
  if (!inApp) { left.innerHTML = ''; right.innerHTML = ''; ck2RailFor = ''; return; }
  const u = store.user || {};
  left.innerHTML = `<div class="ck2-menu">
      <a class="ck2-me" href="#/me">${ck2.avHtml(u)}<span>${esc(u.nickname || 'Me')}<small>Travel Explorer ✈️</small></span></a>
      ${CK2_MENU.map((m) => `<a class="ck2-item" data-nav="${m[0]}" href="${m[1]}"><span class="ic">${m[2]}</span>${m[3]}${m[0] === 'notifications' ? '<span class="ck4-badge hidden" id="ck4Badge"></span>' : ''}</a>`).join('')}
      <a class="ck2-post-btn" href="#/feed" id="ck2PostBtn">＋ Create Post</a>
    </div>`;
  document.getElementById('ck2PostBtn').onclick = () => setTimeout(() => { const t = document.querySelector('#app textarea'); if (t) { t.focus(); t.scrollIntoView({ block: 'center' }); } }, 350);
  ck2Badge();
  if (ck2RailFor !== store.token) { ck2RailFor = store.token; ck2Rail(); }
}
async function ck2Rail() {
  const right = document.getElementById('ck2Right');
  right.innerHTML = `<div class="ck2-box" id="ck2RTrip"><h4>✈️ Next Trip</h4><div class="small muted">Loading…</div></div>
    <div class="ck2-box" id="ck2RFriends"><h4>Friends</h4><div class="small muted">Loading…</div></div>
    <div class="ck2-box ck4-app"><h4>Get the App</h4><div class="small muted">Check-ins, photo import, and memory videos — all on the go.</div>
      <div class="ck2-stores"><a href="${APP_STORE_URL}" target="_blank" rel="noopener"> App Store</a><a href="${PLAY_URL}" target="_blank" rel="noopener">▶ Google Play</a></div></div>`;
  api('/api/activityPlus/my_trips', {}).then((d) => {
    const up = ck2.arr(d && d.upcoming), box = document.getElementById('ck2RTrip'); if (!box) return;
    if (!up.length) { box.innerHTML = `<h4>✈️ Next Trip</h4><div class="small muted">No trip planned yet. Plan one in the app.</div>`; return; }
    const t = up[0], s = ck2.date(t.start_time), days = s ? Math.ceil((s - Date.now()) / 86400000) : null;
    box.innerHTML = `<h4>✈️ Next Trip</h4><a class="ck2-trip" href="#/trip/${esc(t.id)}"><span class="ck3-plane">✈️</span><span><b>${esc(t.title || 'Trip')}</b>${s ? `📅 ${esc(ck2.day(t.start_time))}${t.end_time ? ' – ' + esc(ck2.day(t.end_time)) : ''}` : ''}${days === null ? '' : `<small>${days > 0 ? `${days} day${days === 1 ? '' : 's'} to go` : days === 0 ? 'Starts today' : 'On now'}</small>`}</span><span class="ck3-go">→</span></a>`;
  }).catch(() => { const b = document.getElementById('ck2RTrip'); if (b) b.remove(); });
  api('/api/user/my_friends', { page: 1, limit: 8 }).then((d) => {
    const l = ck2.arr(d).slice(0, 8), box = document.getElementById('ck2RFriends'); if (!box) return;
    box.innerHTML = `<h4>Friends <a class="ck3-all" href="#/friends">See all ›</a></h4>` + (l.length ? `<div class="ck3-faces">` + l.slice(0, 4).map((f) => `<a href="#/u/${esc(f.id)}">${ck2.avHtml(f)}<span>${esc(String(f.nickname || f.name || '').split(' ')[0])}</span></a>`).join('') + `<a href="#/friends" class="ck3-plus"><span class="ck2-av">＋</span><span>&nbsp;</span></a></div>` : `<div class="small muted">Add friends to see their posts here.</div>`);
  }).catch(() => { const b = document.getElementById('ck2RFriends'); if (b) b.remove(); });
  api('/api/chat/friend_apply_list', { page: 1, limit: 10 }).then((d) => {
    const asks = ck2.arr(d).filter((x) => String(x.status ?? '0') === '0').slice(0, 3), right2 = document.getElementById('ck2Right');
    if (!asks.length || !right2 || document.getElementById('ck3Inv')) return;
    const box = document.createElement('div'); box.className = 'ck2-box'; box.id = 'ck3Inv';
    box.innerHTML = `<h4>Friend requests (${asks.length}) <a class="ck3-all" href="#/friends">View all ›</a></h4>` + asks.map((x) => { const u = x.user || x; return `<div class="ck2-row">${ck2.avHtml(u)}<span class="grow">${esc(u.nickname || u.name || '')}</span><button class="ck2-btn ghost" data-ok="${esc(x.id)}">Accept</button></div>`; }).join('');
    right2.insertBefore(box, right2.children[2] || null);
    box.querySelectorAll('[data-ok]').forEach((b) => b.onclick = async () => { try { await api('/api/chat/friend_apply_agree', { request_id: b.dataset.ok }); b.textContent = 'Added ✓'; b.disabled = true; } catch (e) { ck2.toast(e.message); } });
  }).catch(() => { });
  api('/api/index/message_number', {}).then((d) => {
    const n = typeof d === 'object' && d ? Number(d.count ?? d.number ?? d.total ?? d.unread ?? 0) : Number(d || 0);
    document.getElementById('ck2BellDot').classList.toggle('hidden', !(n > 0));
    ck2.unread = n > 0 ? n : 0; ck2Badge();
  }).catch(() => { });
}

/* ---------- post menu: copy link / save / delete ---------- */
function ck2CardExtra(m) {
  if (!store.token) return '';
  const mine = String((m.user && m.user.id) ?? m.user_id ?? '') === ck2.myId() && ck2.myId() !== '';
  return `<div class="ck2-more"><button type="button" data-ck2="more" aria-label="More">⋯</button>
    <div class="ck2-pop hidden">
      <button type="button" data-ck2="copy">🔗 Copy link</button>
      <button type="button" data-ck2="save">⭐ Save / unsave</button>
      ${mine ? `<button type="button" class="red" data-ck2="delete">🗑 Delete post</button>` : ''}
    </div></div>`;
}
function ck2BindCard(root) {
  root.querySelectorAll('article[data-post]').forEach((card) => {
    const id = card.dataset.post, more = card.querySelector('[data-ck2="more"]'), pop = card.querySelector('.ck2-pop');
    if (!more || more.dataset.bound) return; more.dataset.bound = '1';
    more.onclick = (e) => { e.stopPropagation(); document.querySelectorAll('.ck2-pop').forEach((p) => { if (p !== pop) p.classList.add('hidden'); }); pop.classList.toggle('hidden'); };
    card.querySelectorAll('[data-ck3]').forEach((b) => b.onclick = async () => {   // Web 3: Share and Save sit in the action row
      try {
        if (b.dataset.ck3 === 'share') {
          const link = location.origin + location.pathname + '#/p/' + id;
          if (navigator.share) { try { await navigator.share({ url: link }); return; } catch (e) { } }
          if (navigator.clipboard) await navigator.clipboard.writeText(link);
          ck2.toast('Link copied');
        } else { await api('/api/moments/collect', { moments_id: id }); b.classList.toggle('on'); ck2.toast(b.classList.contains('on') ? 'Saved' : 'Done'); }
      } catch (e) { ck2.toast(e.message || 'Failed'); }
    });
    pop.querySelectorAll('button').forEach((b) => b.onclick = async () => {
      pop.classList.add('hidden');
      const act = b.dataset.ck2;
      try {
        if (act === 'copy') {
          const link = location.origin + location.pathname + '#/p/' + id;
          if (navigator.clipboard) await navigator.clipboard.writeText(link);
          ck2.toast('Link copied');
        } else if (act === 'save') {
          await api('/api/moments/collect', { moments_id: id }); ck2.toast('Done');
        } else if (act === 'delete') {
          if (!confirm('Delete this post? This cannot be undone.')) return;
          await api('/api/moments/delete_moments', { moments_id: id }); card.remove(); ck2.toast('Post deleted');
        }
      } catch (e) { ck2.toast(e.message || 'Failed'); }
    });
  });
}
document.addEventListener('click', () => document.querySelectorAll('.ck2-pop').forEach((p) => p.classList.add('hidden')));

/* ---------- own comments can be deleted ---------- */
function ck2CommentAct(c) {
  const mine = String((c.user && c.user.id) ?? c.user_id ?? '') === ck2.myId() && ck2.myId() !== '';
  return mine ? `<button type="button" class="ck2-c-act" data-ck2del="${esc(c.id)}">Delete</button>` : '';
}
function ck2BindComments(card, momentsId) {
  card.querySelectorAll('[data-ck2del]').forEach((b) => b.onclick = async () => {
    if (!confirm('Delete this comment?')) return;
    try {
      await api('/api/user/delete_comment', { comment_id: b.dataset.ck2del, type: 1 });
      const cc = card.querySelector('.comment-count'); if (cc) cc.textContent = Math.max(0, (parseInt(cc.textContent, 10) || 1) - 1);
      loadComments(card, momentsId);
    } catch (e) { ck2.toast(e.message || 'Failed'); }
  });
}

/* ---------- notifications ---------- */
async function ck2Notifications() {
  setNav('notifications');
  if (requireLogin('notifications')) return;
  ck2.loading();
  try {
    const d = await api('/api/index/message_list', { type: '0', page: '1', limit: '30' });
    const l = ck2.arr(d);
    $app.innerHTML = ck2.page('Notifications', l.length ? `<button class="ck2-btn ghost" id="ck2Clear">Mark all read</button>` : '') +
      (l.length ? `<div class="ck2-list">` + l.map((n) => {
        const u = n.user || {}, mid = n.moments_id || (n.moments && n.moments.id) || '';
        const thumb = n.thumb || ck2.first(n.moments && n.moments.images);
        const unread = String(n.unread ?? '') === '1' || String(n.is_read ?? '1') === '0';
        return `<a class="ck2-li${unread ? ' unread' : ''}" href="${mid ? '#/p/' + esc(mid) : '#/notifications'}">${ck2.avHtml(u)}
          <div class="grow"><div class="t">${esc(u.nickname || 'EETime')} <span style="font-weight:400">${esc(n.title_text || n.title || '')}</span></div>
          <div class="s">${esc(n.comment_text || (n.moments && n.moments.title) || '')}</div>
          <div class="s">${esc(n.create_time_text || fmtTime(n.create_time || n.time))}</div></div>
          ${thumb ? `<img class="thumb" src="${esc(fixUrl(thumb))}" alt="" loading="lazy">` : ''}</a>`;
      }).join('') + `</div>` : ck2.empty('No notifications yet.'));
    const c = document.getElementById('ck2Clear');
    if (c) c.onclick = async () => { try { await api('/api/index/clear_message', { type: '0', ids: '' }); document.getElementById('ck2BellDot').classList.add('hidden'); ck2Notifications(); } catch (e) { ck2.toast(e.message); } };
  } catch (e) { ck2.err(e); }
}

/* ---------- friends ---------- */
async function ck2Friends() {
  setNav('friends');
  if (requireLogin('friends')) return;
  ck2.loading();
  try {
    const [fr, ap] = await Promise.all([
      api('/api/user/my_friends', { page: 1, limit: 200 }),
      api('/api/chat/friend_apply_list', { page: 1, limit: 30 }).catch(() => []),
    ]);
    const friends = ck2.arr(fr), asks = ck2.arr(ap).filter((a) => String(a.status ?? '0') === '0');
    $app.innerHTML = ck2.page('Friends') +
      `<form class="card" id="ck2Find" style="display:flex;gap:8px"><input id="ck2FindQ" type="search" placeholder="Find people by name, ID or email" style="flex:1" maxlength="60"><button class="ck2-btn">Search</button></form><div id="ck2Found"></div>` +
      (asks.length ? `<h3>Friend requests</h3><div class="ck2-list">` + asks.map((a) => { const u = a.user || a; return `<div class="ck2-li">${ck2.avHtml(u)}<div class="grow"><div class="t">${esc(u.nickname || u.name || '')}</div><div class="s">${esc(a.remark || '')}</div></div><button class="ck2-btn" data-agree="${esc(a.id)}">Accept</button></div>`; }).join('') + `</div>` : '') +
      `<h3>My friends (${friends.length})</h3>` +
      (friends.length ? `<div class="ck2-list">` + friends.map((f) => `<a class="ck2-li" href="#/u/${esc(f.id)}">${ck2.avHtml(f)}<div class="grow"><div class="t">${esc(f.nickname || f.name || '')}</div><div class="s">${esc(f.signature || '')}</div></div></a>`).join('') + `</div>` : ck2.empty('No friends yet. Search above to add someone.'));
    $app.querySelectorAll('[data-agree]').forEach((b) => b.onclick = async () => { try { await api('/api/chat/friend_apply_agree', { request_id: b.dataset.agree }); ck2.toast('Friend added'); ck2Friends(); } catch (e) { ck2.toast(e.message); } });
    document.getElementById('ck2Find').onsubmit = (ev) => { ev.preventDefault(); ck2Find(document.getElementById('ck2FindQ').value.trim(), document.getElementById('ck2Found')); };
  } catch (e) { ck2.err(e); }
}
async function ck2Find(q, box) {
  if (!q) return;
  box.innerHTML = `<div class="card center muted">Searching…</div>`;
  try {
    const d = await api('/api/chat/find_friend', { keywords: q });
    const l = Array.isArray(d) ? d : (d && d.id ? [d] : ck2.arr(d));
    box.innerHTML = l.length ? `<div class="ck2-list" style="margin-bottom:14px">` + l.map((u) => `<div class="ck2-li">${ck2.avHtml(u)}<a class="grow" href="#/u/${esc(u.id)}"><div class="t">${esc(u.nickname || u.name || '')}</div><div class="s">${esc(u.signature || '')}</div></a>${String(u.id) === ck2.myId() ? '' : `<button class="ck2-btn" data-add="${esc(u.id)}">Add friend</button>`}</div>`).join('') + `</div>` : ck2.empty('Nobody found with that name.');
    box.querySelectorAll('[data-add]').forEach((b) => b.onclick = async () => { try { await api('/api/chat/add_friend', { friend_id: b.dataset.add, remark: '' }); b.textContent = 'Request sent'; b.disabled = true; } catch (e) { ck2.toast(e.message); } });
  } catch (e) { box.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

/* ---------- profiles ---------- */
function ck2ProfileHead(u, own) {
  return `<div class="ck2-profile"><div class="ck2-cover"></div><div class="ck2-pbody">
      ${ck2.av(u) ? `<img class="av" src="${esc(ck2.av(u))}" alt="">` : `<span class="av" style="display:block"></span>`}
      <div class="grow"><h2>${esc(u.nickname || '')}</h2><div class="muted small">${esc(u.signature || '')}</div>
        <div class="ck2-stats"><span>👥 ${u.friends_count ?? u.my_friends_count ?? 0} friends</span>${u.moments_count != null ? `<span>📝 ${u.moments_count} posts</span>` : ''}${u.points != null ? `<span>🪙 ${u.points} points</span>` : ''}</div></div>
      ${own ? `<button class="ck2-btn ghost" id="ck2Edit">Edit profile</button>` : `<button class="ck2-btn" id="ck2AddF" data-id="${esc(u.id)}">Add friend</button>`}
    </div></div>`;
}
async function ck2Me() {
  setNav('me');
  if (requireLogin('profile')) return;
  ck2.loading();
  try {
    const me = await api('/api/user/mine', {});
    store.user = Object.assign({}, store.user || {}, { id: me.id ?? (store.user || {}).id, nickname: me.nickname, avatar: me.avatar_text || me.avatar });
    let posts = [];
    try { posts = ck2.arr(await api('/api/moments/comments_list', { type: 'wechat_moments', page: 1, limit: 30 })).filter((m) => String((m.user && m.user.id) ?? m.user_id) === String(me.id)); } catch (e) { }
    $app.innerHTML = ck2ProfileHead(me, true) + `<div id="ck2EditBox"></div>` +
      `<div class="ck2-chips"><a class="ck2-chip" href="#/saved">⭐ Saved</a><a class="ck2-chip" href="#/footprints">🌍 Footprints</a><a class="ck2-chip" href="#/trips">🧳 Trips</a><a class="ck2-chip" href="#/goals">🎯 Goals</a><button class="ck2-chip" id="ck2Out">Log out</button></div>` +
      `<h3>My recent posts</h3>` + (posts.length ? posts.map((m) => momentCard(m)).join('') : ck2.empty('Your recent posts will show here.'));
    bindPostInteractions($app);
    document.getElementById('ck2Out').onclick = () => { store.token = ''; store.user = null; renderUserBox(); location.hash = '#/login'; };
    document.getElementById('ck2Edit').onclick = () => {
      const box = document.getElementById('ck2EditBox');
      if (box.innerHTML) { box.innerHTML = ''; return; }
      box.innerHTML = `<form class="card ck2-form" id="ck2EditForm"><label>Name</label><input id="ck2Nick" maxlength="30" value="${esc(me.nickname || '')}"><label>About me</label><textarea id="ck2Sig" rows="3" maxlength="120">${esc(me.signature || '')}</textarea>
        <div class="small muted" style="margin-top:8px">To change your photo, use the app.</div><div style="margin-top:12px"><button class="ck2-btn">Save</button></div></form>`;
      document.getElementById('ck2EditForm').onsubmit = async (ev) => {
        ev.preventDefault();
        const nickname = document.getElementById('ck2Nick').value.trim(), signature = document.getElementById('ck2Sig').value.trim();
        if (!nickname) return ck2.toast('Name cannot be empty');
        try { await api('/api/auth/improve_info', { nickname, signature }); ck2.toast('Saved'); ck2Me(); renderUserBox(); } catch (e) { ck2.toast(e.message); }
      };
    };
  } catch (e) { ck2.err(e); }
}
async function ck2User(id) {
  setNav('friends');
  if (requireLogin('profile')) return;
  if (String(id) === ck2.myId()) { location.hash = '#/me'; return; }
  ck2.loading();
  try {
    const u = await api('/api/user/mine', { user_id: id });
    $app.innerHTML = ck2ProfileHead(Object.assign({ id }, u), false) + ck2.empty('Open the app to see all of this person\'s posts and check-ins.');
    const b = document.getElementById('ck2AddF');
    if (String(u.is_friend ?? u.is_my_friend ?? '') === '1') { b.textContent = 'Friends ✓'; b.disabled = true; b.classList.add('ghost'); }
    else b.onclick = async () => { try { await api('/api/chat/add_friend', { friend_id: id, remark: '' }); b.textContent = 'Request sent'; b.disabled = true; } catch (e) { ck2.toast(e.message); } };
  } catch (e) { ck2.err(e); }
}

/* ---------- saved ---------- */
async function ck2Saved() {
  setNav('saved');
  if (requireLogin('saved posts')) return;
  ck2.loading();
  try {
    const l = ck2.arr(await api('/api/user/my_collects', { page: 1, limit: 30 }));
    const posts = l.map((x) => x.moments || x.moment || x).filter((m) => m && m.id);
    $app.innerHTML = ck2.page('Saved') + (posts.length ? posts.map((m) => momentCard(m)).join('') : ck2.empty('Nothing saved yet. Use ⋯ on a post to save it.'));
    bindPostInteractions($app);
  } catch (e) { ck2.err(e); }
}

/* ---------- trips ---------- */
function ck2TripLi(t) {
  const s = ck2.day(t.start_time), e = ck2.day(t.end_time), img = fixUrl(t.image || ck2.first(t.images) || '');
  return `<a class="ck2-li" href="#/trip/${esc(t.id)}">${img ? `<img class="thumb" src="${esc(img)}" alt="" loading="lazy">` : `<span class="ck2-av" style="border-radius:10px;display:inline-flex;align-items:center;justify-content:center">🧳</span>`}
    <div class="grow"><div class="t">${esc(t.title || 'Trip')}</div><div class="s">${esc(s)}${e && e !== s ? ' – ' + esc(e) : ''}${t.address ? ' · ' + esc(t.address) : ''}</div></div><span class="muted">›</span></a>`;
}
async function ck2Trips() {
  setNav('trips');
  if (requireLogin('trips')) return;
  ck2.loading();
  try {
    const d = await api('/api/activityPlus/my_trips', {});
    const up = ck2.arr(d && d.upcoming), past = ck2.arr(d && d.past);
    $app.innerHTML = ck2.page('My trips') +
      `<h3>Coming up</h3>` + (up.length ? `<div class="ck2-list">${up.map(ck2TripLi).join('')}</div>` : ck2.empty('No trip coming up. Plan one in the app.')) +
      (past.length ? `<h3>Past trips</h3><div class="ck2-list">${past.map(ck2TripLi).join('')}</div>` : '') +
      `<p class="small muted" style="margin-top:14px">Making a trip, voting and splitting bills are done in the app for now.</p>`;
  } catch (e) { ck2.err(e); }
}
async function ck2Trip(id) {
  setNav('trips');
  if (requireLogin('trips')) return;
  ck2.loading();
  try {
    const [h, p] = await Promise.all([
      api('/api/activityPlus/trip_home', { activity_id: id }),
      api('/api/activityPlus/plan_list', { activity_id: id }).catch(() => []),
    ]);
    const t = (h && (h.trip || h.activity || h.info)) || h || {};
    const s = ck2.date(t.start_time), days = s ? Math.ceil((s - Date.now()) / 86400000) : null;
    const plan = ck2.arr(p && (p.days || p.plans || p));
    // Nicky 2026-12-15 (everything sat under "Day 1" with no times): each stop carries its own start_time (and
    // no_time = 1 when no hour was set), exactly what the app reads; the stops are put under the day they fall on.
    let planHtml = '';
    const key = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    const t0 = ck2.date(t.start_time), day0 = t0 ? new Date(t0.getFullYear(), t0.getMonth(), t0.getDate()) : null;
    const stops = plan.map((x) => ({ x, d: ck2.date(x.start_time) })).sort((a, b) => (a.d ? a.d.getTime() : 9e15) - (b.d ? b.d.getTime() : 9e15));
    const groups = [];
    stops.forEach((sp) => {
      const k = sp.d ? key(sp.d) : 0;
      let g = groups.find((q) => q.k === k); if (!g) { g = { k, d: sp.d, list: [] }; groups.push(g); }
      g.list.push(sp);
    });
    const stopHtml = (sp) => {
      const x = sp.x, hasTime = sp.d && String(x.no_time ?? '0') !== '1';
      const tm = hasTime ? sp.d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      const paid = String(x.pay_status ?? x.paid ?? '') === '1';
      return `<div class="ck2-stop"><span class="tm">${esc(tm)}</span><div><b>${esc(x.title || x.name || '')}</b>${paid ? ' <span class="tag">Paid</span>' : ''}${x.address ? `<div class="small muted">${esc(x.address)}</div>` : ''}</div></div>`;
    };
    planHtml = groups.map((g) => {
      let head = 'No date yet';
      if (g.d) {
        const n = day0 ? Math.round((new Date(g.d.getFullYear(), g.d.getMonth(), g.d.getDate()) - day0) / 86400000) + 1 : 0;
        head = (n >= 1 && n <= 400 ? 'Day ' + n + ' · ' : '') + g.d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
      }
      return `<div class="ck2-day"><h4>${esc(head)}</h4>${g.list.map(stopHtml).join('')}</div>`;
    }).join('');
    $app.innerHTML = `<p><a href="#/trips">← My trips</a></p>
      <div class="ck2-profile"><div class="ck2-cover"${t.image ? ` style="background:url('${esc(fixUrl(t.image))}') center/cover"` : ''}></div>
        <div style="padding:16px 18px"><h2 style="margin:0 0 6px">${esc(t.title || 'Trip')}</h2>
        <div class="ck2-stats">${s ? `<span>📅 ${esc(ck2.day(t.start_time))}${t.end_time ? ' – ' + esc(ck2.day(t.end_time)) : ''}</span>` : ''}${t.address ? `<span>📍 ${esc(t.address)}</span>` : ''}${t.members != null ? `<span>👥 ${esc(Array.isArray(t.members) ? t.members.length : t.members)}</span>` : ''}${days !== null && days >= 0 ? `<span>⏳ ${days === 0 ? 'Starts today' : days + ' day' + (days === 1 ? '' : 's') + ' to go'}</span>` : ''}</div></div></div>
      <h3>Day by day</h3>${planHtml || ck2.empty('The day-by-day plan is in the app.')}
      <p class="small muted">Chat, votes, packing list and bill splitting for this trip are in the app.</p>`;
  } catch (e) { ck2.err(e); }
}

/* ---------- footprints: every check-in as a dot on the world ---------- */
function ck2Walk(o, pts, places) {
  if (Array.isArray(o)) { o.forEach((x) => ck2Walk(x, pts, places)); return; }
  if (!o || typeof o !== 'object') return;
  const ll = o.locations && o.locations.location;
  if (ll && ll.latitude != null) {
    const la = Number(ll.latitude), lo = Number(ll.longitude);
    if (la || lo) { pts.push([la, lo, o]); places.add(String(o.locations.id || la.toFixed(4) + ',' + lo.toFixed(4))); }
    return;
  }
  if (Array.isArray(o.list)) ck2Walk(o.list, pts, places);
}
async function ck2Footprints() {
  setNav('footprints');
  if (requireLogin('footprints')) return;
  ck2.loading('Loading your footprints…');
  try {
    const pts = [], places = new Set();
    let months = [];
    for (let page = 1; page <= 4; page++) {   // up to a year back (3 months a page), the same list the app reads
      const d = await api('/api/user/my_moment', { type: 'clock_in', page, limit: 3 });
      const l = Array.isArray(d) ? d : ck2.arr(d);
      if (!l.length) break;
      months = months.concat(l); ck2Walk(l, pts, places);
    }
    const dots = pts.map((p) => `<i style="left:${((p[1] + 180) / 360 * 100).toFixed(2)}%;top:${((90 - p[0]) / 180 * 100).toFixed(2)}%" title="${esc((p[2].locations && p[2].locations.name) || '')}"></i>`).join('');
    let list = '';
    for (const mo of months) {
      const days = (mo.list || []).filter((d) => (d.list || []).length);
      if (!days.length) continue;
      list += `<div class="month-title">${esc(mo.year)}-${esc(mo.month)}</div>`;
      for (const d of days) list += d.list.map((m) => momentCard(m)).join('');
    }
    $app.innerHTML = ck2.page('My footprints') +
      `<div class="ck2-map"><img src="earth.jpg" alt="World map">${dots}</div>
       <div class="ck2-nums"><div><b>${pts.length}</b>check-ins</div><div><b>${places.size}</b>places</div><div><b>${months.length}</b>months</div></div>
       <p class="small muted">Showing the last 12 months. The 3D globe, country flags and older footprints are in the app.</p>` +
      (list || ck2.empty('No check-ins in the last 12 months.'));
    bindPostInteractions($app);
  } catch (e) { ck2.err(e); }
}

/* ---------- search: people + Square ---------- */
async function ck2Search(q) {
  setNav('');
  if (requireLogin('search')) return;
  $app.innerHTML = ck2.page('Search: ' + q) + `<h3>People</h3><div id="ck2SP"></div><h3>Guides</h3><div id="ck2SS"><div class="card center muted">Searching…</div></div>`;
  ck2Find(q, document.getElementById('ck2SP'));
  try {
    const l = ck2.arr(await api('/api/square/get_square_list', { limit: 30, keywords: q })).filter((n) => JSON.stringify([n.title, n.content, n.describe]).toLowerCase().includes(q.toLowerCase()));
    document.getElementById('ck2SS').innerHTML = l.length ? `<div class="square-grid">${l.map((n) => squareCard(n)).join('')}</div>` : ck2.empty('No guide matches that yet.');
    if (typeof bindSquareCards === 'function') bindSquareCards(document.getElementById('ck2SS'));
  } catch (e) { document.getElementById('ck2SS').innerHTML = ck2.empty('Guide search is not available right now.'); }
}

/* ---------- routes handled here (app.js asks first) ---------- */
function ck2Route(hash) {
  ck2Shell();
  let m;
  if (hash.startsWith('#/notifications')) { ck2Notifications(); return true; }
  if (hash.startsWith('#/friends')) { ck2Friends(); return true; }
  if ((m = hash.match(/^#\/u\/([\w-]+)/))) { ck2User(m[1]); return true; }
  if (hash.startsWith('#/me')) { ck2Me(); return true; }
  if (hash.startsWith('#/saved')) { ck2Saved(); return true; }
  if ((m = hash.match(/^#\/trip\/([\w-]+)/))) { ck2Trip(m[1]); return true; }
  if (hash.startsWith('#/trips')) { ck2Trips(); return true; }
  if (hash.startsWith('#/footprints') || hash.startsWith('#/checkins')) { ck2Footprints(); return true; }
  if ((m = hash.match(/^#\/search\/(.+)/))) { ck2Search(decodeURIComponent(m[1])); return true; }
  return false;
}
