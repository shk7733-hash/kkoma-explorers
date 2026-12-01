# 꼬마 탐험대 — 웹앱 (HTML · CSS · JavaScript)

PRD 8차 통합 수정본을 바탕으로 만든 **Firebase 연결 전 시연 버전**입니다.
설치할 패키지는 없습니다.

## 실행

같은 주소에서 두 앱이 열려야 데이터를 함께 씁니다. 이 폴더에서:

```bash
python3 -m http.server 8000
```

- 시작: http://localhost:8000/
- 아이용: http://localhost:8000/kid.html
- 선생님용: http://localhost:8000/teacher.html

카메라·마이크는 HTTPS 또는 localhost에서만 동작합니다. 태블릿 실기기 테스트는 HTTPS로 배포한 주소에서 하세요.

## 시연 순서

1. `kid.html` → 선생님 확인(`love@demo.kr` / `demo1234`) → 반 선택 → 기기 승인
2. 반 → 동물 친구 → 새 관찰 → 사진, 녹음, 감정 → 일지 저장
3. 다른 탭에서 `teacher.html` 로그인 → 오늘의 기록에 실시간으로 카드가 나타남 → 카드를 눌러 상세·메모·확인·삭제

## 파일

| 파일 | 역할 |
|---|---|
| `common.js` | 모의 Firestore(IndexedDB), 시드, 날짜(Asia/Seoul), 사진 압축, 음성 안내, 모달 |
| `kid.html/css/js` | 아이용 A0~A9 |
| `teacher.html/css/js` | 선생님용 T1~T5 |

컬렉션과 필드 이름은 PRD 6장과 같습니다: `classes, teachers, children, records, record_files, device_sessions`.

## PRD 대비 구현 상태

구현됨(코드 작성 완료): F1~F14, F16, F17 흐름, F15 음성 안내·새싹 달력.
**실제 브라우저·기기에서 아직 테스트하지 않았습니다.** PRD 17장 체크리스트는 모두 "미검증"으로 남아 있습니다.

## 시연용 대역 (배포 전에 반드시 교체)

| 지금 | 배포 시 |
|---|---|
| IndexedDB (`KK.DB`) | Firestore + Firestore Rules |
| `kid.js`의 `api` 객체 | Cloud Functions 등 제한 API (같은 검사를 서버에서 다시) |
| `record_files.blob` | Google Drive 비공개 파일 + 권한 검증 후 전달 |
| 교사 로그인(해시 비교) | Firebase Authentication (이메일·Google) |
| 기기 세션(localStorage id) | 서버가 발급·검증하는 제한 세션 |
| 받아쓰기: 녹음 중 브라우저 음성인식(Chrome 계열) | 서버의 Gemini 호출. `common.js`의 `GEMINI_ENDPOINT`에 주소를 넣으면 녹음 파일을 POST하고 `{text}`를 받음 |
| 동물 이모지 | 3D 클레이 동물 20종 에셋 |

## 내가 정한 가정 (PRD에서 미정이던 것)

- 오늘 기록은 바로 보고, **지난 기록은 담당 교사 재인증 후 10분간** 열람
- 기기 승인 세션 12시간, 승인 시 "음성 외부 AI 처리 동의 확인"을 체크해야 받아쓰기 실행
- 사진은 필수, 감정·이야기는 선택, 생물 이름·메모·누리과정은 교사가 입력
- 교사 삭제 시 연결 사진·녹음도 함께 삭제
- 녹음 최종 저장소·받아쓰기 게시 공간·보존 기간은 PRD대로 **확정 전**이며, 지금은 이 브라우저 안에만 저장

## 알려진 한계

- iPhone Safari에서는 녹음 중 음성인식이 동시에 동작하지 않을 수 있어 받아쓰기가 "실패"로 나올 수 있음(원본 녹음은 보존)
- 녹음 형식(audio/mp4, audio/webm)이 교사 PC 브라우저에서 재생되는지 실기기 확인 필요
- 두 앱의 데이터 공유는 같은 브라우저·같은 주소에서만 가능(서로 다른 기기 간 공유는 Firebase 연결 후)
