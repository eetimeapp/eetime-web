/* EETime Web — Phase 2 (Phase 1 + posting, comments, emoji reactions;
   composer photo uploads via backend STS → Aliyun OSS are wired but the
   /api/upload/sts backend endpoint is prepared, not yet deployed).
   Square upgrade: category chips, compact cards + detail view (#/square/<id>)
   with like / collect / follow toggles and read-only comments, "Load more"
   batches via the list endpoint's `ids` exclusion, tight photo collages.
   Talks to the real app API exactly the way the mobile app does:
   POST <base>/api/<controller>/<action>, params as a JSON string in the
   form field "data", login token in the "token" header.
   Envelope: {code:200, msg, data} success · 2001 error · 10086 token problem.
   See API-MAP.md for the grounded details. */
'use strict';

/* Web 2: the app's own domain first; the old address (still answering until 2027-04) is the fallback,
   in case the new one does not allow calls from a web page yet. Whichever answers is kept for the visit. */
const API_BASES = ['https://api.eetimeapp.com', 'https://ceshi.eetimeapppic.com'];
let API_BASE = (() => { try { return sessionStorage.getItem('eetime_api') || API_BASES[0]; } catch (e) { return API_BASES[0]; } })();
const APP_STORE_URL = 'https://apps.apple.com/app/id6468931634';
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.next.etime';   // Web 2: the real id of the Android app
const APP_SCHEME = 'com.chuangsheng.eetime://'; // best-effort; no dedicated scheme/universal link exists in the app yet (see API-MAP.md)

/* Google 登入設定 — Google Sign-In config.
   必須填入 Google Cloud Console 建立嘅「Web application」OAuth Client ID，
   先至可以用 Google 登入；留空時登入頁會顯示「尚未設定」提示，其他登入方式不受影響。
   Fill this with the "Web application" OAuth Client ID from Google Cloud Console.
   While empty, the login page shows a "not configured" note and email login still works. */
const GOOGLE_CLIENT_ID = '725577032841-va7962m43ppk28ert0boniagv6kbal75.apps.googleusercontent.com';

const store = {
  get token() { return localStorage.getItem('eetime_token') || ''; },
  set token(v) { v ? localStorage.setItem('eetime_token', v) : localStorage.removeItem('eetime_token'); },
  get user() { try { return JSON.parse(localStorage.getItem('eetime_user') || 'null'); } catch { return null; } },
  set user(v) { v ? localStorage.setItem('eetime_user', JSON.stringify(v)) : localStorage.removeItem('eetime_user'); },
};

async function api(path, params = {}, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (auth && store.token) headers['token'] = store.token;
  let res;
  const body = 'data=' + encodeURIComponent(JSON.stringify(params));
  const tries = [API_BASE].concat(API_BASES.filter((b) => b !== API_BASE));
  for (const base of tries) {
    try {
      res = await fetch(base + path, { method: 'POST', headers, body });
      if (base !== API_BASE) { API_BASE = base; try { sessionStorage.setItem('eetime_api', base); } catch (e) { } }
      break;
    } catch (e) { res = null; }
  }
  if (!res) throw new Error('Network error — could not reach the EETime server.');
  const json = await res.json().catch(() => null);
  if (!json || typeof json.code === 'undefined') throw new Error('Unexpected response from the server.');
  if (json.code === 10086) {
    const err = new Error(json.msg || 'Session expired — please log in again.');
    err.code = 10086;
    throw err;
  }
  if (json.code !== 200) {
    const err = new Error(json.msg || ('Request failed (code ' + json.code + ')'));
    err.code = json.code;
    throw err;
  }
  return json.data;
}

/* Shared success path for every login method (password + Google):
   store the token/user exactly the same way and enter the app. */
function finishLogin(data) {
  store.token = data.token;
  store.user = { id: data.id, nickname: data.nickname, avatar: data.avatar };
  renderUserBox();
  location.hash = '#/feed';
}

/* ---------- Google Sign-In (Google Identity Services) ---------- */
/* Decode a JWT payload client-side. This ONLY reads sub/email/name/picture out of
   Google's ID token. IMPORTANT: the mobile app stores the Google EMAIL as
   gmail_openid (Android LoginActivity sends openid = account.getEmail()), so the
   backend's third_login lookup key is the email, NOT the Google sub. The web
   version must send the email too, or app-registered accounts will not match. */
function decodeJwtPayload(jwt) {
  const part = String(jwt || '').split('.')[1];
  if (!part) return null;
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function handleGoogleCredential(response) {
  const errBox = document.getElementById('loginErr');
  const showErr = (msg) => { if (errBox) errBox.innerHTML = `<div class="error">${esc(msg)}</div>`; };
  let profile;
  try {
    profile = decodeJwtPayload(response && response.credential);
  } catch (e) { profile = null; }
  if (!profile || !profile.email) { showErr('Google 登入失敗：讀唔到 Google 帳號資料，請再試一次。'); return; }
  // The app registered gmail_openid = the Google email address, so send the email
  // as openid — this is also why the Google project used does not matter.
  try {
    const data = await api('/api/auth/third_login', {
      account_type: 'gmail',
      openid: profile.email,
    }, { auth: false });
    finishLogin(data);
  } catch (e) {
    if (e.code === 251018) {
      // Server: 尚未注册 — this Google account is not linked to an EETime account yet.
      showErr('呢個 Google 帳號仲未喺 EETime app 入面綁定。請先用電郵同密碼登入，或者喺 EETime app 入面綁定 Google 帳號之後再試。');
    } else {
      showErr(e.message);
    }
  }
}

function initGoogleLogin() {
  const area = document.getElementById('googleLoginArea');
  if (!area) return;
  if (!GOOGLE_CLIENT_ID) {
    area.innerHTML = `<p class="small muted center google-note">Google 登入尚未設定（管理員尚未設定）</p>`;
    return;
  }
  let tries = 0;
  const render = () => {
    if (window.google && google.accounts && google.accounts.id) {
      google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: handleGoogleCredential });
      google.accounts.id.renderButton(area, {
        type: 'standard', theme: 'outline', size: 'large',
        text: 'signin_with', shape: 'pill', width: 320,
      });
    } else if (tries++ < 50) {
      setTimeout(render, 100); // GSI script loads async — wait for it briefly.
    } else {
      area.innerHTML = `<p class="small muted center google-note">Google 登入暫時載入唔到，請重新整理頁面再試。</p>`;
    }
  };
  render();
}

/* ---------- helpers ---------- */
const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (t) => {
  const n = Number(t);
  if (!n) return '';
  const d = new Date((n < 1e12 ? n * 1000 : n));
  return d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};
/* Legacy posts (pre-2024) store media on http://www.eetimeapppic.com/uploads/… —
   that host no longer serves the files (404) and plain HTTP is blocked as mixed
   content on the HTTPS web version. The same files are live on the API host. */
