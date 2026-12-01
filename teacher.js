/* 꼬마 탐험대 관찰 노트 · 선생님용 앱
 * 화면: T1 로그인 / T2 오늘의 기록(+T2-1 상세) / T3 아이별 기록 / T4 원아 관리 / T5 반 관리·기기
 * 권한: 보기 권한(allClasses 또는 classIds)과 수정 권한(classIds)을 분리했다.
 * 교사 권한은 현재 브라우저 저장소에서 관리한다. 클라우드 데이터 접근은 별도 서버 규칙이 필요하다.
 */
(function () {
  'use strict';
  const K = KK, DB = K.DB, esc = K.esc;
  const app = document.getElementById('app');
  const drawerRoot = document.getElementById('drawer-root');
  const UKEY = 'kk_teacher_uid';

  const T = {
    me: null, view: 'today', classes: [], children: [], records: [], sessions: [], teachers: [],
    f: { classId: 'all', childId: '', from: '', to: '', area: '', status: '' }, t3child: null
  };
  const inView = id => K.canView(T.me, id);
  const editable = id => K.canEdit(T.me, id);
  const childOf = id => T.children.find(c => c.id === id);
  const clsOf = id => T.classes.find(c => c.id === id);
  const today = () => K.seoul().iso;

  /* ---------- 로그인 T1 ---------- */
  function loginView() {
    drawerRoot.innerHTML = '';
    app.innerHTML = `<div class="login"><form class="login-box" id="lf">
      <h1>🌱 꼬마 탐험대 관찰 노트</h1><p style="margin:0;color:#667772">선생님 로그인</p>
      <label>이메일<input type="email" name="e" autocomplete="username" required></label>
      <label>비밀번호<input type="password" name="p" autocomplete="current-password" required></label>
      <p class="err" id="lerr" role="alert"></p>
      <button class="btn primary" type="submit">로그인</button>
      <button class="btn" type="button" id="google-login">Google로 로그인</button>

    </form></div>`;
    document.getElementById('google-login').onclick = async ev => {
      ev.target.disabled = true;
      try {
        const t = await K.googleTeacher();
        sessionStorage.setItem(UKEY, t.id);
        T.me = t; T.f.from = T.f.to = today(); await refresh(); shell();
      } catch (error) {
        document.getElementById('lerr').textContent = error.message;
        ev.target.disabled = false;
      }
    };
    document.getElementById('lf').onsubmit = async ev => {
      ev.preventDefault();
      let t;
      try { t = await K.verifyTeacher(ev.target.e.value, ev.target.p.value); }
      catch (error) { document.getElementById('lerr').textContent = error.message; return; }
      if (!t) { document.getElementById('lerr').textContent = '이메일 또는 비밀번호가 맞지 않아요.'; return; }
      sessionStorage.setItem(UKEY, t.id); T.me = t; T.f.from = T.f.to = today(); await refresh(); shell();
    };
  }
  async function logout() { await K.signOutTeacher(); sessionStorage.removeItem(UKEY); T.me = null; loginView(); }

  /* ---------- 데이터 읽기 (권한 범위만) ---------- */
  async function refresh() {
    const [cl, ch, rc, ss, tc] = await Promise.all([DB.all('classes'), DB.all('children'), DB.all('records'), DB.all('device_sessions'), DB.all('teachers')]);
    T.classes = cl.filter(c => inView(c.id)).sort((a, b) => a.sortOrder - b.sortOrder);
    T.children = ch.filter(c => inView(c.classId)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    T.records = rc.filter(r => inView(r.classId)).sort((a, b) => b.createdAt - a.createdAt);
    T.sessions = ss.filter(s => s.classIds.some(inView)).sort((a, b) => b.createdAt - a.createdAt);
    T.teachers = tc.filter(t => t.active && t.classIds.some(inView));
  }

  /* ---------- 공통 틀 ---------- */
  const NAV = [['today', '오늘의 기록'], ['kids', '아이별 기록'], ['manage', '원아 관리'], ['classes', '반 관리 · 기기']];
  function shell() {
    app.innerHTML = `<div class="shell"><nav class="side"><h1>🌱 관찰 노트</h1>
      ${NAV.map(n => `<button data-nav="${n[0]}" class="${T.view === n[0] ? 'on' : ''}">${n[1]}</button>`).join('')}
      <span class="sp"></span><button data-nav="logout">로그아웃</button></nav>
      <section class="main"><div class="top"><h2 id="vtitle"></h2><div class="who"><span id="tdate">${esc(K.dateLine())}</span> · ${esc(T.me.email)}
      ${T.me.allClasses ? '· 전체 반 보기' : ''}</div></div><div id="view"></div></section></div>`;
    renderView();
  }
  function renderView() {
    const v = document.getElementById('view'); if (!v) return;
    document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('on', b.dataset.nav === T.view));
    document.getElementById('vtitle').textContent = (NAV.find(n => n[0] === T.view) || [])[1] || '';
    ({ today: viewToday, kids: viewKids, manage: viewManage, classes: viewClasses })[T.view](v);
    K.hydrateImages(v);
  }

  /* ---------- T2 오늘의 기록 ---------- */
  function classIdsFilter() { return T.f.classId === 'all' ? T.classes.map(c => c.id) : [T.f.classId]; }
  function recordCard(r) {
    const c = childOf(r.childId), a = K.animalOf(c ? c.animal : ''), em = K.emotionOf(r.emotion), cl = clsOf(r.classId);
    const tx = r.editedTranscript || r.transcript;
    return `<button class="rcard" data-open="${esc(r.id)}"><div class="ph"><img data-file="${esc(r.thumbRef)}" alt=""></div><div class="b">
      <div class="nm">${a.emoji} ${esc(r.childName)} <span style="font-weight:400;font-size:13px">${cl ? K.symbolEmoji(cl.symbol) + esc(cl.name) : ''}</span></div>
      <div>${esc(K.dateLine(r.observationDate))}</div>
      <div>${em ? em.emoji + ' ' + em.label : ''} ${r.organismName ? '· ' + esc(r.organismName) : ''}</div>
      ${tx ? `<div style="color:#4b5b56">“${esc(tx.length > 40 ? tx.slice(0, 40) + '…' : tx)}”</div>` : ''}
      <div><span class="badge ${r.reviewed ? 'ok' : 'new'}">${r.reviewed ? '확인함' : '미확인'}</span>${r.memo ? '<span class="badge">메모 있음</span>' : ''}${r.audioRef ? '<span class="badge">🎙️</span>' : ''}</div></div></button>`;
  }
  function viewToday(v) {
    const f = T.f, ids = classIdsFilter();
    let kids = T.children.filter(c => c.active && ids.includes(c.classId));
    if (f.childId && !kids.some(k => k.id === f.childId)) f.childId = '';
    if (f.childId) kids = kids.filter(k => k.id === f.childId);
    const inRange = T.records.filter(r => ids.includes(r.classId) && r.observationDate >= f.from && r.observationDate <= f.to && (!f.childId || r.childId === f.childId));
    const part = new Set(inRange.map(r => r.childId));
    const joined = kids.filter(k => part.has(k.id)), absent = kids.filter(k => !part.has(k.id));
    const unrev = inRange.filter(r => !r.reviewed).length, memoWait = inRange.filter(r => !r.memo).length;
    const list = inRange.filter(r => (!f.area || (r.areas || []).includes(f.area)) &&
      (!f.status || (f.status === 'unreviewed' ? !r.reviewed : !r.memo)));
    const pick = T.children.filter(c => c.active && ids.includes(c.classId));
    v.innerHTML = `<div class="filters">
      <div><div style="font-size:13px;color:#667772;margin-bottom:4px">반</div><div class="tabs">
        ${T.classes.length > 1 ? `<button class="tab ${f.classId === 'all' ? 'on' : ''}" data-fclass="all">전체</button>` : ''}
        ${T.classes.map(c => `<button class="tab ${f.classId === c.id ? 'on' : ''}" data-fclass="${esc(c.id)}">${K.symbolEmoji(c.symbol)} ${esc(c.name)}</button>`).join('')}</div></div>
      <label>유아<select data-f="childId"><option value="">전체</option>${pick.map(c => `<option value="${esc(c.id)}" ${f.childId === c.id ? 'selected' : ''}>${K.animalOf(c.animal).emoji} ${esc(c.name)}</option>`).join('')}</select></label>
      <label>시작일<input type="date" data-f="from" value="${esc(f.from)}"></label>
      <label>종료일<input type="date" data-f="to" value="${esc(f.to)}"></label>
      <div class="tabs"><button class="tab" data-range="today">오늘</button><button class="tab" data-range="week">이번 주</button><button class="tab" data-range="7">최근 7일</button><button class="tab" data-range="month">이번 달</button></div>
      <label>누리과정<select data-f="area"><option value="">전체</option>${K.AREAS.map(a => `<option ${f.area === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
      <label>상태<select data-f="status"><option value="">전체</option><option value="unreviewed" ${f.status === 'unreviewed' ? 'selected' : ''}>미확인</option><option value="nomemo" ${f.status === 'nomemo' ? 'selected' : ''}>메모 대기</option></select></label></div>
      <div class="stats">
        <div class="stat"><b>${inRange.length}</b><span>기록 수</span></div>
        <div class="stat"><b>${joined.length} / ${kids.length}</b><span>참여 유아 / 활성 유아</span></div>
        <div class="stat"><b>${absent.length}</b><span>미참여 유아</span></div>
        <div class="stat"><b>${unrev}</b><span>미확인</span></div>
        <div class="stat"><b>${memoWait}</b><span>메모 대기</span></div></div>
      <div class="panel"><h3>반별 참여 현황</h3>${ids.map(id => { const c = clsOf(id); const ks = kids.filter(k => k.classId === id); const n = ks.filter(k => part.has(k.id)).length;
        return `<div>${K.symbolEmoji(c.symbol)} ${esc(c.name)} — ${n} / ${ks.length}명<div class="bar"><i style="width:${ks.length ? Math.round(n / ks.length * 100) : 0}%"></i></div></div>`; }).join('')}
        ${absent.length ? `<div style="margin-top:8px"><span style="font-size:13px;color:#667772">미참여:</span> ${absent.map(k => `<span class="chip warn">${K.animalOf(k.animal).emoji} ${esc(k.name)}</span>`).join('')}</div>` : ''}</div>
      ${list.length ? `<div class="cards">${list.map(recordCard).join('')}</div>` : '<p class="empty">선택한 조건에 맞는 기록이 없어요.</p>'}`;
  }
  function setRange(kind) {
    const t = today();
    if (kind === 'today') { T.f.from = T.f.to = t; }
    else if (kind === 'week') { const dow = new Date(t + 'T00:00:00Z').getUTCDay(); T.f.from = K.addDays(t, -((dow + 6) % 7)); T.f.to = t; }
    else if (kind === '7') { T.f.from = K.addDays(t, -6); T.f.to = t; }
    else if (kind === 'month') { T.f.from = t.slice(0, 8) + '01'; T.f.to = t; }
  }

  /* ---------- T2-1 상세 ---------- */
  async function openDetail(id) {
    const r = await DB.get('records', id);
    if (!r || !inView(r.classId)) { K.toast('기록을 볼 수 없어요.'); return; }
    const c = childOf(r.childId) || await DB.get('children', r.childId), cl = clsOf(r.classId), canEd = editable(r.classId);
    const photo = await K.fileUrl(r.photoRef), audio = r.audioRef ? await K.fileUrl(r.audioRef) : null, em = K.emotionOf(r.emotion);
    const dis = canEd ? '' : 'disabled';
    drawerRoot.innerHTML = `<div class="drawer-back" id="dback"><aside class="drawer" role="dialog" aria-label="기록 상세">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">${K.animalOf(c ? c.animal : '').emoji} ${esc(r.childName)}</h2><button class="btn sm" data-close>닫기 ✕</button></div>
      <div>${cl ? K.symbolEmoji(cl.symbol) + ' ' + esc(cl.name) : ''} · ${esc(K.dateLine(r.observationDate))} · ${em ? em.emoji + ' ' + em.label : '감정 선택 안 함'}</div>
      ${photo ? `<img class="big" src="${photo}" alt="관찰 사진 (누르면 크게 열려요)" data-zoom="${photo}">` : '<p class="empty">사진을 불러올 수 없어요.</p>'}
      ${audio ? `<div><audio controls src="${audio}" style="width:100%"></audio><div class="hint">녹음 ${r.durationSec || 0}초 · 형식 ${esc(r.audioMimeType || '알 수 없음')} — 재생이 안 되면 이 브라우저가 해당 형식을 지원하지 않을 수 있어요.</div></div>` : '<div class="hint">녹음이 없는 기록이에요.</div>'}
      <div><b>원본 받아쓰기</b> <span class="badge">${esc(r.transcriptStatus || '')}</span><div class="orig">${r.transcript ? esc(r.transcript) : '<span style="color:#99a6a1">(없음)</span>'}</div></div>
      <label>교사 수정 텍스트 (원본은 그대로 보존돼요)<textarea id="d-edit" ${dis}>${esc(r.editedTranscript || '')}</textarea></label>
      <label>생물 이름<input type="text" id="d-org" value="${esc(r.organismName || '')}" ${dis}></label>
      <label>관찰 메모<textarea id="d-memo" ${dis}>${esc(r.memo || '')}</textarea></label>
      <div><b>누리과정 영역</b><div class="areas">${K.AREAS.map(a => `<label><input type="checkbox" name="area" value="${esc(a)}" ${(r.areas || []).includes(a) ? 'checked' : ''} ${dis}> ${esc(a)}</label>`).join('')}</div></div>
      <label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="d-rev" ${r.reviewed ? 'checked' : ''} ${dis}> 확인했어요 ${r.reviewedAt ? '(' + new Date(r.reviewedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) + ')' : ''}</label>
      ${canEd ? '' : '<div class="hint">다른 반 기록은 볼 수만 있어요. 수정·삭제 권한이 없어요.</div>'}
      <div class="row"><button class="btn primary" data-save="${esc(r.id)}" ${dis}>저장</button><button class="btn danger" data-del="${esc(r.id)}" ${dis}>삭제</button></div></aside></div>`;
  }
  const closeDetail = () => { drawerRoot.innerHTML = ''; };
  async function saveDetail(id) {
    const cur = await DB.get('records', id);
    if (!cur || !editable(cur.classId)) { K.toast('수정 권한이 없어요.'); return; }
    const now = Date.now(), memo = document.getElementById('d-memo').value.trim() || null, rev = document.getElementById('d-rev').checked;
    Object.assign(cur, {
      editedTranscript: document.getElementById('d-edit').value.trim() || null,
      organismName: document.getElementById('d-org').value.trim() || null,
      memo, memoAt: memo !== cur.memo ? (memo ? now : null) : cur.memoAt,
      areas: [...document.querySelectorAll('input[name=area]:checked')].map(i => i.value),
      reviewed: rev, reviewedAt: rev ? (cur.reviewed ? cur.reviewedAt : now) : null,
      updatedAt: now, updatedBy: T.me.id
    });
    try { await DB.put('records', cur); K.toast('저장했어요'); } catch (e) { K.toast('저장하지 못했어요. 다시 해 주세요.'); }
  }
  async function deleteRecord(id) {
    const cur = await DB.get('records', id);
    if (!cur || !editable(cur.classId)) { K.toast('삭제 권한이 없어요.'); return; }
    const ok = await K.confirmBox({ title: '기록을 삭제할까요?', msg: `${cur.childName}의 ${K.dateLine(cur.observationDate)} 기록과 연결된 사진·녹음이 함께 삭제돼요. 되돌릴 수 없어요.`, yes: '삭제', no: '취소' });
    if (!ok) return;
    try {
      for (const ref of [cur.photoRef, cur.thumbRef, cur.audioRef]) if (ref) await DB.del('record_files', ref);
      await DB.del('records', id); closeDetail(); K.toast('삭제했어요');
    } catch (e) { K.toast('삭제하지 못했어요.'); }
  }

  /* ---------- T3 아이별 기록 ---------- */
  function viewKids(v) {
    if (T.t3child && !childOf(T.t3child)) T.t3child = null;
    const sel = T.t3child ? childOf(T.t3child) : null;
    const recs = sel ? T.records.filter(r => r.childId === sel.id) : [];
    const byDate = {}; recs.forEach(r => { (byDate[r.observationDate] = byDate[r.observationDate] || []).push(r); });
    const dates = Object.keys(byDate).sort().reverse();
    v.innerHTML = `<div class="split"><div class="klist">${T.classes.map(c => `<h4>${K.symbolEmoji(c.symbol)} ${esc(c.name)}</h4>
      ${T.children.filter(k => k.classId === c.id).map(k => `<button data-kid="${esc(k.id)}" class="${T.t3child === k.id ? 'on' : ''}">${K.animalOf(k.animal).emoji} ${esc(k.name)}${k.active ? '' : ' <span class="badge">비활성</span>'}</button>`).join('') || '<div class="empty" style="padding:6px">원아 없음</div>'}`).join('')}</div>
      <div>${sel ? `<div class="panel"><b>${K.animalOf(sel.animal).emoji} ${esc(sel.name)}</b> · ${esc((clsOf(sel.classId) || {}).name || '')} · 기록 ${recs.length}건</div>
        ${dates.length ? dates.map(d => `<div class="dayh">${esc(K.dateLine(d))}</div><div class="cards">${byDate[d].map(recordCard).join('')}</div>`).join('') : '<p class="empty">아직 기록이 없어요.</p>'}`
        : '<p class="empty">왼쪽에서 아이를 골라 주세요.</p>'}</div></div>`;
  }

  /* ---------- T4 원아 관리 ---------- */
  function viewManage(v) {
    const counts = {}; T.records.forEach(r => { counts[r.childId] = (counts[r.childId] || 0) + 1; });
    const canAdd = T.classes.some(c => editable(c.id));
    v.innerHTML = `<div class="top" style="margin-bottom:8px"><span class="hint">실제 유아 얼굴 사진은 등록하지 않아요. 동물 친구로 구분해요.</span>
      <button class="btn primary" data-add ${canAdd ? '' : 'disabled'}>＋ 원아 등록</button></div>
      <table><thead><tr><th>동물</th><th>이름</th><th>반</th><th>기록 수</th><th>상태</th><th></th></tr></thead><tbody>
      ${T.children.map(c => { const a = K.animalOf(c.animal), cl = clsOf(c.classId), ed = editable(c.classId);
        return `<tr class="${c.active ? '' : 'off'}"><td style="font-size:26px">${a.emoji} <span style="font-size:13px">${a.name}</span></td><td>${esc(c.name)}</td><td>${cl ? K.symbolEmoji(cl.symbol) + ' ' + esc(cl.name) : ''}</td><td>${counts[c.id] || 0}</td>
        <td>${c.active ? '활성' : '비활성'}</td><td><button class="btn sm" data-edit="${esc(c.id)}" ${ed ? '' : 'disabled'}>수정·반 이동</button>
        <button class="btn sm ${c.active ? 'danger' : ''}" data-toggle="${esc(c.id)}" ${ed ? '' : 'disabled'}>${c.active ? '비활성화' : '다시 활성화'}</button></td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">원아가 없어요.</td></tr>'}
      </tbody></table><p class="hint" style="margin-top:10px">비활성화해도 지난 기록은 그대로 남아요. 반을 옮겨도 이전 기록의 반은 바뀌지 않아요.</p>`;
  }
  async function childForm(child) {
    const classes = T.classes.filter(c => editable(c.id));
    if (!classes.length) return;
    let selAnimal = child ? child.animal : '';
    const m = K.modal(`<h2>${child ? '원아 수정' : '원아 등록'}</h2>
      <label>이름<input type="text" id="cf-name" value="${esc(child ? child.name : '')}" maxlength="20"></label>
      <label>반<select id="cf-class">${classes.map(c => `<option value="${esc(c.id)}" ${child && child.classId === c.id ? 'selected' : ''}>${K.symbolEmoji(c.symbol)} ${esc(c.name)}</option>`).join('')}</select></label>
      <div><div style="font-size:14px;color:#4b5b56;margin-bottom:4px">동물 친구 (같은 반 활성 원아와 겹치지 않아요)</div><div class="animals" id="cf-animals"></div></div>
      <p class="hint" id="cf-hint" style="display:none"></p><p class="err" id="cf-err" role="alert"></p>
      <div class="modal-actions"><button data-x="cancel">취소</button><button class="btn-yes" data-x="ok">저장</button></div>`);
    const classSel = m.el.querySelector('#cf-class');
    const drawAnimals = async () => {
      const cid = classSel.value;
      const all = await DB.all('children');
      const taken = new Set(all.filter(c => c.classId === cid && c.active && (!child || c.id !== child.id)).map(c => c.animal));
      if (taken.has(selAnimal)) selAnimal = '';
      m.el.querySelector('#cf-animals').innerHTML = K.ANIMALS.map(a => `<label class="${taken.has(a.id) ? 'taken' : ''} ${selAnimal === a.id ? 'sel' : ''}" data-an="${a.id}" title="${taken.has(a.id) ? '이미 사용 중' : a.name}"><span class="em">${a.emoji}</span>${a.name}</label>`).join('');
      m.el.querySelectorAll('[data-an]').forEach(l => l.onclick = () => { if (l.classList.contains('taken')) return; selAnimal = l.dataset.an; drawAnimals(); });
      const hint = m.el.querySelector('#cf-hint'), n = taken.size + (child && child.active && child.classId === cid ? 1 : 0);
      if (taken.size >= K.ANIMALS.length) { hint.style.display = 'block'; hint.textContent = '이 반은 동물 20종을 모두 썼어요. 새 캐릭터를 추가해야 해요.'; }
      else if (n >= 17) { hint.style.display = 'block'; hint.textContent = `이 반 활성 원아가 ${n}명이에요. 20명을 넘기 전에 동물 캐릭터를 추가해 주세요.`; }
      else hint.style.display = 'none';
    };
    classSel.onchange = drawAnimals; await drawAnimals();
    m.el.addEventListener('click', async e => {
      const b = e.target.closest('[data-x]'); if (!b) return;
      if (b.dataset.x === 'cancel') { m.close(); return; }
      const err = m.el.querySelector('#cf-err'), name = m.el.querySelector('#cf-name').value.trim(), cid = classSel.value;
      if (!name) { err.textContent = '이름을 적어 주세요.'; return; }
      if (!selAnimal) { err.textContent = '동물 친구를 골라 주세요.'; return; }
      if (!editable(cid)) { err.textContent = '이 반을 수정할 권한이 없어요.'; return; }
      const dup = (await DB.all('children')).some(c => c.classId === cid && c.active && c.animal === selAnimal && (!child || c.id !== child.id));
      if (dup && (!child || child.active)) { err.textContent = '같은 반에 이미 있는 동물이에요. 다른 동물을 골라 주세요.'; drawAnimals(); return; }
      try {
        const doc = child ? Object.assign({}, child, { name, classId: cid, animal: selAnimal })
          : { id: 'c' + K.uuid().slice(0, 8), classId: cid, name, animal: selAnimal, color: K.PASTELS[Math.floor(Math.random() * K.PASTELS.length)], active: true, createdAt: Date.now() };
        await DB.put('children', doc); m.close(); K.toast('저장했어요');
      } catch (er) { err.textContent = '저장하지 못했어요. 다시 해 주세요.'; }
    });
  }
  async function toggleChild(id) {
    const c = childOf(id); if (!c || !editable(c.classId)) return;
    if (c.active) {
      const ok = await K.confirmBox({ title: '비활성화할까요?', msg: `${c.name}은(는) 아이용 앱 명단에서 사라져요. 지난 기록은 그대로 남아요.`, yes: '비활성화', no: '취소' });
      if (!ok) return;
    } else {
      const dup = (await DB.all('children')).some(x => x.id !== c.id && x.classId === c.classId && x.active && x.animal === c.animal);
      if (dup) { K.toast('같은 반에 같은 동물이 있어요. 수정에서 동물을 바꿔 주세요.', 4000); return; }
    }
    try { await DB.put('children', Object.assign({}, c, { active: !c.active })); } catch (e) { K.toast('저장하지 못했어요.'); }
  }

  /* ---------- T5 반 관리 · 기기 ---------- */
  function viewClasses(v) {
    const now = Date.now();
    v.innerHTML = `<div class="panel"><h3>반 설정</h3><table><thead><tr><th>상징</th><th>반 이름</th><th>담당 교사</th><th></th></tr></thead><tbody>
      ${T.classes.map(c => { const ed = editable(c.id); const ts = T.teachers.filter(t => t.classIds.includes(c.id));
        return `<tr><td><select data-sym="${esc(c.id)}" ${ed ? '' : 'disabled'}>${Object.keys(K.SYMBOL_EMOJI).map(s => `<option value="${s}" ${c.symbol === s ? 'selected' : ''}>${K.SYMBOL_EMOJI[s]}</option>`).join('')}</select></td>
        <td><input type="text" data-cname="${esc(c.id)}" value="${esc(c.name)}" ${ed ? '' : 'disabled'} maxlength="12"></td>
        <td>${ts.map(t => `<span class="chip">${esc(t.email)}</span>`).join('') || '-'}</td>
        <td><button class="btn sm primary" data-csave="${esc(c.id)}" ${ed ? '' : 'disabled'}>저장</button></td></tr>`; }).join('')}</tbody></table>
      <p class="hint" style="margin-top:8px">담당 교사 지정과 전체 열람 권한은 서버에서만 바꿀 수 있어요. 반 이름을 바꿔도 지난 기록의 반 ID는 그대로예요.</p></div>
      <div class="panel"><h3>승인된 기기</h3><p class="hint">새 기기 승인은 아이용 앱(kid.html)에서 선생님 로그인으로 해요.</p>
      <table><thead><tr><th>기기</th><th>허용 반</th><th>만료</th><th>상태</th><th></th></tr></thead><tbody>
      ${T.sessions.map(s => { const live = s.active && s.expiresAt > now; const can = s.approvedBy === T.me.id || s.classIds.every(editable);
        return `<tr class="${live ? '' : 'off'}"><td>${esc(s.label || s.id.slice(0, 8))}</td><td>${s.classIds.map(id => esc((clsOf(id) || {}).name || id)).join(', ')}</td>
        <td>${new Date(s.expiresAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</td><td>${live ? '사용 중' : '종료'}</td>
        <td>${live ? `<button class="btn sm danger" data-revoke="${esc(s.id)}" ${can ? '' : 'disabled'}>승인 취소</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="5" class="empty">승인된 기기가 없어요.</td></tr>'}</tbody></table></div>`;
  }

  /* ---------- 이벤트 ---------- */
  app.addEventListener('click', async e => {
    const q = s => e.target.closest(s);
    let el;
    if ((el = q('[data-nav]'))) { if (el.dataset.nav === 'logout') return logout(); T.view = el.dataset.nav; renderView(); return; }
    if ((el = q('[data-fclass]'))) { T.f.classId = el.dataset.fclass; T.f.childId = ''; renderView(); return; }
    if ((el = q('[data-range]'))) { setRange(el.dataset.range); renderView(); return; }
    if ((el = q('[data-open]'))) { openDetail(el.dataset.open); return; }
    if ((el = q('[data-kid]'))) { T.t3child = el.dataset.kid; renderView(); return; }
    if (q('[data-add]')) { childForm(null); return; }
    if ((el = q('[data-edit]'))) { childForm(childOf(el.dataset.edit)); return; }
    if ((el = q('[data-toggle]'))) { toggleChild(el.dataset.toggle); return; }
    if ((el = q('[data-csave]'))) {
      const id = el.dataset.csave, c = clsOf(id); if (!c || !editable(id)) return;
      const name = document.querySelector(`[data-cname="${CSS.escape(id)}"]`).value.trim(), sym = document.querySelector(`[data-sym="${CSS.escape(id)}"]`).value;
      if (!name) { K.toast('반 이름을 적어 주세요.'); return; }
      try { await DB.put('classes', Object.assign({}, c, { name, symbol: sym })); K.toast('저장했어요'); } catch (er) { K.toast('저장하지 못했어요.'); }
      return;
    }
    if ((el = q('[data-revoke]'))) {
      const s = await DB.get('device_sessions', el.dataset.revoke); if (!s) return;
      if (!(s.approvedBy === T.me.id || s.classIds.every(editable))) { K.toast('권한이 없어요.'); return; }
      if (await K.confirmBox({ title: '기기 승인을 취소할까요?', msg: '이 기기는 다시 선생님 확인을 해야 써요.', yes: '취소하기', no: '닫기' })) {
        try { await DB.put('device_sessions', Object.assign({}, s, { active: false })); } catch (er) { K.toast('저장하지 못했어요.'); }
      }
    }
  });
  app.addEventListener('change', e => {
    const el = e.target.closest('[data-f]'); if (!el) return;
    T.f[el.dataset.f] = el.value;
    if (T.f.from && T.f.to && T.f.from > T.f.to) { if (el.dataset.f === 'from') T.f.to = T.f.from; else T.f.from = T.f.to; }
    renderView();
  });
  drawerRoot.addEventListener('click', e => {
    const z = e.target.closest('[data-zoom]'); if (z) { window.open(z.dataset.zoom, '_blank'); return; }
    if (e.target.closest('[data-close]') || e.target.id === 'dback') { closeDetail(); return; }
    let el;
    if ((el = e.target.closest('[data-save]'))) saveDetail(el.dataset.save);
    if ((el = e.target.closest('[data-del]'))) deleteRecord(el.dataset.del);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDetail(); });

  /* 실시간 반영: 아이용 앱이 저장하면 BroadcastChannel로 알려 준다 */
  let rt = null;
  DB.subscribe(() => {
    if (!T.me) return;
    clearTimeout(rt);
    rt = setTimeout(async () => {
      const ae = document.activeElement;
      if (ae && ['INPUT', 'TEXTAREA'].includes(ae.tagName) && document.getElementById('view') && document.getElementById('view').contains(ae) && ae.type !== 'date') return;
      try {
        const me = await DB.get('teachers', T.me.id);
        if (!me || !me.active) { logout(); return; }
        T.me = me; await refresh(); renderView();
      } catch (e) { console.error(e); }
    }, 200);
  });
  /* 자정이 지나면 날짜 표시를 갱신 */
  let lastDay = today();
  setInterval(() => {
    const el = document.getElementById('tdate'); if (el) el.textContent = K.dateLine();
    if (today() !== lastDay) { const wasToday = T.f.from === lastDay && T.f.to === lastDay; lastDay = today(); if (wasToday) { T.f.from = T.f.to = lastDay; } if (T.me) renderView(); }
  }, 30000);

  (async function init() {
    await K.ready;
    const uid = sessionStorage.getItem(UKEY);
    const me = await K.currentTeacher();
    if (me && me.active) { T.me = me; T.f.from = T.f.to = today(); await refresh(); shell(); } else loginView();
  })().catch(e => { console.error(e); app.innerHTML = '<p class="empty">앱을 시작하지 못했어요. 이 브라우저에서 저장소(IndexedDB)를 쓸 수 있는지 확인해 주세요.</p>'; });
})();
