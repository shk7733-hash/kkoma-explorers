/* 꼬마 탐험대 · 공통 모듈
 * 아이용(kid.html)과 선생님용(teacher.html)이 함께 쓴다.
 * 같은 출처(origin)의 IndexedDB를 "같은 Firebase 프로젝트"처럼 사용한다.
 * 컬렉션·필드 이름은 PRD 6장과 동일하다. 나중에 Firebase로 바꿀 때는
 * 이 파일의 KK.DB (get/all/put/del/subscribe)만 Firestore 호출로 교체하면 된다.
 * 주의: 이 파일의 인증·권한 검사는 "화면 시연용"이다. 실제 보안은 서버와 Firestore Rules가 담당해야 한다.
 */
(function (g) {
  'use strict';

  const CONFIG = {
    DB_NAME: 'kkoma-explorers',
    MAX_REC_SEC: 60,          // 제안값
    PHOTO_LONG: 1024,         // 긴 변 px
    PHOTO_Q: 0.7,             // JPEG 품질
    THUMB: 240,               // 썸네일 px
    SESSION_HOURS: 12,        // 기기 세션 유효 시간(제안)
    PAST_ACCESS_MIN: 10,      // 교사 확인 후 지난 기록 열람 허용 시간(제안)
    GEMINI_ENDPOINT: ''       // 서버(Cloud Functions 등)의 받아쓰기 주소. 비어 있으면 브라우저 음성인식으로 대신함
  };

  const SYMBOL_EMOJI = { heart: '💗', star: '⭐', sprout: '🌱', sun: '☀️', flower: '🌸', leaf: '🍀' };

  const ANIMALS = [
    ['rabbit', '토끼', '🐰'], ['bear', '곰', '🐻'], ['cat', '고양이', '🐱'], ['dog', '강아지', '🐶'],
    ['panda', '판다', '🐼'], ['fox', '여우', '🦊'], ['koala', '코알라', '🐨'], ['lion', '사자', '🦁'],
    ['tiger', '호랑이', '🐯'], ['elephant', '코끼리', '🐘'], ['giraffe', '기린', '🦒'], ['monkey', '원숭이', '🐵'],
    ['squirrel', '다람쥐', '🐿️'], ['hedgehog', '고슴도치', '🦔'], ['penguin', '펭귄', '🐧'], ['duck', '오리', '🦆'],
    ['chick', '병아리', '🐥'], ['sheep', '양', '🐑'], ['otter', '수달', '🦦'], ['frog', '개구리', '🐸']
  ].map(a => ({ id: a[0], name: a[1], emoji: a[2] }));

  const EMOTIONS = [
    { id: 'happy', emoji: '😊', label: '즐거워요' },
    { id: 'surprised', emoji: '😮', label: '신기해요' },
    { id: 'love', emoji: '😍', label: '좋아요' },
    { id: 'curious', emoji: '🤔', label: '궁금해요' },
    { id: 'scared', emoji: '😟', label: '무서워요' },
    { id: 'sad', emoji: '😢', label: '슬퍼요' }
  ];

  const AREAS = ['신체운동·건강', '의사소통', '사회관계', '예술경험', '자연탐구'];
  const PASTELS = ['#E1F2E8', '#FFF1D6', '#E6EFF8', '#F9E7EC', '#F0EAF8'];

  /* ---------- 작은 도구들 ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uuid = () => (g.crypto && crypto.randomUUID) ? crypto.randomUUID() :
    'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  const animalOf = id => ANIMALS.find(a => a.id === id) || { id: '', name: '친구', emoji: '🐾' };
  const emotionOf = id => EMOTIONS.find(e => e.id === id) || null;
  const symbolEmoji = s => SYMBOL_EMOJI[s] || '🌱';

  async function sha256(text) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { return 'plain:' + btoa(unescape(encodeURIComponent(text))); }
  }

  /* ---------- 날짜 (Asia/Seoul) ---------- */
  function seoul(d) {
    d = d || new Date();
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    return { iso, ...isoParts(iso) };
  }
  function isoParts(iso) {
    const [y, m, dd] = iso.split('-').map(Number);
    const wd = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'long' }).format(new Date(iso + 'T12:00:00+09:00'));
    return { y, m, d: dd, weekday: wd };
  }
  const dateLine = iso => { const p = isoParts(iso || seoul().iso); return `${p.y}년 ${p.m}월 ${p.d}일 ${p.weekday}`; };
  function addDays(iso, n) {
    const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
  }

  /* ---------- 모의 Firestore (IndexedDB) ---------- */
  const STORES = ['classes', 'teachers', 'teacher_auth', 'children', 'records', 'record_files', 'device_sessions', 'drafts'];
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(CONFIG.DB_NAME, 1);
      r.onupgradeneeded = () => { STORES.forEach(n => { if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); }); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const listeners = new Set();
  let bc = null;
  try { bc = new BroadcastChannel('kkoma-db'); bc.onmessage = e => listeners.forEach(f => f(e.data)); } catch (e) { /* 일부 브라우저 */ }
  const notify = store => { listeners.forEach(f => f({ store })); try { bc && bc.postMessage({ store }); } catch (e) { } };

  const DB = {
    async get(s, id) { const db = await open(); return req(db.transaction(s).objectStore(s).get(id)); },
    async all(s) { const db = await open(); return req(db.transaction(s).objectStore(s).getAll()); },
    async put(s, obj) {
      const db = await open();
      await new Promise((res, rej) => {
        const t = db.transaction(s, 'readwrite'); t.objectStore(s).put(obj);
        t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('저장 실패'));
      });
      if (s !== 'drafts') notify(s);
      return obj;
    },
    async del(s, id) {
      const db = await open();
      await new Promise((res, rej) => {
        const t = db.transaction(s, 'readwrite'); t.objectStore(s).delete(id);
        t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
      });
      if (s !== 'drafts') notify(s);
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async resetAll() {
      const db = await open();
      await new Promise((res, rej) => {
        const t = db.transaction(STORES, 'readwrite'); STORES.forEach(s => t.objectStore(s).clear());
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
    }
  };

  /* ---------- 시드(가상 데이터만 사용) ---------- */
  async function seed() {
    const cls = await DB.all('classes');
    if (cls.length) return;
    const now = Date.now();
    const classes = [
      { id: 'love', name: '사랑반', symbol: 'heart', active: true, sortOrder: 1, createdAt: now },
      { id: 'faith', name: '믿음반', symbol: 'star', active: true, sortOrder: 2, createdAt: now },
      { id: 'hope', name: '소망반', symbol: 'sprout', active: true, sortOrder: 3, createdAt: now }
    ];
    for (const c of classes) await DB.put('classes', c);
    const teachers = [
      ['teacher-love', 'love@demo.kr', ['love'], false],
      ['teacher-faith', 'faith@demo.kr', ['faith'], false],
      ['teacher-hope', 'hope@demo.kr', ['hope'], false],
      ['teacher-viewer', 'viewer@demo.kr', ['love'], true],               // 전체 열람 + 사랑반만 수정
      ['teacher-director', 'director@demo.kr', ['love', 'faith', 'hope'], true]
    ];
    const hash = await sha256('demo1234');
    for (const [uid, email, classIds, allClasses] of teachers) {
      await DB.put('teachers', { id: uid, email, role: 'teacher', classIds, allClasses, active: true });
      await DB.put('teacher_auth', { id: email, uid, hash }); // 시연용. 실제는 Firebase Authentication
    }
    const kids = [
      ['love', '김하늘', 'rabbit'], ['love', '이도윤', 'bear'], ['love', '박서아', 'cat'], ['love', '최하준', 'panda'],
      ['faith', '정시우', 'fox'], ['faith', '한지아', 'koala'], ['faith', '오유준', 'penguin'], ['faith', '강나은', 'duck'],
      ['hope', '윤서진', 'otter'], ['hope', '임하린', 'chick'], ['hope', '송민재', 'sheep'], ['hope', '조예나', 'frog']
    ];
    let i = 0;
    for (const [classId, name, animal] of kids) {
      await DB.put('children', { id: 'c' + (++i), classId, name, animal, color: PASTELS[i % PASTELS.length], active: true, createdAt: now });
    }
  }
  const ready = (async () => { await open(); await seed(); })();

  /* ---------- 교사 인증(시연용) ---------- */
  async function verifyTeacher(email, pw) {
    email = String(email || '').trim().toLowerCase();
    const a = await DB.get('teacher_auth', email);
    if (!a) return null;
    if (a.hash !== await sha256(pw || '')) return null;
    const t = await DB.get('teachers', a.uid);
    return (t && t.active) ? t : null;
  }
  const canView = (t, classId) => !!t && (t.allClasses || t.classIds.includes(classId));
  const canEdit = (t, classId) => !!t && t.classIds.includes(classId);

  /* ---------- 사진 ---------- */
  async function loadBitmap(file) {
    if (g.createImageBitmap) { try { return await createImageBitmap(file); } catch (e) { } }
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
  }
  async function resizeImage(file, longSide, q) {
    const bmp = await loadBitmap(file);
    const w0 = bmp.width, h0 = bmp.height, r = Math.min(1, longSide / Math.max(w0, h0));
    const c = document.createElement('canvas'); c.width = Math.round(w0 * r); c.height = Math.round(h0 * r);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('사진 변환 실패')), 'image/jpeg', q));
  }

  /* ---------- 소리·음성 안내 ---------- */
  const soundOn = () => localStorage.getItem('kk_sound') !== 'off';
  const setSound = on => localStorage.setItem('kk_sound', on ? 'on' : 'off');
  function speak(text) {
    if (!soundOn() || !('speechSynthesis' in g)) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; u.rate = 0.9; speechSynthesis.speak(u); } catch (e) { }
  }
  function chime() {
    if (!soundOn()) return;
    try {
      const ac = new (g.AudioContext || g.webkitAudioContext)();
      [660, 880, 1100].forEach((f, i) => {
        const o = ac.createOscillator(), gn = ac.createGain();
        o.frequency.value = f; o.type = 'sine'; o.connect(gn); gn.connect(ac.destination);
        const t = ac.currentTime + i * 0.12; gn.gain.setValueAtTime(0.15, t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        o.start(t); o.stop(t + 0.22);
      });
    } catch (e) { }
  }

  /* ---------- 토스트·모달 ---------- */
  function root() {
    let r = document.getElementById('modal-root');
    if (!r) { r = document.createElement('div'); r.id = 'modal-root'; document.body.appendChild(r); }
    return r;
  }
  function toast(msg, ms) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; root().appendChild(t);
    setTimeout(() => t.remove(), ms || 2600);
  }
  function modal(html, cls) {
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = `<div class="modal ${cls || ''}" role="dialog" aria-modal="true">${html}</div>`;
    root().appendChild(back);
    return { el: back.firstElementChild, close: () => back.remove() };
  }
  function confirmBox(o) {
    return new Promise(res => {
      const m = modal(`<h2>${esc(o.title || '확인')}</h2><p>${esc(o.msg || '')}</p>
        <div class="modal-actions"><button class="btn-no" data-v="0">${esc(o.no || '아니에요')}</button><button class="btn-yes" data-v="1">${esc(o.yes || '네')}</button></div>`, o.cls);
      m.el.addEventListener('click', e => {
        const b = e.target.closest('button[data-v]'); if (!b) return; m.close(); res(b.dataset.v === '1');
      });
    });
  }
  /* 교사 재인증 창. 성공하면 교사 문서, 취소하면 null (교사 토큰은 보관하지 않는다) */
  function askTeacher(o) {
    return new Promise(res => {
      const m = modal(`<h2>${esc(o.title || '선생님 확인')}</h2><p>${esc(o.desc || '선생님 이메일과 비밀번호를 입력해 주세요.')}</p>
        <label>이메일<input type="email" id="at-e" autocomplete="username"></label>
        <label>비밀번호<input type="password" id="at-p" autocomplete="current-password"></label>
        <p class="err" id="at-err" role="alert"></p>
        <div class="modal-actions"><button class="btn-no" data-v="0">취소</button><button class="btn-yes" data-v="1">확인</button></div>`);
      const go = async () => {
        const t = await verifyTeacher(m.el.querySelector('#at-e').value, m.el.querySelector('#at-p').value);
        if (!t) { m.el.querySelector('#at-err').textContent = '이메일 또는 비밀번호가 맞지 않아요.'; return; }
        if (o.check && !o.check(t)) { m.el.querySelector('#at-err').textContent = o.checkMsg || '이 작업을 할 권한이 없어요.'; return; }
        m.close(); res(t);
      };
      m.el.addEventListener('click', e => {
        const b = e.target.closest('button[data-v]'); if (!b) return;
        if (b.dataset.v === '0') { m.close(); res(null); } else go();
      });
      m.el.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
      setTimeout(() => { const i = m.el.querySelector('#at-e'); i && i.focus(); }, 30);
    });
  }

  /* ---------- 파일(사진·녹음) 불러오기 : 모의 Drive ---------- */
  const urlCache = new Map();
  async function fileUrl(fileId) {
    if (!fileId) return null;
    if (urlCache.has(fileId)) return urlCache.get(fileId);
    const f = await DB.get('record_files', fileId);
    if (!f || !f.blob) return null;
    const u = URL.createObjectURL(f.blob); urlCache.set(fileId, u); return u;
  }
  async function hydrateImages(rootEl) {
    const imgs = (rootEl || document).querySelectorAll('img[data-file]');
    for (const im of imgs) {
      const u = await fileUrl(im.dataset.file);
      if (u) { im.src = u; im.classList.add('loaded'); }
    }
  }

  g.KK = {
    CONFIG, ANIMALS, EMOTIONS, AREAS, PASTELS, DB, ready, esc, uuid, sha256,
    animalOf, emotionOf, symbolEmoji, SYMBOL_EMOJI,
    seoul, dateLine, isoParts, addDays,
    verifyTeacher, canView, canEdit,
    resizeImage, speak, chime, soundOn, setSound,
    toast, modal, confirmBox, askTeacher, fileUrl, hydrateImages
  };
})(window);