const fixUrl = (u) => String(u || '')
  .replace(/^https?:\/\/www\.eetimeapppic\.com\//i, 'https://ceshi.eetimeapppic.com/')
  .replace(/^http:\/\/ceshi\.eetimeapppic\.com\//i, 'https://ceshi.eetimeapppic.com/');
function mediaHtml(images, single = false) {
  if (!images) return '';
  const urls = String(images).split(',').map((s) => fixUrl(s.trim())).filter(Boolean);
  if (!urls.length) return '';
  const items = urls.map((u) =>
    /\.(mp4|mov|m4v)(\?|$)/i.test(u)
      ? `<video src="${esc(u)}" controls preload="metadata" playsinline></video>`
      : `<img class="zoomable" src="${esc(u)}" alt="" loading="lazy">`
  ).join('');
  return `<div class="media${single ? ' single' : ''} mcount-${Math.min(urls.length, 5)}">${items}</div>`;   // Web 3: 1 big, or 1 big + 2 small, like the approved look
}
function placeHtml(loc) {
  if (!loc) return '';
  const name = loc.name || loc.title || loc.address || '';
  return name ? `<span class="place">📍 ${esc(name)}</span>` : '';
}
function myReactionImg(m) {
  const e = m.my_emoticon && m.my_emoticon.emoji;
  return (e && (e.image_text || e.gif_text)) || '';
}
function momentCard(m, { single = false } = {}) {
  const u = m.user || {};
  const loggedIn = !!store.token;
  const rImg = myReactionImg(m);
  return `<article class="card" data-post="${m.id}">
    <div class="post-head">
      ${u.avatar ? `<img src="${esc(fixUrl(u.avatar))}" alt="">` : ''}
      <div>
        ${loggedIn && u.id ? `<a class="name" href="#/u/${esc(u.id)}">${esc(u.nickname || 'EETime user')}</a>` : `<span class="name">${esc(u.nickname || 'EETime user')}</span>`}
        ${m.hobby_name ? `<span class="tag">${esc(m.hobby_name)}</span>` : ''}
        <div class="small muted">${typeof ck2 !== 'undefined' ? esc(ck2.ago(m.create_time)) : fmtTime(m.create_time)}</div>
      </div>
      ${typeof ck2CardExtra === 'function' ? ck2CardExtra(m) : ''}
    </div>
    ${placeHtml(m.locations)}
    <div class="post-text">${esc(m.describe || '')}</div>
    ${mediaHtml(m.images, single)}
    <div class="counts ck3-counts">
      <span class="reaction-display">${rImg ? `<img class="reaction-img" src="${esc(rImg)}" alt="">` : '<span class="ck3-like-dot">👍</span><span class="ck3-like-dot red">❤</span>'} <span class="reaction-count">${m.emoji_reactions_count ?? 0}</span></span>
      <span class="ck3-right"><span class="comment-count">${m.comment_count ?? 0}</span> comments · ${m.share_records_count ?? 0} shares</span>
    </div>
    ${loggedIn ? `<div class="post-actions ck3-actions">
      <button type="button" data-action="react"><svg viewBox="0 0 24 24"><path d="M7 10v11H3V10h4zm0 0l4-8a2.5 2.5 0 0 1 2.5 2.5V8h5.2a2 2 0 0 1 2 2.4l-1.6 8a2 2 0 0 1-2 1.6H7"/></svg>Like</button>
      <button type="button" data-action="toggle-comments"><svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4V5z"/></svg>Comment</button>
      <button type="button" data-ck3="share"><svg viewBox="0 0 24 24"><path d="M14 5l7 7-7 7v-4c-6 0-9 2-11 5 1-7 4-11 11-11V5z"/></svg>Share</button>
      <button type="button" data-ck3="save"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4V3z"/></svg>Save</button>
    </div>
    <div class="emoji-picker hidden"></div>
    <div class="comments-box hidden">
      <div class="comments-list"><p class="small muted">Loading comments…</p></div>
      <form class="comment-form">
        <input type="text" class="comment-input" placeholder="Write a comment…" maxlength="500" autocomplete="off">
        <button type="submit" class="small-btn">Post</button>
      </form>
      <div class="comment-err"></div>
    </div>` : ''}
  </article>`;
}

/* ---------- Phase 2: reactions + comments ---------- */
/* Verified against MomentsController source (see API-MAP.md §9):
   - React:  POST /api/moments/addEmojiReaction {target_type:'moment', target_id, emoji_id}
             (sending the same emoji again toggles it off server-side;
              returns {points, emoji_count, image_text, is_add})
   - Emoji list: POST /api/moments/get_emoji_list {} → [{id, image_text, gif_text, ...}]
   - Comment list: POST /api/moments/getCommentTree {moments_id, pid:0, limit}
             (NOTE: moments/comments_list is NOT a comment list — it is a moments
              list variant requiring type=wechat_moments|clock_in|find.)
   - Add comment: POST /api/moments/addComment {moments_id, content, pid?}
             (pid = reply target; content or images required) */
let emojiListCache = null;
async function loadEmojiList() {
  if (emojiListCache) return emojiListCache;
  const data = await api('/api/moments/get_emoji_list', {});
  emojiListCache = Array.isArray(data) ? data : (data.list || []);
  return emojiListCache;
}
function commentHtml(c, depth = 0) {
  const cu = c.user || {};
  const kids = Array.isArray(c.children) ? c.children : [];
  return `<div class="comment${depth ? ' comment-nested' : ''}">
    <div class="comment-main">
      ${cu.avatar ? `<img src="${esc(fixUrl(cu.avatar))}" alt="">` : ''}
      <div class="comment-body">
        <span class="name">${esc(cu.nickname || 'EETime user')}</span>
        ${c.to_user && c.to_user.nickname ? `<span class="small muted"> → ${esc(c.to_user.nickname)}</span>` : ''}
        <div class="comment-text">${esc(c.content || '')}</div>
        ${c.images ? mediaHtml(c.images) : ''}
        <div class="small muted">${esc(c.create_time_text || fmtTime(c.create_time))}${(c.emoji_reactions_count ?? 0) ? ` · 💛 ${c.emoji_reactions_count}` : ''}
          <button type="button" class="link-btn" data-action="reply" data-cid="${c.id}" data-cname="${esc(cu.nickname || '')}">Reply</button>${typeof ck2CommentAct === 'function' ? ck2CommentAct(c) : ''}
        </div>
      </div>
    </div>
    ${depth < 3 ? kids.map((k) => commentHtml(k, depth + 1)).join('') : ''}
  </div>`;
}
async function loadComments(card, momentsId) {
  const listBox = card.querySelector('.comments-list');
  try {
    const data = await api('/api/moments/getCommentTree', { moments_id: Number(momentsId), pid: 0, limit: 20 });
    const list = Array.isArray(data) ? data : (data.list || []);
    listBox.innerHTML = list.length ? list.map((c) => commentHtml(c)).join('') : `<p class="small muted">No comments yet — be the first.</p>`;
    bindCommentButtons(card, momentsId);
  } catch (e) {
    listBox.innerHTML = `<p class="small muted">Couldn't load comments: ${esc(e.message)}</p>`;
  }
}
function bindCommentButtons(card, momentsId) {
  if (typeof ck2BindComments === 'function') ck2BindComments(card, momentsId);   // Web 2: delete my own comment
  card.querySelectorAll('[data-action="reply"]').forEach((btn) => {
    btn.onclick = () => {
      const form = card.querySelector('.comment-form');
      form.dataset.pid = btn.dataset.cid;
      const input = form.querySelector('.comment-input');
      input.placeholder = 'Reply to ' + (btn.dataset.cname || '…') + ' (clear field & reselect to cancel)';
      input.focus();
    };
  });
}
function bindPostInteractions(root) {
  if (typeof ck2BindCard === 'function') ck2BindCard(root);   // Web 2: the ⋯ menu (copy link / save / delete)
  root.querySelectorAll('article[data-post]').forEach((card) => {
    const momentsId = card.dataset.post;
    const reactBtn = card.querySelector('[data-action="react"]');
    const toggleBtn = card.querySelector('[data-action="toggle-comments"]');
    if (toggleBtn) {
      toggleBtn.onclick = () => {
        const box = card.querySelector('.comments-box');
        const opening = box.classList.contains('hidden');
        box.classList.toggle('hidden');
        if (opening) loadComments(card, momentsId);
      };
    }
    if (reactBtn) {
      reactBtn.onclick = async () => {
        const picker = card.querySelector('.emoji-picker');
        if (!picker.classList.contains('hidden')) { picker.classList.add('hidden'); return; }
        picker.innerHTML = `<span class="small muted">Loading…</span>`;
        picker.classList.remove('hidden');
        try {
          const emojis = await loadEmojiList();
          if (!emojis.length) { picker.innerHTML = `<span class="small muted">No reactions available.</span>`; return; }
          picker.innerHTML = emojis.map((e) => {
            const img = e.image_text || e.gif_text || '';
            return `<button type="button" class="emoji-btn" data-emoji="${e.id}" title="${esc(e.name || '')}">${img ? `<img src="${esc(img)}" alt="${esc(e.name || 'emoji')}">` : '💛'}</button>`;
          }).join('');
          picker.querySelectorAll('[data-emoji]').forEach((b) => {
            b.onclick = async () => {
              b.disabled = true;
              try {
                const r = await api('/api/moments/addEmojiReaction', {
                  target_type: 'moment', target_id: Number(momentsId), emoji_id: Number(b.dataset.emoji),
                });
                card.querySelector('.reaction-count').textContent = r.emoji_count ?? 0;
                const disp = card.querySelector('.reaction-display');
                if (r.is_add && r.image_text) {
                  disp.innerHTML = `<img class="reaction-img" src="${esc(r.image_text)}" alt=""> <span class="reaction-count">${r.emoji_count ?? 0}</span>`;
                } else if (!r.is_add) {
                  disp.innerHTML = `💛 <span class="reaction-count">${r.emoji_count ?? 0}</span>`;
                }
                picker.classList.add('hidden');
              } catch (e) { showError(e); }
            };
          });
        } catch (e) {
          picker.innerHTML = `<span class="small muted">Couldn't load reactions: ${esc(e.message)}</span>`;
        }
      };
    }
    const form = card.querySelector('.comment-form');
    if (form) {
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const input = form.querySelector('.comment-input');
        const errBox = card.querySelector('.comment-err');
        const content = input.value.trim();
        if (!content) return;
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const params = { moments_id: Number(momentsId), content };
          if (form.dataset.pid) params.pid = Number(form.dataset.pid);
          await api('/api/moments/addComment', params);
          input.value = '';
          delete form.dataset.pid;
          input.placeholder = 'Write a comment…';
          errBox.innerHTML = '';
          const cc = card.querySelector('.comment-count');
          if (cc) cc.textContent = (parseInt(cc.textContent, 10) || 0) + 1;
          loadComments(card, momentsId);
        } catch (e) {
          errBox.innerHTML = `<div class="error">${esc(e.message)}</div>`;
        } finally { btn.disabled = false; }
      };
    }
  });
}
function requireLogin(viewName) {
  if (store.token) return false;
  $app.innerHTML = `<div class="card center">
    <h2>Log in to see your ${esc(viewName)}</h2>
    <p class="muted">The web version uses the same account and data as the EETime app.</p>
    <a class="btn" href="#/login">Log in</a>
  </div>`;
  return true;
}
function showError(e) {
  if (e.code === 10086) { store.token = ''; store.user = null; renderUserBox(); location.hash = '#/login'; return; }
  $app.innerHTML = `<div class="error">${esc(e.message)}</div>` + $app.innerHTML;
}
function setNav(name) {
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));   // Web 2: top bar, left menu and phone tabs together
}
function renderUserBox() {
  const box = document.getElementById('userbox');
  const u = store.user;
  if (store.token && u) {
    box.innerHTML = `<a class="ck4-user" href="#/me">${u.avatar ? `<img src="${esc(fixUrl(u.avatar))}" alt="">` : ''}<span>${esc(u.nickname || '')}</span></a>
      <button class="ghost" id="logoutBtn" title="Log out">Log out</button>`;   // Web 4: photo + name open the profile
    document.getElementById('logoutBtn').onclick = () => { store.token = ''; store.user = null; renderUserBox(); location.hash = '#/login'; };
  } else {
    box.innerHTML = `<a class="btn" href="#/login">Log in</a>`;
  }
  if (typeof ck2Shell === 'function') ck2Shell();   // Web 2: menu and side column follow the login state
}

