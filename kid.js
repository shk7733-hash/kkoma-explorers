/* 꼬마 탐험대 · 아이용 앱
 * 화면: A0 기기 승인 / A1 시작 / A2 반 / A3 아이 / A4 내 화면 / A5 관찰 / A5-1 사진 확인 /
 *       A6 녹음 중 / A7 녹음 완료 / A8 저장 완료 / A9 나의 일지
 * 모든 데이터 접근은 아래 `api` 객체를 거친다. 이 객체가 PRD의 "제한된 서버 API" 자리이며,
 * 실제 배포 때는 fetch() 호출로 바꾸고 같은 검사를 서버에서 다시 해야 한다.
 */
(function () {
  'use strict';
  const K = KK, DB = K.DB, esc = K.esc, CFG = K.CONFIG;
  const app = document.getElementById('app');
  const fileIn = document.getElementById('file');
  const SKEY = 'kk_device_session';

  const S = {
    session: null, cls: null, child: null, draft: null, screen: '', today: K.seoul().iso,
    pending: null, rec: null, pastGrant: null, asrByVer: {}, tab: 'today',
    audioEl: null, saving: false, localSaved: true, token: 0
  };

  const EXPLORER = `<svg class="explorer" viewBox="0 0 200 230" role="img" aria-label="꼬마 탐험가">
    <ellipse cx="100" cy="218" rx="52" ry="8" fill="#1F4A3D" opacity=".12"/>
    <rect x="52" y="120" width="96" height="90" rx="36" fill="#9AD1A6"/>
    <rect x="68" y="130" width="64" height="74" rx="28" fill="#FFF1D6"/>
    <circle cx="100" cy="86" r="54" fill="#F7D9C0"/>
    <path d="M52 66 Q100 14 148 66 Q100 52 52 66Z" fill="#B7E0BE"/>
    <path d="M100 30 Q100 14 100 8" stroke="#4E9A6B" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M100 14 Q84 2 76 14 Q90 22 100 14Z" fill="#6FBF8B"/><path d="M100 14 Q116 2 124 14 Q110 22 100 14Z" fill="#6FBF8B"/>
    <circle cx="80" cy="90" r="7" fill="#2f3b36"/><circle cx="120" cy="90" r="7" fill="#2f3b36"/>
    <circle cx="68" cy="106" r="8" fill="#F4B6B6" opacity=".8"/><circle cx="132" cy="106" r="8" fill="#F4B6B6" opacity=".8"/>
    <path d="M86 108 Q100 122 114 108" stroke="#2f3b36" stroke-width="4" fill="none" stroke-linecap="round"/>
    <circle cx="160" cy="150" r="22" fill="#E6EFF8" stroke="#1F4A3D" stroke-width="6"/>
    <path d="M144 166 L130 184" stroke="#1F4A3D" stroke-width="8" stroke-linecap="round"/>
  </svg>`;

  /* ---------- 작은 도구 ---------- */
  const urlMap = new WeakMap();
  function urlOf(b) { if (!b) return ''; let u = urlMap.get(b); if (!u) { u = URL.createObjectURL(b); urlMap.set(b, u); } return u; }
  const dateEl = () => `<p class="date-line" data-dateline>${esc(K.dateLine())}</p>`;
  const lockBtn = () => `<button class="lock" data-lock aria-label="선생님 메뉴 (길게 누르기)">🔒</button>`;
  const fmtSec = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const hasContent = d => !!d && !!(d.photo || d.audio || d.emotion);

  /* ---------- 세션 · 서버 API 대역 ---------- */
  async function loadSession() {
    const id = localStorage.getItem(SKEY); if (!id) return null;
    const s = await DB.get('device_sessions', id);
    return (s && s.active && s.expiresAt > Date.now()) ? s : null;
  }
  async function requireSession() {
    const s = await loadSession();
    if (!s) { S.session = null; throw new Error('SESSION'); }
    S.session = s; return s;
  }
  const api = {
    async classes() {
      const s = await requireSession();
      return (await DB.all('classes')).filter(c => c.active && s.classIds.includes(c.id)).sort((a, b) => a.sortOrder - b.sortOrder);
    },
    async children(classId) {
      const s = await requireSession();
      if (!s.classIds.includes(classId)) throw new Error('DENIED');
      return (await DB.all('children')).filter(c => c.classId === classId && c.active).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    },
    async selectChild(childId) {
      const s = await requireSession();
      const c = await DB.get('children', childId);
      if (!c || !c.active || !s.classIds.includes(c.classId)) throw new Error('DENIED');
      s.selectedChildId = childId; await DB.put('device_sessions', s); S.session = s; return c;
    },
    async clearChild() {
      const s = await loadSession(); if (!s) return;
      s.selectedChildId = null; await DB.put('device_sessions', s); S.session = s;
    },
    async records(childId, past) {
      const s = await requireSession();
      if (s.selectedChildId !== childId) throw new Error('DENIED');
      if (past && !(S.pastGrant && S.pastGrant.childId === childId && S.pastGrant.until > Date.now())) throw new Error('NEED_TEACHER');
      const all = (await DB.all('records')).filter(r => r.childId === childId);
      return all.sort((a, b) => b.createdAt - a.createdAt);
    },
    async saveRecord(d) {
      const s = await requireSession();
      const c = await DB.get('children', d.childId);
      if (!c || !c.active || c.classId !== d.classId || !s.classIds.includes(c.classId) || s.selectedChildId !== c.id) throw new Error('DENIED');
      if (!d.photo) throw new Error('NO_PHOTO');
      const id = d.clientRecordId, now = Date.now();
      const prev = await DB.get('records', id);           // 같은 clientRecordId 재시도 → 한 건만 유지
      const file = (kind, blob, mime) => DB.put('record_files', { id: id + '_' + kind, recordId: id, classId: c.classId, kind, mimeType: mime, storageRef: 'mock-drive:' + id + '_' + kind, blob });
      await file('photo', d.photo, 'image/jpeg');
      await file('thumb', d.thumb || d.photo, 'image/jpeg');
      if (d.audio) await file('audio', d.audio, d.audioMime || 'audio/webm');
      const rec = {
        id, classId: c.classId, childId: c.id, childName: c.name, observationDate: d.observationDate, createdAt: now,
        photoRef: id + '_photo', thumbRef: id + '_thumb', audioRef: d.audio ? id + '_audio' : null,
        durationSec: d.durationSec || 0, transcript: d.transcript || null, editedTranscript: null,
        emotion: d.emotion || null, organismName: null, memo: null, areas: [], memoAt: null,
        status: 'complete', reviewed: false, reviewedAt: null, updatedAt: now, createdBy: s.id, updatedBy: null,
        transcriptStatus: d.audio ? (d.transcriptStatus === 'processing' ? 'failed' : d.transcriptStatus) : 'not_requested',
        uploadStatus: 'complete', clientRecordId: id, audioMimeType: d.audio ? (d.audioMime || null) : null
      };
      if (prev) Object.assign(rec, { createdAt: prev.createdAt, editedTranscript: prev.editedTranscript, organismName: prev.organismName, memo: prev.memo, areas: prev.areas, memoAt: prev.memoAt, reviewed: prev.reviewed, reviewedAt: prev.reviewedAt, updatedBy: prev.updatedBy });
      await DB.put('records', rec);
      return rec;
    }
  };

  /* ---------- 초안 (IndexedDB, 유아별로 분리) ---------- */
  const newDraft = c => ({
    id: c.id, childId: c.id, classId: c.classId, clientRecordId: K.uuid(), observationDate: K.seoul().iso,
    photo: null, thumb: null, audio: null, audioMime: null, durationSec: 0, audioVersion: null,
    transcript: '', transcriptStatus: 'not_requested', emotion: null, updatedAt: Date.now()
  });
  async function loadDraft(c) {
    const d = await DB.get('drafts', c.id);
    return (d && d.classId === c.classId) ? d : newDraft(c);
  }
  async function saveDraft() { S.draft.updatedAt = Date.now(); await DB.put('drafts', S.draft); }

  /* ---------- 화면 이동 ---------- */
  function go(screen) {
    if (S.screen === 'a7' && screen !== 'a7') stopPlay();
    S.screen = screen; S.token++;
    ({ a0, a1, a2, a3, a4, a5, a51, a6, a7, a8, a9 })[screen]();
    window.scrollTo(0, 0);
  }
  function stopPlay() { if (S.audioEl) { try { S.audioEl.pause(); } catch (e) { } S.audioEl = null; } }
  function handleErr(e, msg) {
    if (e && e.message === 'SESSION') {
      K.toast('기기 승인이 끝났어요. 선생님께 알려 주세요.', 4000);
      S.cls = S.child = S.draft = null; go('a0'); return;
    }
    console.error(e); K.toast(msg || '앗, 잘 안 됐어요. 다시 해 볼까요?', 3500);
  }
  function permissionHelp(what) {
    const m = K.modal(`<h2>${what}을 쓸 수 있게 해 주세요</h2><p>선생님을 불러 주세요. 화면에서 ${what} 사용을 허락해 주면 돼요.</p>
      <div class="modal-actions"><button class="btn-no" data-v="1">알겠어요</button></div>`);
    m.el.addEventListener('click', e => { if (e.target.closest('button')) m.close(); });
  }

  /* ---------- A0 기기 승인 (교사 인증) ---------- */
  function a0() {
    app.innerHTML = `<div class="center"><h1>선생님 확인이 필요해요</h1>
      <p class="note">선생님이 이 태블릿을 아이들이 쓸 수 있게 승인해 주세요.<br>선생님 로그인 정보는 이 기기에 저장되지 않아요.</p>
      <form class="approve" id="f-a0"><label>이메일<input type="email" name="e" autocomplete="username" required></label>
      <label>비밀번호<input type="password" name="p" autocomplete="current-password" required></label>
      <p class="err" id="a0-err" role="alert"></p><button class="btn mint" type="submit">확인</button><button class="btn mint" type="button" id="kid-google">Google로 승인</button>
      </form></div>`;
    document.getElementById('kid-google').onclick = () => document.getElementById('f-a0').onsubmit({ preventDefault() {}, target: document.getElementById('f-a0'), google: true });
    document.getElementById('f-a0').onsubmit = async ev => {
      ev.preventDefault();
      const f = ev.target;
      let t;
      try { t = ev.google ? await K.googleTeacher() : await K.verifyTeacher(f.e.value, f.p.value); }
      catch (error) { document.getElementById('a0-err').textContent = error.message; return; }
      if (!t) { document.getElementById('a0-err').textContent = '이메일 또는 비밀번호가 맞지 않아요.'; return; }
      if (!t.classIds.length) { document.getElementById('a0-err').textContent = '담당 반이 없어요.'; return; }
      const classes = (await DB.all('classes')).filter(c => c.active && t.classIds.includes(c.id)).sort((a, b) => a.sortOrder - b.sortOrder);
      app.innerHTML = `<div class="center"><h1>어느 반이 쓸까요?</h1>
        <form class="approve" id="f-a0b">
        ${classes.map(c => `<label class="chk"><input type="checkbox" name="c" value="${esc(c.id)}" checked> ${K.symbolEmoji(c.symbol)} ${esc(c.name)}</label>`).join('')}
        <label class="chk"><input type="checkbox" name="asr"> 음성 받아쓰기(외부 AI 처리)에 대한 동의를 확인했어요</label>
        <p class="note">동의하지 않으면 녹음만 저장하고 글자로 바꾸지 않아요. 세션은 ${CFG.SESSION_HOURS}시간 뒤 끝나요.</p>
        <p class="err" id="a0-err" role="alert"></p>
        <button class="btn mint" type="submit">이 기기 승인하기</button></form></div>`;
      document.getElementById('f-a0b').onsubmit = async e2 => {
        e2.preventDefault();
        const ids = [...e2.target.querySelectorAll('input[name=c]:checked')].map(i => i.value).filter(id => t.classIds.includes(id));
        if (!ids.length) { document.getElementById('a0-err').textContent = '반을 하나 이상 골라 주세요.'; return; }
        const s = {
          id: K.uuid(), approvedBy: t.id, classIds: ids, selectedChildId: null, active: true,
          expiresAt: Date.now() + CFG.SESSION_HOURS * 3600 * 1000, createdAt: Date.now(),
          label: (navigator.platform || 'device') + ' · ' + K.dateLine(), asrConsent: !!e2.target.asr.checked
        };
        try { await DB.put('device_sessions', s); localStorage.setItem(SKEY, s.id); S.session = s; go('a1'); }
        catch (err) { handleErr(err, '승인을 저장하지 못했어요.'); }
      };
    };
  }

  /* ---------- A1 시작 ---------- */
  function a1() {
    app.innerHTML = `<div class="center"><h1>꼬마 탐험대</h1>${dateEl()}${EXPLORER}
      <button class="btn big mint" data-act="to-a2"><span class="ic">🔍</span>우리 반 찾기</button></div>${lockBtn()}`;
    K.speak('꼬마 탐험대! 우리 반을 찾아요');
  }

  /* ---------- A2 반 고르기 ---------- */
  async function a2() {
    const tk = S.token;
    try {
      const classes = await api.classes(); if (tk !== S.token) return;
      app.innerHTML = `<div class="topbar"><button class="btn home" data-act="to-a1" aria-label="처음으로">🏠</button><span></span></div>
        <h2>우리 반을 눌러요</h2>${dateEl()}
        <div class="grid">${classes.map(c => `<button class="card" data-class="${esc(c.id)}"><span class="face">${K.symbolEmoji(c.symbol)}</span>${esc(c.name)}</button>`).join('')}</div>${lockBtn()}`;
      K.speak('우리 반을 눌러요');
    } catch (e) { handleErr(e); }
  }

  /* ---------- A3 아이 고르기 ---------- */
  async function a3() {
    const tk = S.token;
    try {
      const kids = await api.children(S.cls.id); if (tk !== S.token) return;
      app.innerHTML = `<div class="topbar"><button class="btn home" data-act="to-a2" aria-label="반 바꾸기">⇄ ${K.symbolEmoji(S.cls.symbol)}</button><span class="badge">${K.symbolEmoji(S.cls.symbol)} ${esc(S.cls.name)}</span></div>
        <h2>내 동물 친구를 눌러요</h2>${dateEl()}
        ${kids.length ? `<div class="grid">${kids.map(c => { const a = K.animalOf(c.animal); return `<button class="card" data-child="${esc(c.id)}" style="background:${esc(c.color || '#fff')}"><span class="face">${a.emoji}</span>${esc(c.name)}</button>`; }).join('')}</div>`
          : '<p class="empty">아직 친구가 없어요.<br>선생님께 알려 주세요.</p>'}${lockBtn()}`;
      K.speak('내 동물 친구를 눌러요');
    } catch (e) { handleErr(e); }
  }

  /* ---------- A4 내 화면 ---------- */
  function a4() {
    const a = K.animalOf(S.child.animal), cont = hasContent(S.draft);
    app.innerHTML = `<h1>꼬마 탐험대</h1>${dateEl()}
      <div class="who"><span class="face">${a.emoji}</span><span class="badge">${K.symbolEmoji(S.cls.symbol)} ${esc(S.cls.name)}</span><strong>${esc(S.child.name)}</strong></div>
      <div class="row" style="margin:12px 0">
        <button class="btn blue" data-act="find-name">👥 이름 찾기</button>
        <button class="btn blue" data-act="change-class">${K.symbolEmoji(S.cls.symbol)}⇄ 반 바꾸기</button></div>
      <div class="row">
        <button class="btn big mint" data-act="to-a5"><span class="ic">📷</span>${cont ? '이어서 관찰' : '새 관찰'}</button>
        <button class="btn big yellow" data-act="to-a9"><span class="ic">📖</span>나의 일지</button></div>${lockBtn()}`;
    K.speak(S.child.name + ', 반가워요');
  }
  async function leaveChild(next) {
    if (hasContent(S.draft)) {
      const ok = await K.confirmBox({ title: '아직 일지에 안 담았어요', msg: '이 친구의 관찰은 이 태블릿에 남겨 둘게요. 다른 친구로 갈까요?', yes: '네, 갈래요', no: '아니에요' });
      if (!ok) return;
    }
    stopPlay(); S.child = null; S.draft = null; S.pastGrant = null;
    try { await api.clearChild(); } catch (e) { }
    go(next);
  }
  async function homeFromWork() {
    if (hasContent(S.draft) && S.draft.id) {
      const ok = await K.confirmBox({ title: '일지에 저장 안 했어요', msg: '나중에 이어서 할 수 있게 남겨 둘까요?', yes: '남겨 둘래요', no: '계속 할래요' });
      if (!ok) return;
    }
    go('a4');
  }

  /* ---------- A5 관찰 ---------- */
  function a5() {
    const d = S.draft, a = K.animalOf(S.child.animal);
    app.innerHTML = `<div class="topbar"><button class="btn home" data-act="home-work" aria-label="내 화면으로">🏠</button>
      <span class="who" style="font-size:24px"><span class="face" style="font-size:44px">${a.emoji}</span>${esc(S.child.name)}</span><span></span></div>${dateEl()}
      <div class="obs">
        <button class="btn big mint tile" data-act="take-photo" aria-label="사진 찍기">${d.photo ? `<img src="${urlOf(d.thumb || d.photo)}" alt="">` : ''}
          <span class="over"><span class="ic">📷</span><br>${d.photo ? '사진 바꾸기' : '사진 찍기'}</span>${d.photo ? '<span class="check">✓</span>' : ''}</button>
        <button class="btn big yellow tile" data-act="mic" aria-label="이야기 녹음"><span class="over"><span class="ic">🎙️</span><br>${d.audio ? '내 이야기 듣기' : '이야기 녹음'}</span>${d.audio ? '<span class="check">✓</span>' : ''}</button>
      </div>
      <div class="emo" role="group" aria-label="내 느낌">${K.EMOTIONS.map(e => `<button data-emo="${e.id}" class="${d.emotion === e.id ? 'on' : ''}" aria-pressed="${d.emotion === e.id}"><span class="e">${e.emoji}</span>${e.label}</button>`).join('')}</div>
      <button class="btn blue save-main" id="save-journal" data-act="save-journal">💾 일지 저장</button>`;
  }

  /* 사진 */
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files && fileIn.files[0]; if (!f) return;
    try {
      const photo = await K.resizeImage(f, CFG.PHOTO_LONG, CFG.PHOTO_Q);
      const thumb = await K.resizeImage(f, CFG.THUMB, 0.7);
      S.pending = { photo, thumb }; go('a51');
    } catch (e) { console.error(e); K.toast('사진을 열 수 없어요. 다시 찍어 볼까요?', 3500); }
    fileIn.value = '';
  });
  function a51() {
    app.innerHTML = `<h2>이 사진으로 할까요?</h2>${dateEl()}<img class="photo-big" src="${urlOf(S.pending.photo)}" alt="찍은 사진">
      <div class="row" style="margin-top:14px">
        <button class="btn big blue" data-act="photo-ok"><span class="ic">💾</span>저장</button>
        <button class="btn big pink" data-act="photo-retake"><span class="ic">🔄</span>다시 찍기</button></div>`;
  }
  async function photoOk() {
    const d = S.draft, p = S.pending; if (!p) return;
    const before = { photo: d.photo, thumb: d.thumb, date: d.observationDate };
    if (!hasContent(d)) d.observationDate = K.seoul().iso;
    d.photo = p.photo; d.thumb = p.thumb;
    try { await saveDraft(); S.pending = null; go('a5'); K.speak('사진을 저장했어요'); }
    catch (e) { d.photo = before.photo; d.thumb = before.thumb; d.observationDate = before.date; K.toast('이 기기에 저장하지 못했어요. 선생님께 알려 주세요.', 4000); }
  }

  /* ---------- 녹음 ---------- */
  function pickMime() {
    const list = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    return list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
  }
  function startLiveAsr(rec) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    rec.asrDone = Promise.resolve();
    if (!SR) return;
    try {
      const r = new SR(); r.lang = 'ko-KR'; r.continuous = true; r.interimResults = false;
      let fin; rec.asrDone = new Promise(res => { fin = res; });
      r.onresult = ev => { for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) rec.asrText += ev.results[i][0].transcript + ' '; };
      r.onend = () => fin(); r.onerror = () => fin();
      rec.asr = r; rec.asrFin = fin; r.start();
    } catch (e) { rec.asrDone = Promise.resolve(); }
  }
  function stopAsr(rec) {
    if (!rec.asr) return;
    try { rec.asr.stop(); } catch (e) { }
    setTimeout(() => rec.asrFin && rec.asrFin(), 1500);
  }
  async function startRec() {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder)) { K.toast('이 기기에서는 녹음을 할 수 없어요. 선생님께 알려 주세요.', 4500); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { permissionHelp('마이크'); return; }
    const mime = pickMime(); let mr;
    try { mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); }
    catch (e) { stream.getTracks().forEach(t => t.stop()); K.toast('녹음을 시작할 수 없어요.'); return; }
    const rec = { mr, stream, chunks: [], t0: Date.now(), timer: null, asr: null, asrText: '', asrDone: Promise.resolve(), stopped: false };
    S.rec = rec;
    mr.ondataavailable = e => { if (e.data && e.data.size) rec.chunks.push(e.data); };
    mr.onstop = () => finishRec(rec);
    if (S.session && S.session.asrConsent && !CFG.GEMINI_ENDPOINT) startLiveAsr(rec);
    mr.start(1000);
    go('a6');
    rec.timer = setInterval(() => tickRec(rec), 200);
  }
  function tickRec(rec) {
    const sec = (Date.now() - rec.t0) / 1000;
    const t = document.getElementById('rec-time'), c = document.getElementById('rec-arc');
    if (t) t.textContent = fmtSec(sec);
    if (c) c.setAttribute('stroke-dashoffset', String(628.3 * (1 - Math.min(1, sec / CFG.MAX_REC_SEC))));
    if (sec >= CFG.MAX_REC_SEC) stopRec();
  }
  function stopRec() {
    const rec = S.rec; if (!rec || rec.stopped) return;
    rec.stopped = true; clearInterval(rec.timer);
    try { rec.mr.stop(); } catch (e) { finishRec(rec); }
  }
  async function finishRec(rec) {
    clearInterval(rec.timer); rec.stream.getTracks().forEach(t => t.stop()); stopAsr(rec);
    S.rec = null;
    const blob = new Blob(rec.chunks, { type: rec.mr.mimeType || 'audio/webm' });
    const dur = Math.min(CFG.MAX_REC_SEC, Math.max(1, Math.round((Date.now() - rec.t0) / 1000)));
    const d = S.draft; if (!d) return;
    if (!blob.size) { K.toast('녹음이 비어 있어요. 다시 해 볼까요?', 3500); go('a5'); return; }
    if (!hasContent(d)) d.observationDate = K.seoul().iso;
    d.audio = blob; d.audioMime = blob.type; d.durationSec = dur; d.audioVersion = K.uuid(); d.transcript = '';
    d.transcriptStatus = (S.session && S.session.asrConsent) ? 'pending' : 'not_requested';
    try { await saveDraft(); S.localSaved = true; } catch (e) { S.localSaved = false; }   // 저장 실패면 성공 표시 안 함
    go('a7');
    if (d.transcriptStatus === 'pending') { await rec.asrDone; S.asrByVer[d.audioVersion] = rec.asrText.trim(); transcribe(); }
  }
  /* 받아쓰기: 서버 주소가 있으면 서버(Gemini)로, 없으면 녹음 중 브라우저가 들은 글자를 사용 */
  async function transcribe() {
    const d = S.draft; if (!d || !d.audio) return;
    const ver = d.audioVersion;
    d.transcriptStatus = 'processing'; if (S.screen === 'a7') a7();
    let text = '', ok = false;
    try {
      if (CFG.GEMINI_ENDPOINT) {
        const fd = new FormData(); fd.append('audio', d.audio, 'recording'); fd.append('sessionId', S.session.id); fd.append('childId', d.childId);
        const r = await fetch(CFG.GEMINI_ENDPOINT, { method: 'POST', body: fd });
        if (!r.ok) throw new Error('http ' + r.status);
        text = ((await r.json()).text || '').trim();
      } else { text = (S.asrByVer[ver] || '').trim(); }
      ok = !!text;
    } catch (e) { ok = false; }
    if (!S.draft || S.draft.audioVersion !== ver) return;      // 재녹음으로 오래된 응답 → 무시
    d.transcript = ok ? text : ''; d.transcriptStatus = ok ? 'complete' : 'failed';
    try { await saveDraft(); } catch (e) { }
    if (S.screen === 'a7') a7();
  }
  function a6() {
    app.innerHTML = `<div class="center"><h2>듣고 있어요…</h2>${dateEl()}
      <div class="rec-ring pulse"><svg viewBox="0 0 220 220"><circle cx="110" cy="110" r="100" fill="none" stroke="#e5efe9" stroke-width="14"/>
      <circle id="rec-arc" cx="110" cy="110" r="100" fill="none" stroke="#e57373" stroke-width="14" stroke-linecap="round" stroke-dasharray="628.3" stroke-dashoffset="628.3"/></svg>
      <div class="t" id="rec-time">00:00</div></div>
      <button class="btn big red" data-act="stop-rec" aria-label="녹음 끝"><span class="ic">⏹️</span>녹음 끝</button>
      <p class="note">최대 ${CFG.MAX_REC_SEC}초까지 녹음돼요</p></div>`;
  }
  function a7() {
    const d = S.draft; if (!d) return;
    const map = {
      pending: ['warn', '⏳ 글자로 바꿀 준비를 하고 있어요'], processing: ['warn', '⏳ 글자로 바꾸는 중이에요…'],
      complete: ['ok', '✅ 글자로 바꿨어요'], failed: ['bad', '😅 글자로 못 바꿨어요. 녹음은 안전해요.'],
      not_requested: ['', '글자 바꾸기는 하지 않았어요 (녹음만 저장)']
    };
    const [cls, txt] = map[d.transcriptStatus] || map.not_requested;
    app.innerHTML = `<h2>녹음을 마쳤어요</h2>${dateEl()}
      ${S.localSaved ? '<div class="status ok">📱 이 태블릿에 저장했어요 ✓</div>' : '<div class="status bad">⚠️ 저장을 못 했어요. 선생님께 알려 주세요.</div>'}
      <div class="status ${cls}">${txt}</div>
      <div class="transcript">${d.transcript ? esc(d.transcript) : '<span class="note">여기에 내 이야기가 글자로 나와요</span>'}</div>
      ${d.transcriptStatus === 'failed' ? '<button class="btn" data-act="retry-asr" style="margin:8px 0">🔁 다시 글자로 바꾸기</button>' : ''}
      <div class="row" style="margin-top:12px">
        <button class="btn big violet" data-act="play" id="play-btn"><span class="ic">▶️</span>다시 듣기</button>
        <button class="btn big pink" data-act="redo" aria-label="지우고 다시 녹음"><span class="ic">🗑️🔄</span>지우고 다시</button>
        <button class="btn big mint" data-act="to-a5"><span class="ic">✔️</span>됐어요</button></div>`;
  }
  function togglePlay(blob, btn) {
    if (S.audioEl) { stopPlay(); if (btn) btn.classList.remove('playing'); return; }
    const a = new Audio(urlOf(blob)); S.audioEl = a;
    a.onended = () => { S.audioEl = null; };
    a.play().catch(() => { S.audioEl = null; K.toast('소리를 틀 수 없어요. 이 기기에서 재생이 안 되는 형식일 수 있어요.', 4000); });
  }
  async function redo() {
    const ok = await K.confirmBox({ title: '지우고 다시 할까요?', msg: '녹음과 글자가 함께 지워져요.', yes: '지울래요', no: '아니에요' });
    if (!ok) return;                                     // 취소 시 그대로 보존
    stopPlay();
    const d = S.draft;
    d.audio = null; d.audioMime = null; d.durationSec = 0; d.transcript = ''; d.transcriptStatus = 'not_requested'; d.audioVersion = K.uuid();
    try { await saveDraft(); } catch (e) { }
    startRec();
  }

  /* ---------- 일지 저장 ---------- */
  async function saveJournal() {
    const d = S.draft, btn = document.getElementById('save-journal');
    if (S.saving) return;
    if (!d.photo) { if (btn) { btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake'); } K.speak('사진을 먼저 찍어요'); K.toast('사진을 먼저 찍어 주세요 📷'); return; }
    if (d.transcriptStatus === 'processing' || d.transcriptStatus === 'pending') { K.toast('글자로 바꾸는 중이에요. 조금만 기다려요.'); return; }
    S.saving = true; if (btn) { btn.disabled = true; btn.textContent = '저장하는 중…'; }
    try {
      await api.saveRecord(d);
      try { await DB.del('drafts', d.id); } catch (e) { }
      S.draft = newDraft(S.child); go('a8');
    } catch (e) {
      handleErr(e, '저장을 못 했어요. 사진과 이야기는 그대로예요. 다시 눌러 주세요.');
      if (btn) { btn.disabled = false; btn.textContent = '💾 일지 저장'; }
    } finally { S.saving = false; }
  }
  function a8() {
    const a = K.animalOf(S.child.animal);
    app.innerHTML = `<div class="center"><div class="stars">⭐✔️⭐</div><div style="font-size:120px">${a.emoji}</div>
      <div class="praise">참 잘했어요, ${esc(S.child.name)}!</div>${dateEl()}</div>`;
    K.chime(); K.speak('참 잘했어요');
    const tk = S.token; setTimeout(() => { if (S.token === tk && S.screen === 'a8') go('a4'); }, 2000);
  }

  /* ---------- A9 나의 일지 ---------- */
  async function a9() {
    const tk = S.token, child = S.child, past = S.tab === 'past';
    app.innerHTML = `<p class="empty">불러오는 중…</p>`;
    try {
      let recs = null, locked = false;
      try { recs = await api.records(child.id, past); }
      catch (e) { if (e.message === 'NEED_TEACHER') locked = true; else throw e; }
      if (tk !== S.token) return;
      const today = S.today;
      const head = `<div class="topbar"><button class="btn home" data-act="to-a4" aria-label="내 화면으로">🏠</button>
        <span class="who" style="font-size:24px"><span class="face" style="font-size:44px">${K.animalOf(child.animal).emoji}</span>${esc(child.name)}</span><span></span></div>
        <h2>나의 일지</h2>${dateEl()}
        <div class="tabs"><button class="btn ${past ? '' : 'on'}" data-tab="today">오늘</button><button class="btn ${past ? 'on' : ''}" data-tab="past">지난 기록</button></div>`;
      let body = '';
      if (locked) {
        body = `<div class="center"><p class="empty">지난 기록은 선생님과 함께 봐요.</p><button class="btn big yellow" data-act="unlock-past"><span class="ic">🔒</span>선생님과 보기</button></div>`;
      } else {
        const list = past ? recs.filter(r => r.observationDate !== today) : recs.filter(r => r.observationDate === today);
        body = (past ? calendar(recs) : '') + (list.length ? `<div class="journal">${list.map(card).join('')}</div>` : `<p class="empty">${past ? '지난 기록이 아직 없어요.' : '오늘 발견한 것을 기록해 볼까요? 🔍'}</p>`);
      }
      app.innerHTML = head + body + lockBtn();
      K.hydrateImages(app);
    } catch (e) { handleErr(e); }
  }
  function card(r) {
    const em = K.emotionOf(r.emotion), tx = r.editedTranscript || r.transcript;
    return `<div class="j-card"><img data-file="${esc(r.thumbRef)}" alt="관찰 사진"><div class="b">
      <div>${esc(K.dateLine(r.observationDate))}</div>
      <div>${em ? `<span class="e">${em.emoji}</span> ${em.label}` : ''}</div>
      ${tx ? `<div>${esc(tx)}</div>` : ''}
      ${r.audioRef ? `<button class="btn violet" data-play-ref="${esc(r.audioRef)}">▶️ 내 이야기</button>` : ''}</div></div>`;
  }
  function calendar(recs) {
    const now = K.seoul(), days = new Set(recs.map(r => r.observationDate));
    const first = new Date(Date.UTC(now.y, now.m - 1, 1)).getUTCDay(), last = new Date(Date.UTC(now.y, now.m, 0)).getUTCDate();
    let h = `<p style="text-align:center;margin:6px 0">🌱 ${now.m}월 새싹 달력</p><div class="cal">${'일월화수목금토'.split('').map(x => `<div class="hd">${x}</div>`).join('')}`;
    for (let i = 0; i < first; i++) h += '<div style="visibility:hidden"></div>';
    for (let d = 1; d <= last; d++) {
      const iso = `${now.y}-${String(now.m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      h += `<div class="${days.has(iso) ? 'on' : ''}">${days.has(iso) ? '🌱' : d}</div>`;
    }
    return h + '</div>';
  }

  /* ---------- 선생님 메뉴 (자물쇠 길게 누르기 → 재인증) ---------- */
  async function teacherMenu() {
    const t = await K.askTeacher({
      title: '선생님 메뉴', desc: '길게 누르기만으로는 열리지 않아요. 선생님 확인을 해 주세요.',
      check: t => !!S.session && t.classIds.some(c => S.session.classIds.includes(c)), checkMsg: '이 기기를 승인한 반의 선생님만 열 수 있어요.'
    });
    if (!t) return;
    const m = K.modal(`<h2>선생님 메뉴</h2>
      <div class="modal-actions" style="flex-direction:column">
        <button data-m="sound">${K.soundOn() ? '🔇 소리 끄기' : '🔊 소리 켜기'}</button>
        <button data-m="end" class="btn-yes">🔒 이 기기 승인 끝내기</button>
        <button data-m="close" class="btn-no">닫기</button></div>`);
    m.el.addEventListener('click', async e => {
      const b = e.target.closest('button[data-m]'); if (!b) return;
      if (b.dataset.m === 'sound') { K.setSound(!K.soundOn()); b.textContent = K.soundOn() ? '🔇 소리 끄기' : '🔊 소리 켜기'; return; }
      m.close();
      if (b.dataset.m === 'end') {
        try { const s = await loadSession(); if (s) { s.active = false; await DB.put('device_sessions', s); } } catch (err) { }
        localStorage.removeItem(SKEY); stopPlay(); S.session = S.cls = S.child = S.draft = null; S.pastGrant = null; go('a0');
      }
    });
  }

  /* ---------- 이벤트 ---------- */
  const ACT = {
    'to-a1': () => go('a1'),
    'to-a2': () => go('a2'),
    'to-a4': () => go('a4'),
    'to-a5': () => go('a5'),
    'to-a9': () => { S.tab = 'today'; go('a9'); },
    'find-name': () => leaveChild('a3'),
    'change-class': () => leaveChild('a2'),
    'home-work': () => homeFromWork(),
    'take-photo': () => { fileIn.value = ''; fileIn.click(); },
    'photo-ok': photoOk,
    'photo-retake': () => { fileIn.value = ''; fileIn.click(); },
    'mic': () => { if (S.draft.audio) go('a7'); else startRec(); },
    'stop-rec': stopRec,
    'play': () => togglePlay(S.draft.audio, document.getElementById('play-btn')),
    'redo': redo,
    'retry-asr': transcribe,
    'save-journal': saveJournal,
    'unlock-past': async () => {
      const t = await K.askTeacher({ title: '선생님과 함께 보기', desc: '지난 기록은 선생님 확인 후에 볼 수 있어요.', check: t => K.canEdit(t, S.child.classId), checkMsg: '이 반 담당 선생님이 확인해 주세요.' });
      if (t) { S.pastGrant = { childId: S.child.id, until: Date.now() + CFG.PAST_ACCESS_MIN * 60000 }; a9(); }
    }
  };
  app.addEventListener('click', async e => {
    const act = e.target.closest('[data-act]');
    if (act) { const f = ACT[act.dataset.act]; if (f) f(); return; }
    const cl = e.target.closest('[data-class]');
    if (cl) { try { const list = await api.classes(); S.cls = list.find(c => c.id === cl.dataset.class); if (S.cls) go('a3'); } catch (err) { handleErr(err); } return; }
    const ch = e.target.closest('[data-child]');
    if (ch) {
      try { S.child = await api.selectChild(ch.dataset.child); S.draft = await loadDraft(S.child); go('a4'); }
      catch (err) { handleErr(err, '이 친구를 열 수 없어요.'); }
      return;
    }
    const em = e.target.closest('[data-emo]');
    if (em) {
      const d = S.draft, prev = d.emotion; d.emotion = (d.emotion === em.dataset.emo) ? null : em.dataset.emo;
      if (!hasContent(d) && !d.emotion) d.observationDate = K.seoul().iso;
      try { await saveDraft(); a5(); } catch (err) { d.emotion = prev; K.toast('이 기기에 저장하지 못했어요.'); }
      return;
    }
    const tb = e.target.closest('[data-tab]');
    if (tb) { S.tab = tb.dataset.tab; a9(); return; }
    const pr = e.target.closest('[data-play-ref]');
    if (pr) {
      const f = await DB.get('record_files', pr.dataset.playRef);
      if (f && f.blob) togglePlay(f.blob, pr); else K.toast('녹음을 찾을 수 없어요.');
    }
  });
  let lockTimer = null;
  app.addEventListener('pointerdown', e => {
    if (e.target.closest('[data-lock]')) { clearTimeout(lockTimer); lockTimer = setTimeout(teacherMenu, 1500); }
  });
  ['pointerup', 'pointercancel', 'pointerout'].forEach(ev => document.addEventListener(ev, e => {
    if (ev === 'pointerout' && !e.target.closest('[data-lock]')) return;
    clearTimeout(lockTimer);
  }));

  /* ---------- 날짜 갱신 · 화면 전환 처리 ---------- */
  function tick() {
    const n = K.seoul().iso;
    if (n !== S.today) { S.today = n; if (S.screen === 'a9') a9(); }
    document.querySelectorAll('[data-dateline]').forEach(el => { el.textContent = K.dateLine(); });
  }
  setInterval(tick, 15000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (S.rec) stopRec(); }          // 녹음 중 화면 전환 → 종료·초안 저장 시도
    else tick();
  });
  window.addEventListener('pagehide', () => { if (S.rec) stopRec(); });

  /* ---------- 시작 ---------- */
  (async function init() {
    await K.ready;
    S.session = await loadSession();
    go(S.session ? 'a1' : 'a0');
  })().catch(e => { console.error(e); app.innerHTML = '<p class="empty">앱을 시작하지 못했어요. 선생님께 알려 주세요.</p>'; });
})();