/* ---------- views ---------- */
/* Login form markup + binding, shared by the login page and the guest
   landing page's hero card (same ids — only one instance exists per page). */
function loginFormHtml() {
  return `<form class="login" id="loginForm">
    <h2>Welcome to EETime</h2>
    <p class="muted small">Log in with the same email and password as the app.</p>
    <div id="loginErr"></div>
    <label>Email</label>
    <input type="email" id="li_email" required autocomplete="username">
    <label>Password</label>
    <input type="password" id="li_pw" required autocomplete="current-password">
    <p><button type="submit" id="li_btn" style="width:100%">Log in</button></p>
    <div class="divider"><span>或</span></div>
    <div id="googleLoginArea"></div>
    <p class="small muted">Phone-number and Apple sign-in exist in the app API but are not wired in this prototype.</p>
  </form>`;
}
function bindLoginForm() {
  document.getElementById('loginForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = document.getElementById('li_btn');
    btn.disabled = true; btn.textContent = 'Logging in…';
    try {
      const data = await api('/api/auth/login', {
        account_type: 'email',
        email: document.getElementById('li_email').value.trim(),
        password: document.getElementById('li_pw').value,
      }, { auth: false });
      finishLogin(data);
    } catch (e) {
      document.getElementById('loginErr').innerHTML = `<div class="error">${esc(e.message)}</div>`;
      btn.disabled = false; btn.textContent = 'Log in';
    }
  };
  initGoogleLogin();
}

async function viewLogin() {
  setNav('');
  if (store.token) { location.hash = '#/feed'; return; }
  $app.innerHTML = `<div class="card login-card">${loginFormHtml()}</div>`;
  bindLoginForm();
}

/* ---------- Guest landing (not logged in) ----------
   Design follows the approved artifact "EETime 網頁版：首次訪客介紹頁設計":
   light-blue page, white rounded cards, navy headings, bright blue actions,
   blue gradient CTA panels. The hero right column carries a CSS phone
   mockup (chat bubbles + a sample check-in card) above the real login card,
   so guests can sign in right there.
   Sample/example copy is global / US-first only (standing rule).
   Honest note: the feed API needs a login token, so there is no fake public
   feed — "Browse the feed" points guests to the login card, and the one
   genuinely public surface (a shared post) is linked as an example. */
/* The company's own 3D icons, as published on the Wix homepage
   (static.wixstatic.com) — all URLs curl-verified 200 image/png. */
const WIX3D = 'https://static.wixstatic.com/media/48a55e_';
const WIX3D_Q = '~mv2.png/v1/fill/w_250,h_250,al_c,q_85,usm_0.66_1.00_0.01,enc_avif,quality_auto/';
const ICON3D = {
  globe: WIX3D + '7463710de40c4d85823720c1329e9308' + WIX3D_Q + '3d_globe.png',
  target: WIX3D + '19f9a5e8804d4aad88539d9d414e9d27' + WIX3D_Q + '3d_target.png',
  scroll: WIX3D + '5ad5682f5da34a6ba22a81da81d6449a' + WIX3D_Q + '3d_scroll.png',
  coins: WIX3D + '4241418a2a394332bd10cdf24592f965' + WIX3D_Q + '3d_coins.png',
  friends: WIX3D + '61bcae8e5bf4443e9fa85f29ac089c4c' + WIX3D_Q + '3d_friends.png',
  gift: WIX3D + 'b0f2bcd8fed548ab9181ad08d079edb0' + WIX3D_Q + '3d_gift.png',
  shop: WIX3D + '1dccf84262d74f5ba0683c0801271d15' + WIX3D_Q + '3d_shop.png',
};
const icon3dImg = (src, alt, cls) => `<img class="${cls}" src="${src}" alt="${alt}" loading="lazy" onerror="this.style.display='none'">`;

function featureCardsHtml() {
  const items = [
    [ICON3D.target, 'Target icon', 'Check in, anywhere', 'Check in at real places — restaurants, parks, cities — and tell the world what it was like.'],
    [ICON3D.scroll, 'Scroll icon', 'Share journeys &amp; tips', 'Turn a day out, a trip or a great find into a post or journey others can follow.'],
    [ICON3D.friends, 'Friends icon', 'Chat privately', 'Message friends one-to-one, plan meetups and share finds — without a public feed.'],
    [ICON3D.coins, 'Coins icon', 'Earn points &amp; levels', 'Every check-in, journey and tip earns points. Level up as you explore more.'],
  ];
  return `<div class="feat-grid">${items.map(([icon, alt, t, d], i) => `
    <div class="card feat-card">
      <div class="feat-visual">${icon3dImg(icon, alt, 'feat-icon')}<span class="feat-num">${i + 1}</span></div>
      <div><strong>${t}</strong><p class="muted">${d}</p></div></div>`).join('')}
  </div>`;
}

/* Hero phone mockup — pure HTML/CSS, modelled on the artifact: a chat
   thread ending in a sample check-in card (New York per the standing
   global / US-first sample-copy rule). Decorative only. */
function phoneMockHtml() {
  return `
    <div class="phone-mock" aria-hidden="true">
      <div class="phone-notch"></div>
      <div class="phone-head">Chat · Lv.1 Acquaintance</div>
      <div class="bubble bubble-in">Lunch at the food market?</div>
      <div class="bubble bubble-out">Yes! Check-in time</div>
      <div class="phone-checkin">
        <strong>Check-in · New York</strong>
        <p>Street food, 3 friends, 1 great evening.</p>
        <span class="blue">+ points earned</span>
      </div>
    </div>`;
}

/* Community examples — SAMPLE design cards only (honestly labelled as
   examples): stock photos from Unsplash (URLs curl-verified 200
   image/jpeg), no real EETime users, names, avatars or in-app photos. */
const SAMPLE_PHOTOS = {
  santorini: 'https://images.unsplash.com/photo-1613395877344-13d4a8e0d49e?q=80&w=800&auto=format&fit=crop',
  food: 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?q=80&w=800&auto=format&fit=crop',
  coffee: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?q=80&w=800&auto=format&fit=crop',
};
function communityHtml() {
  const cards = [
    [SAMPLE_PHOTOS.santorini, 'Santorini, Greece — blue domes above the sea', 'A weekend in Santorini', 'Journey · Santorini, Greece', '128 likes · 24 comments'],
    [SAMPLE_PHOTOS.food, 'Street food being grilled at a food market', 'New York food tour', 'Food tour · New York', '96 likes · 18 comments'],
    [SAMPLE_PHOTOS.coffee, 'A cup of coffee on a café table', 'My everyday coffee spot', 'Check-in · London', '57 likes · 9 comments'],
  ];
  return `
  <section class="landing-section">
    <h2>See what people are sharing</h2>
    <p class="muted center-sub">Real-life moments, journeys and useful finds — recorded on EETime every day.</p>
    <div class="comm-grid">${cards.map(([src, alt, t, place, counts]) => `
      <div class="card comm-card">
        <img class="comm-photo" src="${src}" alt="${alt}" loading="lazy" onerror="this.style.display='none'">
        <div class="comm-body"><strong>${t}</strong>
          <p class="muted small">${place}</p>
          <div class="counts"><span>${counts}</span></div>
        </div>
      </div>`).join('')}
    </div>
    <p class="small muted center-sub" style="margin-top:12px">Examples shown for illustration — sample photos from Unsplash.</p>
  </section>`;
}
function guestHomeHtml() {
  return `
  <section class="hero">
    <img class="hero-globe" src="${ICON3D.globe}" alt="" aria-hidden="true" loading="lazy" onerror="this.style.display='none'">
    <div class="hero-text">
      <span class="pill-label">Check-ins · Journeys · Chat · Rewards</span>
      <h1>Record real life. Share what matters. <span class="blue">Earn rewards.</span></h1>
      <p class="hero-body">EETime is a global platform for real-life check-ins, journeys and
        useful everyday knowledge, with private chat built in. Log in with your app
        account to browse, post and chat — everything is free.</p>
      <div class="hero-ctas">
        <button class="btn open-app-btn" type="button">Open in EETime app →</button>
        <a class="btn ghost" href="#guestLoginCard">Browse the feed</a>
      </div>
      <p class="small muted">Free on App Store and Google Play. The web version uses your app account.
        New here? See <a href="#/p/305">a real shared post</a> — no account needed.</p>
      <div class="sample-card">
        <div class="small muted">See a real check-in</div>
        <strong>Check-in · New York</strong>
        <p class="muted">Street food, 3 friends, 1 great evening. <span class="blue">+ points earned</span></p>
      </div>
    </div>
    <div class="hero-side">
      ${phoneMockHtml()}
      <div class="card login-card" id="guestLoginCard">${loginFormHtml()}</div>
    </div>
  </section>

  <section class="landing-section">
    <h2>What you can do on EETime</h2>
    <p class="muted center-sub">Four things, one app: record, share, chat and earn.</p>
    ${featureCardsHtml()}
  </section>

  <section class="landing-section">
    <p class="pill-label">How it works</p>
    <h2>From a real moment to a reward</h2>
    <div class="steps">
      <div class="card step-card"><span class="feat-num">1</span><strong>Check in</strong>
        <p class="muted">Check in at a place — a restaurant, a park, a city — and tell us what it was like.</p></div>
      <div class="card step-card"><span class="feat-num">2</span><strong>Share it</strong>
        <p class="muted">Your check-in becomes a post, a journey or a tip others can find and save.</p></div>
      <div class="card step-card"><span class="feat-num">3</span><strong>Earn rewards</strong>
        <p class="muted">Check-ins, journeys and tips earn points and levels. The more real you are, the more you earn.</p></div>
    </div>
    <div class="banner-blue">
      <div class="grow"><strong>Explore EETime now</strong><br><span class="small">Start browsing — log in free with your app account.</span></div>
      <button class="btn btn-white open-app-btn" type="button">Open in EETime app</button>
      <a class="btn btn-outline-w" href="#guestLoginCard">Browse the feed →</a>
    </div>
  </section>

  <section class="landing-section card uwayy-card">
    <h2>From discovery to shopping — with Uwayy</h2>
    <p class="muted">Together with Uwayy, our global commerce platform, the things you discover
      in real life — in New York, London and everywhere — can turn into shopping, too.</p>
    <p><a class="btn ghost" href="https://www.uwayy.com" target="_blank" rel="noopener">Visit Uwayy</a></p>
  </section>

  ${communityHtml()}

  <section class="landing-section">
    <h2>Frequently asked questions</h2>
    <div class="card faq-card">
      <p><strong>Do I need an account to browse?</strong><br>
      <span class="muted">Shared posts are free to open with no account. To browse the full feed, post, comment or chat, log in with your EETime app account — the web version uses the same account.</span></p>
      <p><strong>Can I use EETime on the web without the app?</strong><br>
      <span class="muted">Yes — once you have an app account, you can read the feed, tips and journeys right here on the web.</span></p>
      <p><strong>What is the difference between EETime and Uwayy?</strong><br>
      <span class="muted">EETime is a global app for real-life check-ins and journeys, while Uwayy is our shopping platform for the things you discover along the way.</span></p>
    </div>
  </section>

  <section class="cta-gradient">
    <img class="cta-globe" src="${ICON3D.globe}" alt="" aria-hidden="true" loading="lazy" onerror="this.style.display='none'">
    <h2>Ready to record your next moment?</h2>
    <p>Join EETime — check in, share, chat and earn, all in one place.</p>
    <p>
      <button class="btn btn-white open-app-btn" type="button">Open in EETime app</button>
      <a class="btn btn-outline-w" href="${APP_STORE_URL}" target="_blank" rel="noopener">Download on the App Store</a>
      <a class="btn btn-outline-w" href="${PLAY_URL}" target="_blank" rel="noopener">Get it on Google Play</a>
    </p>
    <p class="small">Free to download. The web version uses your app account.</p>
  </section>`;
}
function bindOpenAppButtons(root, shareId) {
  root.querySelectorAll('.open-app-btn').forEach((b) => {
    b.onclick = () => {
      const start = Date.now();
      window.location.href = APP_SCHEME + (shareId ? 'share?id=' + encodeURIComponent(shareId) : '');
      setTimeout(() => { if (Date.now() - start < 2500 && !document.hidden) window.open(APP_STORE_URL, '_blank'); }, 1200);
    };
  });
}
async function viewGuestHome() {
  setNav('');
  $app.classList.add('layout-wide');
  document.title = 'EETime — Record real life. Share what matters. Earn rewards.';
  $app.innerHTML = guestHomeHtml();
  bindLoginForm();
  bindOpenAppButtons($app);
}

/* ---------- Post composer (text + photos) ----------
   Text: POST /api/moments/pub_moments (verified in MomentsController):
   required: describe, visibility (1 public · 2 friends only · 5 only me;
   3/4 need visibility_ids so they are not offered here).
   Photos: the backend has no HTTP upload endpoint — the app uploads straight
   to Aliyun OSS with long-term keys embedded in the client, which a web page
   must never do. Instead the composer requests short-lived STS credentials
   from the backend (POST /api/upload/sts → support\AliOss::create_sts;
   backend change prepared, see ~/workspace/eetime-backend/DEPLOY-UPLOAD.md)
   and uploads each photo directly to OSS with the official browser SDK,
   mirroring the app's object keys (iOS: NewEETime/IOS/<uuid>.<ext>,
   Android root: NewEETime/; web: <key_prefix from STS> = NewEETime/Web/user_<id>/).
   Public URL = host + '/' + objectKey, the same way the app builds it.
   Uploaded URLs are submitted in picker order as `images` (CSV) together with
   `images_sort` — an identity permutation ("0,1,2,…"), which is exactly the
   per-item display-position format Moments::applyMediaSort expects.
   If the STS endpoint is unreachable (not deployed yet) or the SDK failed to
   load, photo picking shows a notice and text-only posting works as before. */
const COMPOSER_MAX_PHOTOS = 9;
let composerPhotos = []; // {id, file, preview, status: pending|uploading|done|error, progress 0..1, url}
let composerSts = null;        // last STS response from /api/upload/sts
let composerStsPromise = null; // in-flight STS request (dedupes parallel uploads)
let composerOssClient = null;  // aliyun-oss SDK client built from composerSts

function photoUuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
function photoExt(file) {
  const fromName = (file.name || '').split('.').pop();
  if (fromName && fromName.length <= 5 && !fromName.includes('/')) return fromName.toLowerCase();
  const byType = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/bmp': 'bmp' };
  return byType[file.type] || 'jpg';
}

async function fetchComposerSts(force = false) {
  if (!force && composerSts) return composerSts;
  if (!composerStsPromise) {
    composerStsPromise = api('/api/upload/sts', {})
      .then((s) => { composerSts = s; composerStsPromise = null; return s; })
      .catch((e) => { composerStsPromise = null; throw e; });
  }
  return composerStsPromise;
}

async function getComposerOssClient() {
  if (typeof window.OSS === 'undefined') {
    throw new Error('Photo upload is unavailable right now (upload library failed to load). You can still post text.');
  }
  const sts = await fetchComposerSts();
  if (!composerOssClient) {
    composerOssClient = new window.OSS({
      region: sts.region,
      bucket: sts.bucket,
      accessKeyId: sts.access_key_id,
      accessKeySecret: sts.access_key_secret,
      stsToken: sts.security_token,
      secure: true,
      refreshSTSTokenInterval: 5 * 60 * 1000,
      refreshSTSToken: async () => {
        const s = await fetchComposerSts(true);
        return { accessKeyId: s.access_key_id, accessKeySecret: s.access_key_secret, stsToken: s.security_token };
      },
    });
  }
  return { client: composerOssClient, sts };
}

function renderComposerPhotos() {
  const strip = document.getElementById('composerPhotos');
  if (!strip) return;
  strip.innerHTML = composerPhotos.map((p) => `
    <div class="photo-thumb ${p.status === 'error' ? 'is-error' : ''}">
      <img src="${p.preview}" alt="">
      ${p.status === 'uploading' || p.status === 'pending'
        ? `<div class="photo-progress"><i style="width:${Math.round((p.progress || 0) * 100)}%"></i></div>`
        : ''}
      ${p.status === 'error' ? `<div class="photo-failed">Failed</div>` : ''}
      <button type="button" class="photo-remove" data-remove-photo="${p.id}" title="Remove photo">✕</button>
    </div>`).join('');
  strip.querySelectorAll('[data-remove-photo]').forEach((b) => {
    b.onclick = () => removeComposerPhoto(b.getAttribute('data-remove-photo'));
  });
  updateComposerPostBtn();
}

function updateComposerPostBtn() {
  const btn = document.getElementById('composerBtn');
  if (!btn || btn.dataset.posting === '1') return;
  const busy = composerPhotos.some((p) => p.status === 'pending' || p.status === 'uploading');
  btn.disabled = busy;
  btn.textContent = busy ? 'Uploading photos…' : 'Post';
}

function removeComposerPhoto(id) {
  const i = composerPhotos.findIndex((p) => p.id === id);
  if (i < 0) return;
  URL.revokeObjectURL(composerPhotos[i].preview);
  composerPhotos.splice(i, 1); // an in-flight upload for it finishes server-side but is ignored
  renderComposerPhotos();
}

async function uploadComposerPhoto(item) {
  try {
    const { client, sts } = await getComposerOssClient();
    const key = sts.key_prefix + photoUuid() + '.' + photoExt(item.file);
    item.status = 'uploading';
    renderComposerPhotos();
    await client.multipartUpload(key, item.file, {
      mime: item.file.type || 'image/jpeg',
      progress: (p) => {
        item.progress = p;
        if (composerPhotos.includes(item)) renderComposerPhotos();
      },
    });
    item.url = sts.host + '/' + key;
    item.status = 'done';
    item.progress = 1;
  } catch (e) {
    item.status = 'error';
    item.error = e;
    const msg = document.getElementById('composerPhotoMsg');
    if (msg) msg.innerHTML = `<div class="error">Photo upload isn't available right now — you can remove the photo and post text instead.</div>`;
  }
  if (composerPhotos.includes(item)) renderComposerPhotos();
  updateComposerPostBtn();
}

function composerHtml() {
  /* Web 3 (the look Nicky sent on 2026-12-15): photo + "what's happening" on top, tool chips and Post under it */
  const u = store.user || {};
  return `<form class="card composer ck3-composer" id="composerForm">
    <div class="ck3-ctop">
      ${u.avatar ? `<img class="ck3-cav" src="${esc(fixUrl(u.avatar))}" alt="">` : `<span class="ck3-cav"></span>`}
      <textarea id="composerText" rows="1" placeholder="What's happening in your travel life?" maxlength="2000"></textarea>
    </div>
    <div id="composerPhotos" class="photo-strip"></div>
    <div id="composerPhotoMsg"></div>
    <div id="composerErr"></div>
    <div class="composer-row ck3-crow">
      <button type="button" class="ck3-tool" id="composerPhotoBtn"><span>🖼️</span> Photo</button>
      <button type="button" class="ck3-tool ck4-appbtn" data-say="Making a trip"><span>🧳</span> Create Trip</button>
      <button type="button" class="ck3-tool" id="ck3CheckinBtn"><span>📍</span> Check-in</button>
      <button type="button" class="ck3-tool ck4-appbtn" data-say="Polls"><span>📊</span> Poll</button>
      <select id="composerVisibility" class="ck3-tool" aria-label="Who can see this">
        <option value="1">🌍 Public</option>
        <option value="2">👥 Friends only</option>
        <option value="5">🔒 Only me</option>
      </select>
      <input type="file" id="composerPhotoInput" accept="image/*" multiple hidden>
      <button type="submit" id="composerBtn">Post</button>
    </div>
  </form>`;
}
function bindComposer() {
  const form = document.getElementById('composerForm');
  const ck3T = document.getElementById('composerText');   // Web 3: the box grows with the words
  if (ck3T) ck3T.addEventListener('input', () => { ck3T.style.height = 'auto'; ck3T.style.height = Math.min(220, ck3T.scrollHeight) + 'px'; });
  form.querySelectorAll('.ck4-appbtn').forEach((b) => b.onclick = () => { if (typeof ck2 !== 'undefined') ck2.toast(b.dataset.say + ' — open the EETime app for this (coming to web later)'); });
  const ck3C = document.getElementById('ck3CheckinBtn');
  if (ck3C) ck3C.onclick = () => { if (typeof ck2 !== 'undefined') ck2.toast('Check-ins use your phone\'s location — open the EETime app'); };
  if (!form) return;
  // Fresh composer instance: drop any state left over from a previous render.
  composerPhotos.forEach((p) => URL.revokeObjectURL(p.preview));
  composerPhotos = [];
  renderComposerPhotos();

  const photoBtn = document.getElementById('composerPhotoBtn');
  const photoInput = document.getElementById('composerPhotoInput');
  photoBtn.onclick = () => photoInput.click();
  photoInput.onchange = () => {
    const msg = document.getElementById('composerPhotoMsg');
    const files = Array.from(photoInput.files || []).filter((f) => (f.type || '').startsWith('image/'));
    photoInput.value = '';
    if (!files.length) return;
    if (typeof window.OSS === 'undefined') {
      msg.innerHTML = `<div class="error">Photo upload isn't available right now — you can still post text.</div>`;
      return;
    }
    const room = COMPOSER_MAX_PHOTOS - composerPhotos.length;
    if (room <= 0) {
      msg.innerHTML = `<div class="error">You can add up to ${COMPOSER_MAX_PHOTOS} photos.</div>`;
      return;
    }
    files.slice(0, room).forEach((file) => {
      const item = {
        id: photoUuid(), file, preview: URL.createObjectURL(file),
        status: 'pending', progress: 0, url: '',
      };
      composerPhotos.push(item);
      uploadComposerPhoto(item);
    });
    renderComposerPhotos();
  };

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const errBox = document.getElementById('composerErr');
    const text = document.getElementById('composerText').value.trim();
    const done = composerPhotos.filter((p) => p.status === 'done' && p.url);
    const failed = composerPhotos.filter((p) => p.status === 'error');
    if (!text && !done.length) {
      errBox.innerHTML = `<div class="error">${failed.length ? 'Those photos failed to upload — remove them or write something to post.' : 'Write something or add a photo first.'}</div>`;
      return;
    }
    const btn = document.getElementById('composerBtn');
    btn.dataset.posting = '1';
    btn.disabled = true; btn.textContent = 'Posting…';
    try {
      const urls = done.map((p) => p.url); // picker order is preserved in composerPhotos
      const data = await api('/api/moments/pub_moments', {
        describe: text,
        visibility: Number(document.getElementById('composerVisibility').value),
        images: urls.join(','),
        images_sort: urls.map((_, i) => i).join(','),
      });
      composerPhotos.forEach((p) => URL.revokeObjectURL(p.preview));
      composerPhotos = [];
      feedPage = 1;
      await viewFeed();
      const note = document.createElement('div');
      note.className = 'notice center';
      note.textContent = data && data.points ? `Posted! +${data.points} points 🎉` : 'Posted! 🎉';
      $app.prepend(note);
    } catch (e) {
      errBox.innerHTML = `<div class="error">${esc(e.message)}</div>`;
      btn.disabled = false; btn.textContent = 'Post';
      delete btn.dataset.posting;
    }
  };
}

let feedPage = 1;
async function viewFeed() {
  setNav('feed');
  if (requireLogin('feed')) return;
  $app.innerHTML = `<div class="card center muted">Loading your feed…</div>`;
  try {
    /* The app's main feed uses comments_list?type=wechat_moments (newest first,
       friends' posts included) — moments_check has no ordering and a narrower
       visibility set, which made the web feed differ from the app. */
    const data = await api('/api/moments/comments_list', { type: 'wechat_moments', page: feedPage, limit: 10 });
    const list = data.list || [];
    $app.innerHTML =
      (feedPage === 1 ? composerHtml() : '') +
      (list.length ? list.map((m) => momentCard(m)).join('') : `<div class="card center muted">No posts yet.</div>`) +
      `<div class="pager">
         ${feedPage > 1 ? `<button class="ghost" id="pgPrev">← Newer</button>` : ''}
         <span class="muted small"> Page ${feedPage} · ${data.total ?? ''} posts </span>
         <button class="ghost" id="pgNext">Older →</button>
       </div>`;
    bindComposer();
    bindPostInteractions($app);
    const prev = document.getElementById('pgPrev'), next = document.getElementById('pgNext');
    if (prev) prev.onclick = () => { feedPage--; viewFeed(); };
    if (next) next.onclick = () => { feedPage++; viewFeed(); };
  } catch (e) { showError(e); }
}

/* ---------- Square ----------
   Verified against SquareController source (see API-MAP.md §4 + §10):
   - Categories: POST /api/square/get_square_category {} → bare array of
     SquareClass rows (id + appended name_text, locale-aware; fall back to
     name_en / name). Chips filter the list via class_id.
   - List: POST /api/square/get_square_list {limit, class_id?, ids?} → bare
     array in RANDOM order, no page param. "Load more" passes the ids already
     shown in `ids` (the server excludes them) and appends the next batch;
     the shown-ids reset whenever the category changes.
   - Detail: POST /api/square/get_square_notes_detail {notes_id} — the param
     is notes_id, not id; the endpoint is token-optional (in $noTokenExcept),
     with a token it also returns isFollowed / isCollected / isLiked.
   - Like:    POST /api/square/like_notes {notes_id} — toggle; returns
     {points} only (no new count), so counts are updated locally.
   - Collect: POST /api/square/collect_notes {notes_id} — toggle; returns the
     collection class only, counts updated locally.
   - Follow:  POST /api/square/follow_user {user_id} — toggle; empty success.
   - Comments (read-only here): POST /api/square/getCommentTree
     {moments_id: <note id>, pid: 0, limit} → bare array of Square comments
     (user / to_user / children) — Square's own tree, token required. */
const SQUARE_BATCH = 15;
let squareClassId = 0;   // 0 = All categories
let squareFeed = 'hot';  // hot | new | pick | event - as in the app
let squareShownIds = []; // note ids currently on screen (sent back as `ids`)
let squareCatsCache = null;

function squareCatNames(n) {
  const cats = Array.isArray(n.category) ? n.category : (n.category ? [n.category] : []);
  return cats.map((c) => c.name_text || c.name_en || c.name || '').filter(Boolean);
}
function squareCoverHtml(n) {
  const urls = String(n.images || '').split(',').map((s) => fixUrl(s.trim())).filter(Boolean);
  if (!urls.length) return '';
  const u = urls[0];
  return /\.(mp4|mov|m4v)(\?|$)/i.test(u)
    ? `<video class="sq-cover" src="${esc(u)}" preload="metadata" muted playsinline></video>`
    : `<img class="sq-cover" src="${esc(u)}" alt="" loading="lazy">`;
}
function squareCard(n) {
  const s = n.sender || {};
  return `<article class="card sq-card" data-sq="${n.id}" tabindex="0" role="link" aria-label="Open guide">
    ${squareCoverHtml(n)}
    <div class="post-text clamp2">${esc(n.describe || '')}</div>
    <div class="post-head sq-head">
      ${s.avatar ? `<img src="${esc(fixUrl(s.avatar))}" alt="">` : ''}
      <div>
        <span class="name">${esc(s.nickname || 'EETime user')}</span>
        ${squareCatNames(n).map((c) => `<span class="tag">${esc(c)}</span>`).join('')}
        <div class="small muted">${fmtTime(n.create_time)}</div>
      </div>
    </div>
    <div class="counts"><span>❤️ ${n.like_count ?? 0}</span><span>💬 ${n.comments_count ?? 0}</span><span>⭐ ${n.collection_count ?? 0}</span></div>
  </article>`;
}
function bindSquareCards(root) {
  root.querySelectorAll('[data-sq]').forEach((el) => {
    if (el.dataset.bound) return; // Load-more appends re-scan the list — bind once
    el.dataset.bound = '1';
    const go = () => { location.hash = '#/square/' + el.dataset.sq; };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
}
async function loadSquareCats() {
  if (squareCatsCache) return squareCatsCache;
  const data = await api('/api/square/get_square_category', {});
  squareCatsCache = Array.isArray(data) ? data : (data.list || []);
  return squareCatsCache;
}
async function fetchSquareBatch() {
  const params = { limit: SQUARE_BATCH };
  if (squareClassId > 0) params.class_id = squareClassId;
  else params.ck780_feed = squareFeed;   // the same lists the app shows: hot | new | pick | event
  // Nicky 2026-12-15 (only his own posts kept coming back): the app sends the ids already shown as ONE comma-joined
  // text; the web sent a list, which the server did not take as "skip these", so the same posts came again and again.
  if (squareShownIds.length) params.ids = squareShownIds.join(',');
  const data = await api('/api/square/get_square_list', params);
  return Array.isArray(data) ? data : (data.list || []);
}
async function viewSquare() {
  setNav('square');
  if (requireLogin('guides')) return;
  squareShownIds = []; // fresh batch (also resets the per-category exclusion list)
  const feeds = [['hot', '🔥 Hot'], ['new', '🆕 New'], ['pick', '⭐ Picks'], ['event', '🎉 Events']];
  $app.innerHTML = `<div class="chips" id="sqFeeds">${feeds.map((f) => `<button type="button" class="chip${squareClassId === 0 && squareFeed === f[0] ? ' active' : ''}" data-feed="${f[0]}">${f[1]}</button>`).join('')}</div>
    <div class="chips" id="sqChips"><span class="small muted">Loading categories…</span></div>
    <div id="sqList"><div class="card center muted">Loading guides…</div></div>
    <div class="loadmore hidden" id="sqMoreWrap"><button type="button" class="ghost" id="sqMoreBtn">Load more</button></div>
    <p class="small muted center hidden" id="sqEnd">No more posts.</p>`;
  try {
    const cats = await loadSquareCats();
    const chips = document.getElementById('sqChips');
    if (chips) {
      chips.innerHTML = [`<button type="button" class="chip${squareClassId === 0 ? ' active' : ''}" data-class="0">All</button>`]
        .concat(cats.map((c) => `<button type="button" class="chip${squareClassId === Number(c.id) ? ' active' : ''}" data-class="${c.id}">${esc(c.name_text || c.name_en || c.name || '')}</button>`))
        .join('');
      chips.querySelectorAll('[data-class]').forEach((b) => {
        b.onclick = () => { squareClassId = Number(b.dataset.class); viewSquare(); };
      });
    }
  } catch (e) { /* categories are an enhancement — the list still loads without them */ }
  document.querySelectorAll('#sqFeeds [data-feed]').forEach((b) => { b.onclick = () => { squareFeed = b.dataset.feed; squareClassId = 0; viewSquare(); }; });
  const moreBtn = document.getElementById('sqMoreBtn');
  if (moreBtn) moreBtn.onclick = () => loadMoreSquare(moreBtn, false);
  await loadMoreSquare(null, true);
}
async function loadMoreSquare(btn, first = false) {
  const listBox = document.getElementById('sqList');
  if (!listBox) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Loading…'; }
  try {
    const batch = await fetchSquareBatch();
    const fresh = batch.filter((n) => !squareShownIds.includes(Number(n.id)));
    fresh.forEach((n) => squareShownIds.push(Number(n.id)));
    if (first) {
      listBox.innerHTML = fresh.length ? fresh.map(squareCard).join('') : `<div class="card center muted">No guides here yet.</div>`;
    } else if (fresh.length) {
      listBox.insertAdjacentHTML('beforeend', fresh.map(squareCard).join(''));
    }
    bindSquareCards(listBox);
    const wrap = document.getElementById('sqMoreWrap');
    const end = document.getElementById('sqEnd');
    if (!fresh.length) {
      if (wrap) wrap.classList.add('hidden');
      if (end && squareShownIds.length) end.classList.remove('hidden');
    } else {
      if (wrap) wrap.classList.remove('hidden');
      if (end) end.classList.add('hidden');
    }
  } catch (e) {
    if (first) { listBox.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
    else { showError(e); }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Load more'; }
  }
}
function sqCommentHtml(c, depth = 0) {
  const cu = c.user || {};
  const kids = Array.isArray(c.children) ? c.children : [];
  return `<div class="comment${depth ? ' comment-nested' : ''}">
    <div class="comment-main">
      ${cu.avatar ? `<img src="${esc(fixUrl(cu.avatar))}" alt="">` : ''}
      <div class="comment-body">
        <span class="name">${esc(cu.nickname || 'EETime user')}</span>
        ${c.to_user && c.to_user.nickname ? `<span class="small muted"> → ${esc(c.to_user.nickname)}</span>` : ''}
        <div class="comment-text">${esc(c.content || '')}</div>
        ${c.images ? mediaHtml(c.images) : ''}
        <div class="small muted">${esc(c.create_time_text || fmtTime(c.create_time))}${(c.emoji_reactions_count ?? 0) ? ` · 💛 ${c.emoji_reactions_count}` : ''}</div>
      </div>
    </div>
    ${depth < 3 ? kids.map((k) => sqCommentHtml(k, depth + 1)).join('') : ''}
  </div>`;
}
async function viewSquareDetail(id) {
  setNav('square');
  $app.innerHTML = `<div class="card center muted">Loading this post…</div>`;
  let n;
  try {
    n = await api('/api/square/get_square_notes_detail', { notes_id: Number(id) }, { auth: !!store.token });
  } catch (e) {
    $app.innerHTML = `<p><a class="btn ghost small-btn" href="#/square">← Guides</a></p>
      <div class="card center"><h2>Couldn't load this post</h2><p class="muted">${esc(e.message)}</p></div>`;
    return;
  }
  const s = n.sender || {};
  const loggedIn = !!store.token;
  const mine = loggedIn && store.user && Number(s.user_id) === Number(store.user.id);
  document.title = (n.describe ? n.describe.slice(0, 60) + ' · ' : '') + 'EETime Guides';
  $app.innerHTML = `
    <p><a class="btn ghost small-btn" href="#/square">← Guides</a></p>
    <article class="card">
      <div class="post-head">
        ${s.avatar ? `<img src="${esc(fixUrl(s.avatar))}" alt="">` : ''}
        <div class="grow-head">
          <span class="name">${esc(s.nickname || 'EETime user')}</span>
          ${squareCatNames(n).map((c) => `<span class="tag">${esc(c)}</span>`).join('')}
          <div class="small muted">${fmtTime(n.create_time)}</div>
        </div>
        ${loggedIn && !mine ? `<button type="button" class="ghost small-btn${Number(n.isFollowed) ? ' toggle-on' : ''}" id="sqFollowBtn">${Number(n.isFollowed) ? 'Following' : 'Follow'}</button>` : ''}
      </div>
      ${placeHtml(n.locations)}
      <div class="post-text">${esc(n.describe || '')}</div>
      ${mediaHtml(n.images)}
      <div class="counts">
        <span>❤️ <span id="sqLikeCount">${n.like_count ?? 0}</span></span>
        <span>💬 ${n.comments_count ?? 0}</span>
        <span>⭐ <span id="sqCollectCount">${n.collection_count ?? 0}</span></span>
      </div>
      ${loggedIn ? `<div class="post-actions">
        <button type="button" class="ghost small-btn${Number(n.isLiked) ? ' toggle-on' : ''}" id="sqLikeBtn">${Number(n.isLiked) ? '❤️ Liked' : '🤍 Like'}</button>
        <button type="button" class="ghost small-btn${Number(n.isCollected) ? ' toggle-on' : ''}" id="sqCollectBtn">${Number(n.isCollected) ? '⭐ Collected' : '☆ Collect'}</button>
      </div><div id="sqActionErr"></div>` : `<div class="notice center" style="margin-top:12px">Want to like or collect? <a href="#/login"><strong>Log in</strong></a> — the web version uses your app account.</div>`}
    </article>
    <div class="card">
      <h3 style="margin:0 0 8px">💬 Comments</h3>
      <div id="sqComments"><p class="small muted">${loggedIn ? 'Loading comments…' : 'Log in to see comments.'}</p></div>
    </div>`;
  const errBox = document.getElementById('sqActionErr');
  const actionErr = (e) => { if (errBox) errBox.innerHTML = `<div class="error">${esc(e.message)}</div>`; };
  const likeBtn = document.getElementById('sqLikeBtn');
  if (likeBtn) likeBtn.onclick = async () => {
    likeBtn.disabled = true;
    try {
      await api('/api/square/like_notes', { notes_id: Number(n.id) });
      const on = !Number(n.isLiked);
      n.isLiked = on ? 1 : 0;
      n.like_count = Math.max(0, (n.like_count ?? 0) + (on ? 1 : -1));
      document.getElementById('sqLikeCount').textContent = n.like_count;
      likeBtn.textContent = on ? '❤️ Liked' : '🤍 Like';
      likeBtn.classList.toggle('toggle-on', on);
    } catch (e) { actionErr(e); } finally { likeBtn.disabled = false; }
  };
  const collectBtn = document.getElementById('sqCollectBtn');
  if (collectBtn) collectBtn.onclick = async () => {
    collectBtn.disabled = true;
    try {
      await api('/api/square/collect_notes', { notes_id: Number(n.id) });
      const on = !Number(n.isCollected);
      n.isCollected = on ? 1 : 0;
      n.collection_count = Math.max(0, (n.collection_count ?? 0) + (on ? 1 : -1));
      document.getElementById('sqCollectCount').textContent = n.collection_count;
      collectBtn.textContent = on ? '⭐ Collected' : '☆ Collect';
      collectBtn.classList.toggle('toggle-on', on);
    } catch (e) { actionErr(e); } finally { collectBtn.disabled = false; }
  };
  const followBtn = document.getElementById('sqFollowBtn');
  if (followBtn) followBtn.onclick = async () => {
    followBtn.disabled = true;
    try {
      await api('/api/square/follow_user', { user_id: Number(s.user_id) });
      const on = !Number(n.isFollowed);
      n.isFollowed = on ? 1 : 0;
      followBtn.textContent = on ? 'Following' : 'Follow';
      followBtn.classList.toggle('toggle-on', on);
    } catch (e) { actionErr(e); } finally { followBtn.disabled = false; }
  };
  if (loggedIn) {
    const cBox = document.getElementById('sqComments');
    try {
      const data = await api('/api/square/getCommentTree', { moments_id: Number(n.id), pid: 0, limit: 20 });
      const list = Array.isArray(data) ? data : (data.list || []);
      cBox.innerHTML = list.length ? list.map((c) => sqCommentHtml(c)).join('') : `<p class="small muted">No comments yet.</p>`;
    } catch (e) {
      cBox.innerHTML = `<p class="small muted">Couldn't load comments: ${esc(e.message)}</p>`;
    }
  }
}

async function viewCheckins() {
  setNav('checkins');
  if (requireLogin('check-ins')) return;
  $app.innerHTML = `<div class="card center muted">Loading your profile…</div>`;
  try {
    const me = await api('/api/user/mine', {});
    let html = `<div class="card"><div class="profile-head">
      ${me.avatar ? `<img src="${esc(fixUrl(me.avatar))}" alt="">` : ''}
      <div>
        <h2 style="margin:0">${esc(me.nickname || '')}</h2>
        <div class="muted small">${esc(me.signature || '')}</div>
        <div class="small">👥 ${me.friends_count ?? 0} friends</div>
      </div></div></div>
      <h3 style="margin:16px 0 6px">📍 Check-in history</h3>`;
    const months = await api('/api/user/my_moment', { type: 'clock_in', page: 1, limit: 3 });
    if (Array.isArray(months) && months.length) {
      for (const mo of months) {
        const days = (mo.list || []).filter((d) => (d.list || []).length);
        if (!days.length) continue;
        html += `<div class="month-title">${esc(mo.year)}-${esc(mo.month)}</div>`;
        for (const d of days) {
          const dayLabel = d.start ? new Date(Number(d.start) * 1000).toLocaleDateString([], { month: 'short', day: 'numeric', weekday: 'short' }) : '';
          html += `<div class="day-title">${esc(dayLabel)}</div>` + d.list.map((m) => momentCard(m)).join('');
        }
      }
    } else {
      html += `<div class="card center muted">No check-ins in the last 3 months.</div>`;
    }
    $app.innerHTML = html;
    bindPostInteractions($app);
  } catch (e) { showError(e); }
}

async function viewGoals() {
  setNav('goals');
  if (requireLogin('goals')) return;
  const year = new Date().getFullYear();
  $app.innerHTML = `<div class="card center muted">Loading your ${year} goals…</div>`;
  try {
    const data = await api('/api/goals/list', { year });
    const list = data.list || [];
    const label = { trip: '✈️ Trips', restaurant: '🍽 Restaurants', country: '🌍 Countries', monthly: '📅 Monthly check-ins' };
    $app.innerHTML = `<h3 style="margin:4px 0 12px">🎯 My ${year} goals</h3>` +
      (list.length ? list.map((g) => {
        const pct = g.target > 0 ? Math.min(100, Math.round((g.current / g.target) * 100)) : 0;
        return `<div class="card goal ${g.done ? 'done' : ''}">
          <div style="flex:1"><strong>${esc(g.title || label[g.type] || g.type)}</strong>
          <div class="small muted">${g.current} / ${g.target}${g.done ? ' · ✅ Done' : ''}</div></div>
          <div class="bar"><div style="width:${pct}%"></div></div>
          <span class="small">${pct}%</span>
        </div>`;
      }).join('') : `<div class="card center muted">No goals set for ${year} yet — set them in the app.</div>`);
  } catch (e) { showError(e); }
}

/* Share-page guest panel — artifact artboard 2: a sticky blue-gradient
   "New to EETime?" panel beside the post on desktop, stacked below on mobile,
   with the company's 3D globe as a soft decoration. The four feature cards
   (featureCardsHtml: company 3D icons + numbered blue squares) sit under the
   post/panel area. */
function guestPanelHtml() {
  return `
  <aside class="guest-panel">
    <img class="panel-globe" src="${ICON3D.globe}" alt="" aria-hidden="true" loading="lazy" onerror="this.style.display='none'">
    <p class="panel-kicker">New to EETime?</p>
    <h2>Record real life. Share it. Earn rewards.</h2>
    <p>Check-ins, journeys, travel tips and chat with friends, all in one app.
      Together with Uwayy, our global commerce platform, discoveries can turn into shopping, too.</p>
    <p class="panel-ctas">
      <button class="btn btn-white open-app-btn" type="button">Open in EETime app</button>
      <a class="btn btn-outline-w" href="${APP_STORE_URL}" target="_blank" rel="noopener">Download on the App Store</a>
      <a class="btn btn-outline-w" href="${PLAY_URL}" target="_blank" rel="noopener">Get it on Google Play</a>
    </p>
    <p><a class="panel-link" href="#/">See what EETime is →</a></p>
  </aside>`;
}
function shareFeaturesHtml() {
  return `<section class="landing-section share-features">
    <h2>What you can do on EETime</h2>
    ${featureCardsHtml()}
  </section>`;
}

/* Public share page — no login required (backend: comments_info is token-optional). */
async function viewShare(id) {
  setNav('');
  $app.classList.add('layout-wide');
  $app.innerHTML = `<div class="card center muted">Loading this post…</div>`;
  try {
    const m = await api('/api/moments/comments_info', { moments_id: Number(id) }, { auth: false });
    document.title = (m.describe ? m.describe.slice(0, 60) + ' · ' : '') + 'EETime';
    $app.innerHTML = `
      <div class="share-layout">
        <div class="share-main">
          <div class="appbanner">
            <div class="grow"><strong>See more on EETime</strong><br>
            <span class="small">Record life, share what matters, earn rewards.</span></div>
            <button class="btn btn-white open-app-btn" type="button">Open in EETime app</button>
            <a class="btn store" href="${APP_STORE_URL}" target="_blank" rel="noopener">App Store</a>
            <a class="btn store" href="${PLAY_URL}" target="_blank" rel="noopener">Google Play</a>
          </div>
          ${momentCard(m, { single: true })}
          ${store.token ? '' : `<div class="notice center">Want to comment or react? <a href="#/login"><strong>Log in</strong></a> — the web version uses your app account.</div>`}
        </div>
        ${guestPanelHtml()}
      </div>
      ${shareFeaturesHtml()}`;
    bindPostInteractions($app);
    bindOpenAppButtons($app, id);
  } catch (e) {
    $app.innerHTML = `
      <div class="share-layout">
        <div class="share-main">
          <div class="card center"><h2>Couldn't load this post</h2>
          <p class="muted">${esc(e.message)}</p>
          <p class="muted small">The post may have been removed, or it isn't public.</p>
          <a class="btn" href="${APP_STORE_URL}" target="_blank" rel="noopener">Get the EETime app</a></div>
        </div>
        ${guestPanelHtml()}
      </div>
      ${shareFeaturesHtml()}`;
    bindOpenAppButtons($app, id);
  }
}

/* ---------- photo lightbox (tap a photo to view it big) ---------- */
let lbUrls = [], lbIdx = 0, lbTouchX = null;
function openLightbox(urls, idx) {
  lbUrls = urls; lbIdx = idx;
  let lb = document.getElementById('lightbox');
  if (!lb) {
    lb = document.createElement('div');
    lb.id = 'lightbox';
    lb.innerHTML = `<button class="lb-close" aria-label="Close">✕</button>
      <button class="lb-prev" aria-label="Previous">‹</button>
      <img class="lb-img" alt="">
      <button class="lb-next" aria-label="Next">›</button>
      <div class="lb-count"></div>`;
    document.body.appendChild(lb);
    lb.querySelector('.lb-close').onclick = closeLightbox;
    lb.querySelector('.lb-prev').onclick = (e) => { e.stopPropagation(); stepLightbox(-1); };
    lb.querySelector('.lb-next').onclick = (e) => { e.stopPropagation(); stepLightbox(1); };
    lb.addEventListener('click', (e) => { if (e.target === lb) closeLightbox(); });
    lb.addEventListener('touchstart', (e) => { lbTouchX = e.changedTouches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', (e) => {
      if (lbTouchX === null) return;
      const dx = e.changedTouches[0].clientX - lbTouchX;
      if (Math.abs(dx) > 40) stepLightbox(dx < 0 ? 1 : -1);
      lbTouchX = null;
    }, { passive: true });
  }
  lb.style.display = 'flex';
  document.body.style.overflow = 'hidden';
  showLightboxImg();
}
function showLightboxImg() {
  const lb = document.getElementById('lightbox');
  if (!lb) return;
  lb.querySelector('.lb-img').src = lbUrls[lbIdx];
  lb.querySelector('.lb-count').textContent = lbUrls.length > 1 ? `${lbIdx + 1} / ${lbUrls.length}` : '';
  lb.querySelector('.lb-prev').style.display = lbUrls.length > 1 ? '' : 'none';
  lb.querySelector('.lb-next').style.display = lbUrls.length > 1 ? '' : 'none';
}
function stepLightbox(d) {
  lbIdx = (lbIdx + d + lbUrls.length) % lbUrls.length;
  showLightboxImg();
}
function closeLightbox() {
  const lb = document.getElementById('lightbox');
  if (lb) lb.style.display = 'none';
  document.body.style.overflow = '';
}
document.addEventListener('click', (e) => {
  const img = e.target.closest('img.zoomable');
  if (!img) return;
  const media = img.closest('.media');
  const imgs = media ? [...media.querySelectorAll('img.zoomable')] : [img];
  openLightbox(imgs.map((i) => i.src), imgs.indexOf(img));
});
document.addEventListener('keydown', (e) => {
  const lb = document.getElementById('lightbox');
  if (!lb || lb.style.display === 'none') return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowRight') stepLightbox(1);
  if (e.key === 'ArrowLeft') stepLightbox(-1);
});

/* ---------- shared trip countdown (#/t/<data>) ----------
   Nicky 2026-12-17: the app's 分享 button on a trip countdown makes a link with only what is safe to show -
   trip name, dates, number of people, cover picture, who shares it. No packing list, passport or plan.
   The numbers tick every second; "See the trip" opens the trip in the app, or the store without the app. */
let ckTripTimer = null;
function ckTripData(code) {
  try {
    let b = code.replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    const bin = atob(b);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) { return null; }
}
function viewTripCountdown(code) {
  setNav('');
  $app.classList.add('layout-wide');
  if (ckTripTimer) { clearInterval(ckTripTimer); ckTripTimer = null; }
  const d = ckTripData(code);
  if (!d || !d.s) {
    $app.innerHTML = `<div class="card center"><h2>This link doesn't work</h2><p class="muted">Ask your friend to share the trip again.</p>
      <a class="btn" href="${APP_STORE_URL}" target="_blank" rel="noopener">Get the EETime app</a></div>`;
    return;
  }
  const title = String(d.t || 'A trip');
  document.title = title + ' · EETime';
  const fmt = (u) => new Date(u * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const dates = fmt(d.s) + (d.e && d.e !== d.s ? ' – ' + fmt(d.e) : '');
  const people = Number(d.p || 0) > 1 ? ' · ' + Number(d.p) + ' people' : '';
  const who = String(d.n || '');
  const cover = /^https:\/\//.test(String(d.c || '')) ? String(d.c) : '';
  const isAndroid = /android/i.test(navigator.userAgent);
  const appLink = isAndroid ? 'eetimeopen://com.next.etime/openwith?type=activity&id=' + encodeURIComponent(d.i || '')
    : 'https://go.eetimeapp.com/share/5?id=' + encodeURIComponent(d.i || '');
  $app.innerHTML = `
    <div class="ck-trip-share">
      <div class="ck-trip-card"${cover ? ` style="background-image:linear-gradient(rgba(20,16,40,.55),rgba(20,16,40,.75)),url('${esc(cover)}')"` : ''}>
        ${who ? `<div class="ck-trip-who"><span class="ck-trip-av">${esc(who.slice(0, 1).toUpperCase())}</span>${esc(who)} is going on a trip</div>` : ''}
        <div class="ck-trip-badge" id="ckTripBadge">Getting ready!</div>
        <h1 class="ck-trip-title">${esc(title)}</h1>
        <div class="ck-trip-sub">${esc(dates + people)}</div>
        <div class="ck-trip-clock" id="ckTripClock"></div>
        <a class="ck-trip-btn" href="${esc(appLink)}" id="ckTripOpen">See the trip in EETime</a>
        <div class="ck-trip-small">No app? <a href="${isAndroid ? PLAY_URL : APP_STORE_URL}" target="_blank" rel="noopener">Get EETime free</a></div>
      </div>
      <p class="muted small center">Only the trip name, dates and cover are shared. Packing lists and plans stay private.</p>
    </div>`;
  if (isAndroid) document.getElementById('ckTripOpen').addEventListener('click', () => {
    setTimeout(() => { if (!document.hidden) location.href = PLAY_URL; }, 1600);   // the app did not open: go to the store
  });
  const clock = document.getElementById('ckTripClock'), badge = document.getElementById('ckTripBadge');
  const tick = () => {
    const now = Date.now() / 1000;
    if (now >= d.s) {
      const end = (d.e || d.s) + 86400;
      if (now < end) {
        const day = Math.floor((now - d.s) / 86400) + 1, total = Math.max(1, Math.round(((d.e || d.s) - d.s) / 86400) + 1);
        badge.textContent = 'Happening now';
        clock.innerHTML = `<div class="ck-trip-now">Day ${day} of ${total}</div>`;
      } else {
        badge.textContent = 'Trip done';
        clock.innerHTML = `<div class="ck-trip-now">This trip has ended</div>`;
      }
      return;
    }
    let left = Math.floor(d.s - now);
    const v = [Math.floor(left / 86400), Math.floor(left % 86400 / 3600), Math.floor(left % 3600 / 60), left % 60];
    const names = ['days', 'hours', 'min', 'sec'];
    clock.innerHTML = v.map((x, i) => `<div class="ck-trip-box"><b${i === 0 ? ' class="gold"' : ''}>${String(x).padStart(2, '0')}</b><span>${names[i]}</span></div>`).join('');
  };
  tick();
  ckTripTimer = setInterval(() => { if (!document.getElementById('ckTripClock')) { clearInterval(ckTripTimer); ckTripTimer = null; return; } tick(); }, 1000);
}

/* ---------- router ---------- */
function route() {
  const hash = location.hash || '#/feed';
  $app.classList.remove('layout-wide');
  document.title = 'EETime — Web';
  if (typeof ck2Route === 'function' && ck2Route(hash)) return;   // Web 2 pages: notifications, friends, profiles, saved, trips, footprints, search
  const tripMatch = hash.match(/^#\/t\/([A-Za-z0-9_-]+)/);   // Nicky 2026-12-17: a shared trip countdown
  if (tripMatch) return viewTripCountdown(tripMatch[1]);
  const shareMatch = hash.match(/^#\/p\/(\d+)/);
  if (shareMatch) return viewShare(shareMatch[1]);
  if (hash.startsWith('#/login')) return viewLogin();
  const sqMatch = hash.match(/^#\/square\/(\d+)/);
  if (sqMatch) return viewSquareDetail(sqMatch[1]);
  if (hash.startsWith('#/square')) return viewSquare();
  if (hash.startsWith('#/checkins')) return viewCheckins();
  if (hash.startsWith('#/goals')) return viewGoals();
  /* Home / Feed: guests get the artifact landing page (the feed API needs a
     token); logged-in users land on their feed as before. */
  if (!store.token) return viewGuestHome();
  return viewFeed();
}
window.addEventListener('hashchange', route);
renderUserBox();
route();
