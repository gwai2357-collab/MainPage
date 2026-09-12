// 💡 다국어 캡션 헬퍼. content.json/texts.json/flipbook.json의 caption/detailCaption은 전부
// { ko, en } 객체 스키마다(flipbook.json도 확인 결과 이미 마이그레이션되어 있었음) — 다만 혹시
// 미래에 문자열 값이 섞여 들어오는 실수를 대비해 문자열도 안전하게 통과시키는 폴백은 유지한다.
// 💡 언어 선택 지속성 — box_char_position_ratio와 동일한 패턴(try/catch로 감싸 프라이빗
// 브라우징 등 localStorage 접근이 막힌 환경에서도 조용히 기본값 'ko'로 폴백)으로 마지막 선택을
// 기억한다. sketch.js의 setup()이 이 값을 그대로 읽어(LiquidText 초기 언어 등) 쓰므로, 반드시
// main.js가 sketch.js보다 먼저 로드되는 현재 스크립트 순서(index.html) 안에서, 그리고 동기적으로
// (DOMContentLoaded를 기다리지 않고) 여기서 즉시 복원해야 한다.
window.currentLang = 'ko';
try {
    const savedLang = localStorage.getItem('lang_preference');
    if (savedLang === 'ko' || savedLang === 'en') {
        window.currentLang = savedLang;
    }
} catch (e) { /* localStorage 접근 불가 — 기본값 'ko' 유지 */ }

// 💡 <html lang="..."> 속성 — 스크린리더 발음/브라우저 자동번역 프롬프트/SEO가 참조한다.
// 언어를 바꾸는 모든 지점(최초 로드 복원 포함)에서 함께 갱신해야 실제 표시 언어와 어긋나지 않는다.
window.applyDocumentLangAttr = function() {
    document.documentElement.lang = window.currentLang === 'en' ? 'en' : 'ko';
};
window.applyDocumentLangAttr();

// 💡 alert() 등 DOM에 상주하지 않는 일회성 문자열(전송 실패 메시지 등)을 위한 간단한 헬퍼.
// data-i18n-* 속성은 "지금 페이지에 있는" 요소에만 쓸 수 있어서, 이런 임시 문자열은 못 다룬다.
window.t = function(ko, en) {
    return window.currentLang === 'en' ? en : ko;
};

// 💡 정적 DOM 문자열의 한/영 전환 — HTML에 data-i18n-en(텍스트) / data-i18n-placeholder-en
// (입력창 placeholder) / data-i18n-title-en(title+aria-label 동시) 속성으로 영문을 미리
// 박아두면, 최초 호출 때 "지금 보이는 값"(항상 한국어 원문)을 자동으로 -ko 캐시에 저장해두고
// 언어에 맞는 값으로 갈아 끼운다 — 이후 몇 번을 다시 불러도 같은 두 값 사이를 오갈 뿐이다.
window.applyLangText = function() {
    const lang = window.currentLang;
    document.querySelectorAll('[data-i18n-en]').forEach(el => {
        if (el.dataset.i18nKo === undefined) el.dataset.i18nKo = el.textContent;
        el.textContent = lang === 'en' ? el.dataset.i18nEn : el.dataset.i18nKo;
    });
    document.querySelectorAll('[data-i18n-placeholder-en]').forEach(el => {
        if (el.dataset.i18nPlaceholderKo === undefined) el.dataset.i18nPlaceholderKo = el.placeholder;
        el.placeholder = lang === 'en' ? el.dataset.i18nPlaceholderEn : el.dataset.i18nPlaceholderKo;
    });
    document.querySelectorAll('[data-i18n-title-en]').forEach(el => {
        if (el.dataset.i18nTitleKo === undefined) el.dataset.i18nTitleKo = el.title;
        const val = lang === 'en' ? el.dataset.i18nTitleEn : el.dataset.i18nTitleKo;
        el.title = val;
        el.setAttribute('aria-label', val);
    });
    // 💡 자동재생 버튼은 title이 재생 상태에 따라 매번 바뀌는 동적 값이라 위 data-i18n-title-en
    // 캐시 방식과는 별도로 다룬다(아래 자동재생 토글 핸들러 참고) — 언어가 바뀐 순간에도 지금
    // 상태에 맞는 문구로 즉시 갱신.
    const autoplayBtn = document.getElementById('autoplay-btn');
    if (autoplayBtn) {
        const label = window.t(window.isAutoPlaying ? '일시정지' : '자동 재생', window.isAutoPlaying ? 'Pause' : 'Auto-play');
        autoplayBtn.title = label;
        autoplayBtn.setAttribute('aria-label', label);
    }
};

// ================= 한/영 전환 =================
// 💡 버튼에는 항상 "지금 눌러서 바뀔 언어"를 표시한다 — 평소(한국어) "EN"(누르면 영문으로),
// 누른 뒤(영문) "KO"(누르면 다시 한국어로).
document.addEventListener('DOMContentLoaded', () => {
    const langBtn = document.getElementById('lang-toggle-btn');
    if (!langBtn) return;

    // 💡 localStorage에서 복원된 언어가 'en'이면, 버튼 라벨(HTML엔 항상 "EN"으로 하드코딩되어
    // 있음)과 정적 문구/캔버스 흘러다니는 텍스트도 페이지가 뜨자마자 그 상태에 맞게 한 번
    // 맞춰줘야 한다 — 안 그러면 currentLang은 'en'인데 화면은 한국어로 보이는 불일치가 생긴다.
    if (window.currentLang === 'en') {
        langBtn.textContent = 'KO';
        window.applyLangText();
        if (typeof window.refreshLiquidTextLanguage === 'function') {
            window.refreshLiquidTextLanguage();
        }
    }

    langBtn.addEventListener('click', () => {
        window.currentLang = window.currentLang === 'ko' ? 'en' : 'ko';
        langBtn.textContent = window.currentLang === 'ko' ? 'EN' : 'KO';
        window.applyLangText();
        window.applyDocumentLangAttr();
        try { localStorage.setItem('lang_preference', window.currentLang); } catch (e) { /* 무시 */ }
        // 💡 메인 화면에 흘러다니는 장문 텍스트(LiquidText)는 DOM이 아니라 p5 캔버스에 직접
        // 그려서 위 data-i18n 방식이 안 닿는다 — sketch.js가 노출하는 별도 함수로 갱신.
        if (typeof window.refreshLiquidTextLanguage === 'function') {
            window.refreshLiquidTextLanguage();
        }
    });
});

// 💡 우하단 햄버거 메뉴 — 기존에 하단에 나열돼 있던 다섯 버튼(모드 전환/언어/카메라/자동재생/
// 사운드)을 평소엔 숨겨두고, 햄버거 버튼을 누르면 왼쪽으로 펼쳐진다(커튼 효과는 CSS
// transform/opacity 트랜지션, style.css의 #hamburger-menu-panel 참고). 다시 누르거나 버튼/패널
// 바깥(캔버스 등)을 탭해도 접혀 사라진다.
document.addEventListener('DOMContentLoaded', () => {
    const hamburgerBtn = document.getElementById('hamburger-menu-btn');
    const hamburgerPanel = document.getElementById('hamburger-menu-panel');
    if (!hamburgerBtn || !hamburgerPanel) return;

    function setMenuOpen(isOpen) {
        hamburgerPanel.classList.toggle('open', isOpen);
        hamburgerBtn.classList.toggle('active', isOpen);
        hamburgerBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }

    hamburgerBtn.addEventListener('click', () => {
        setMenuOpen(!hamburgerPanel.classList.contains('open'));
    });

    // 💡 pointerdown을 document 레벨(캡처 아님, 버블 단계)에서 들어서 버튼/패널 바깥 어디를
    // 눌러도(캔버스 위 p5 터치 핸들러가 preventDefault해도 버블링 자체는 막지 않음) 감지한다.
    // 열려있지 않을 때는 아무 일도 안 하므로 평소 클릭/터치 성능에 영향 없다.
    document.addEventListener('pointerdown', (event) => {
        if (!hamburgerPanel.classList.contains('open')) return;
        if (event.target.closest('#hamburger-menu-btn, #hamburger-menu-panel')) return;
        setMenuOpen(false);
    });
});

// 💡 기본 진입 상태를 다크모드로 — index.html/wip.html 둘 다 main.js를 (다른 스크립트보다) 먼저
// 로드하므로 여기가 이 값의 유일한 초기화 지점이다(sketch.js/wip.js는 그냥 읽기만 함). HTML의
// <body class="dark-mode">/#dark-mode-toggle-btn.active 초기 마크업과 반드시 같은 상태로 맞춰야
// 아래 다크 모드 토글 핸들러의 최초 클릭이 "끄기"로 정확히 동작한다.
window.isDarkMode = true;
window.getLocalizedText = function(value) {
    if (typeof value === 'string') return value; // 마이그레이션 전 문자열 데이터 호환
    if (value && typeof value === 'object') {
        let lang = window.currentLang || 'ko';
        let localized = value[lang];
        // 💡 [정상 동작, 버그 아님] en 캡션이 아직 안 채워진 항목(현재 content.json 대부분이
        // 이 상태 — 실제 작품 설명 입력이 진행 중)은 영문 모드에서도 한국어 원문이 그대로
        // 보인다. 이건 의도된 폴백이다 — "번역 안 된 항목은 빈 화면보다 원문이 낫다"는 원칙.
        // en이 실제로 채워지면 자동으로 그쪽이 우선 노출된다.
        if (typeof localized === 'string' && localized.trim() !== '') return localized;
        return value.ko || ''; // 현재 언어에 값이 없으면 ko로 폴백
    }
    return '';
};

// 방명록 팝업 열기/닫기
function openGuestbookPopup() {
    document.getElementById('guestbookPopup').style.display = 'flex';
}

function closeGuestbookPopup() {
    document.getElementById('guestbookPopup').style.display = 'none';
    document.getElementById('nicknameInput').value = '';
    document.getElementById('commentInput').value = '';
}

// 💌 편지 캐릭터 - 피드백 팝업 열기/닫기 (방명록과 완전히 별개)
function openFeedbackPopup() {
    document.getElementById('feedbackPopup').style.display = 'flex';
}

function closeFeedbackPopup() {
    document.getElementById('feedbackPopup').style.display = 'none';
    document.getElementById('feedbackNicknameInput').value = '';
    document.getElementById('feedbackCommentInput').value = '';
}

// Make.com으로 댓글 쏘기 (조약돌 - 방명록)
async function submitComment() {
    const nickname = document.getElementById('nicknameInput').value.trim();
    const comment = document.getElementById('commentInput').value.trim();

    if (!nickname || !comment) {
        alert(window.t("닉네임과 댓글을 모두 입력해 주세요!", "Please fill in both nickname and comment!"));
        return;
    }

    // 작성하신 Make.com 웹훅 주소
    const webhookUrl = 'https://hook.us2.make.com/m5w1ac79jku4xaptesullimwrs281prx';
    const payload = { type: 'guestbook', nickname: nickname, comment: comment };

    try {
        const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (response.ok) {
            alert(window.t("댓글이 성공적으로 전달되었습니다!", "Your comment was sent successfully!"));
            closeGuestbookPopup();
        } else {
            alert(window.t("서버 오류로 전송에 실패했습니다.", "A server error prevented sending."));
        }
    } catch (error) {
        console.error('전송 에러:', error);
        alert(window.t("인터넷 연결 등을 확인해 주세요.", "Please check your internet connection."));
    }
}

// 💌 Make.com으로 피드백 쏘기 (편지 - 피드백, 방명록과 별개)
async function submitFeedback() {
    const nickname = document.getElementById('feedbackNicknameInput').value.trim();
    const comment = document.getElementById('feedbackCommentInput').value.trim();

    if (!comment) {
        alert(window.t("피드백 내용을 입력해 주세요!", "Please enter your feedback!"));
        return;
    }

    // ⚠️ 임시로 방명록과 같은 웹훅 주소를 사용 중입니다.
    //    Make.com에 피드백 전용 시나리오를 따로 만드셨다면 이 주소를 교체해주세요.
    const webhookUrl = 'https://hook.us2.make.com/m5w1ac79jku4xaptesullimwrs281prx';
    const payload = { type: 'feedback', nickname: nickname || '익명', comment: comment };

    try {
        const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (response.ok) {
            alert(window.t("피드백이 성공적으로 전달되었습니다!", "Your feedback was sent successfully!"));
            closeFeedbackPopup();
        } else {
            alert(window.t("서버 오류로 전송에 실패했습니다.", "A server error prevented sending."));
        }
    } catch (error) {
        console.error('전송 에러:', error);
        alert(window.t("인터넷 연결 등을 확인해 주세요.", "Please check your internet connection."));
    }
}
// ================= 사진 상세 보기 모달 제어 =================
function openImageModal(imageSrc, captionText) {
    const modal = document.getElementById('image-detail-modal');
    const imgElem = document.getElementById('detail-modal-img');
    const captionElem = document.getElementById('detail-modal-caption');

    // 클릭한 사진의 경로와 캡션을 모달창에 삽입
    imgElem.src = imageSrc;
    let localizedCaption = captionText ? window.getLocalizedText(captionText) : '';
    // 💡 캡션이 아예 없는 항목(명함 등)은 "설명이 없습니다" 대체 문구 대신 캡션 영역 자체를 숨긴다.
    if (localizedCaption) {
        captionElem.innerText = localizedCaption;
        captionElem.style.display = '';
    } else {
        captionElem.style.display = 'none';
    }

    // 모달창 띄우기
    modal.style.display = 'flex';
}

function closeImageModal() {
    document.getElementById('image-detail-modal').style.display = 'none';
}

// ================= 커스텀 커서 제어 =================
// 💡 커스텀 커서는 이제 HTML 원(div)이 아니라 p5 캔버스가 매 프레임 손 모양을 직접 그리는
// 방식으로 바뀌었다(js/CustomCursor.js). 위치는 p5의 mouseX/mouseY가 이미 담당하므로,
// 여기서는 "지금 어떤 상태를 그려야 하는지"를 나타내는 전역 플래그만 관리한다.
window.isCursorActive = false;        // mousedown 중 → fist
window.isCursorHoveringUI = false;    // DOM 버튼/링크/타이틀 호버 중 → pointer
window.isCursorHoveringCanvas = false; // p5 캔버스 내부(사진/캐릭터 등) 호버 중 → pointer

document.addEventListener('DOMContentLoaded', () => {
    // 💡 커스텀 커서는 마우스 전용 개념이다. 터치 기기에는 애초에 "커서"가 없으므로
    // 리스너 자체를 달지 않는다(CustomCursor.draw()도 isTouchDevice면 그리지 않음 — 이중 방어).
    if (window.isTouchDevice) return;

    // 1. 마우스 클릭 상태 (Active)
    document.addEventListener('mousedown', () => { window.isCursorActive = true; });
    document.addEventListener('mouseup', () => { window.isCursorActive = false; });

    // 2. HTML 요소 (버튼, 링크, 타이틀 등) 호버 감지
    const interactiveHTML = document.querySelectorAll('button, a, #main-title, .mode-toggle-option');
    interactiveHTML.forEach(el => {
        el.addEventListener('mouseenter', () => { window.isCursorHoveringUI = true; });
        el.addEventListener('mouseleave', () => { window.isCursorHoveringUI = false; });
    });
});

// ================= 좌상단 타이틀 클릭 시 메인 화면으로 이동 =================
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('#main-title').forEach(titleEl => {
        titleEl.style.cursor = 'pointer';
        titleEl.addEventListener('click', () => {
            // 이미 메인 화면(index.html)이면 불필요한 새로고침을 하지 않는다
            const path = window.location.pathname;
            const isOnIndex = path.endsWith('index.html') || path === '/' || path.endsWith('/MainPage/') || path.endsWith('/MainPage');
            if (!isOnIndex) {
                window.location.href = 'index.html';
            }
        });
    });
});

// ================= 다크 모드 토글 =================
document.addEventListener('DOMContentLoaded', () => {
    const darkBtn = document.getElementById('dark-mode-toggle-btn');
    if (darkBtn) {
        darkBtn.addEventListener('click', () => {
            window.isDarkMode = !window.isDarkMode;
            darkBtn.classList.toggle('active', window.isDarkMode);
            document.body.classList.toggle('dark-mode', window.isDarkMode);
            // 💡 다크모드가 켜지는 시점에만(꺼질 때는 불필요) srcPathDark 이미지들을 그제서야 불러온다
            if (window.isDarkMode && typeof window.loadDarkImagesForCurrentItems === 'function') {
                window.loadDarkImagesForCurrentItems();
            }
        });
    }
});

// ================= 자동 재생(오토플레이) 토글 =================
// 💡 실제 자동 스크롤 동작은 sketch.js의 draw()가 window.isAutoPlaying 플래그를 보고 수행한다 —
// 여기서는 버튼 상태(아이콘 전환)와 플래그 토글만 담당.
window.isAutoPlaying = false;
document.addEventListener('DOMContentLoaded', () => {
    const autoplayBtn = document.getElementById('autoplay-btn');
    if (autoplayBtn) {
        autoplayBtn.addEventListener('click', () => {
            window.isAutoPlaying = !window.isAutoPlaying;
            autoplayBtn.classList.toggle('active', window.isAutoPlaying);
            const label = window.t(window.isAutoPlaying ? '일시정지' : '자동 재생', window.isAutoPlaying ? 'Pause' : 'Auto-play');
            autoplayBtn.title = label;
            autoplayBtn.setAttribute('aria-label', label);
        });
    }
});

// p5.js(sketch.js)에서 커서 상태를 바꿀 수 있도록 전역 함수 유지 — 호출부(setCursorHover 호출 지점들)는
// 그대로 두고, 내부 구현만 DOM 클래스 토글에서 CustomCursor가 읽는 상태 플래그로 교체했다.
window.setCursorHover = function(isHovering) {
    window.isCursorHoveringCanvas = !!isHovering;
};

// 💡 페이지 이동(index.html ↔ wip.html)은 각각 새 문서라 <audio>도 매번 새로 시작되므로, 완전히
// 끊김 없는 재생은 원천적으로 불가능하다 — 대신 재생 위치/재생 여부를 localStorage에 계속
// 기록해뒀다가 다음 페이지가 뜨자마자 그 위치에서 이어서 재생을 시도해, 최대한 끊기지 않고
// 이어지는 것처럼 느껴지게 한다("페이지를 넘어가도 배경음이 끊기지 않도록" 요청 반영).
const BGM_STATE_KEY = 'bgm_state';

document.addEventListener('DOMContentLoaded', () => {
    const bgm = document.getElementById('bgm');
    const soundBtn = document.getElementById('sound-toggle-btn');

    if (!bgm || !soundBtn) {
        console.error("오디오 태그(#bgm) 또는 사운드 버튼(#sound-toggle-btn)을 찾을 수 없습니다!");
        return;
    }

    let isPlaying = false;

    function saveBgmState() {
        try {
            localStorage.setItem(BGM_STATE_KEY, JSON.stringify({ time: bgm.currentTime, playing: isPlaying }));
        } catch (e) { /* 무시 */ }
    }

    // 💡 play()의 Promise는 "재생 시도가 받아들여졌다"는 뜻일 뿐, 실제로 파일이 정상 디코딩됐는지는
    // 별도의 error 이벤트로만 알 수 있다. 소리가 안 나는데 버튼은 정상 작동하는 것처럼 보이는
    // 경우를 진단하기 위해 로그를 남긴다.
    bgm.addEventListener('error', () => {
        const codes = { 1: 'ABORTED', 2: 'NETWORK', 3: 'DECODE', 4: 'SRC_NOT_SUPPORTED' };
        const code = bgm.error ? bgm.error.code : null;
        console.error(`bgm 로드/재생 오류 (code=${code}: ${codes[code] || '알수없음'}) — src 경로 또는 파일 형식을 확인하세요.`);
    });

    soundBtn.addEventListener('click', () => {
        if (isPlaying) {
            bgm.pause();
            soundBtn.classList.remove('active'); // 💡 .icon-sound-off 아이콘 표시(다른 icon-btn과 동일한 active 토글 관례)
            isPlaying = false;
        } else {
            bgm.play().then(() => {
                soundBtn.classList.add('active'); // 💡 .icon-sound-on 아이콘 표시
                isPlaying = true;
                console.log(`bgm 재생 시작 — readyState=${bgm.readyState}, duration=${bgm.duration}, muted=${bgm.muted}, volume=${bgm.volume}`);
            }).catch(e => {
                console.log("재생 오류:", e, `networkState=${bgm.networkState}, readyState=${bgm.readyState}`);
                alert(window.t("음원 파일을 불러오지 못했거나 브라우저 정책에 의해 차단되었습니다.", "Could not load the audio file, or it was blocked by the browser's autoplay policy."));
            });
        }
        saveBgmState();
    });

    // 💡 복원 — 이전 페이지에서 재생 중이었다면 같은 위치에서 이어서 재생을 시도한다. 이 페이지에서
    // 아직 사용자 상호작용이 없으면 브라우저 자동재생 정책에 막힐 수 있는데(특히 소리가 있는
    // 재생), 이전 페이지에서 이미 재생을 허용했던 사이트라 대부분 브라우저가 허용해준다 — 그래도
    // 막히면 조용히 일시정지 상태로 남고(버튼을 다시 누르면 이어짐), alert 등으로 방해하지 않는다.
    try {
        const saved = JSON.parse(localStorage.getItem(BGM_STATE_KEY) || 'null');
        if (saved && typeof saved.time === 'number' && saved.playing) {
            bgm.currentTime = saved.time;
            bgm.play().then(() => {
                soundBtn.classList.add('active');
                isPlaying = true;
            }).catch(() => {
                isPlaying = false;
                soundBtn.classList.remove('active');
            });
        }
    } catch (e) { /* 무시 */ }

    // 💡 재생 위치를 주기적으로 기록해둬야, 페이지 이동이 아니라 탭을 그냥 닫는 경우에도(=아래
    // pagehide가 못 잡는 경우) 다음에 열었을 때 크게 어긋나지 않는다. timeupdate는 초당 여러 번
    // 발생하므로 1초에 한 번으로 제한한다.
    let bgmSaveTimer = null;
    bgm.addEventListener('timeupdate', () => {
        if (bgmSaveTimer) return;
        bgmSaveTimer = setTimeout(() => { bgmSaveTimer = null; saveBgmState(); }, 1000);
    });
    window.addEventListener('pagehide', saveBgmState);
});

// ================= 사진 찍기: 16:9 박스 드래그 → 캡처 → 다운로드/인스타 스토리 공유 =================
window.isPhotoMode = false;

function isMobileDevice() {
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function dataURLToBlob(dataURL) {
    const [header, base64] = dataURL.split(',');
    const mime = header.match(/:(.*?);/)[1];
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
}

function shareToInstagram(canvasElement, filename = 'photo.png') {
    const isMobile = isMobileDevice();

    // 💡 canvas.toBlob()은 콜백이 인코딩이 끝난 뒤에야(비동기로) 실행되는데, 그 짧은 지연
    // 사이에 브라우저가 "방금 사용자가 클릭했다"는 활성화 신호를 잃어서 navigator.share()가
    // 조용히 막히는 경우가 있다(특히 iOS Safari — 공유시트가 그냥 안 뜨는 것처럼 보임).
    // 클릭 핸들러 안에서 완전히 동기적으로 끝나는 toDataURL()로 우회해 활성화 신호를 유지한다.
    const dataURL = canvasElement.toDataURL('image/png');
    const blob = dataURLToBlob(dataURL);
    const file = new File([blob], filename, { type: 'image/png' });

    if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
        // 📱 모바일: OS 공유시트 → Instagram 선택 시 이미지 첨부된 채로 앱 진입
        navigator.share({ files: [file] }).catch((err) => {
            console.warn('공유시트가 취소되었거나 실패했습니다:', err);
        });
    } else {
        // 💻 데스크탑/미지원 환경: 다운로드 + 안내 문구로 폴백
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        alert('사진이 저장됐어요! 인스타그램 스토리는 모바일에서만 올릴 수 있어요 — 저장된 사진을 휴대폰으로 옮겨서 업로드해주세요.');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const cameraBtn = document.getElementById('camera-share-btn');
    const exitBtn = document.getElementById('camera-exit-btn');
    const captureBtn = document.getElementById('camera-capture-btn');
    const cropGuide = document.getElementById('camera-crop-guide');
    const cropBox = document.getElementById('camera-crop-box');

    const resultPopup = document.getElementById('cameraResultPopup');
    const resultImg = document.getElementById('cameraResultImg');
    const resultCloseBtn = document.getElementById('cameraResultCloseBtn');
    const downloadBtn = document.getElementById('cameraDownloadBtn');
    const shareBtn = document.getElementById('cameraShareBtn');
    const ratioBtns = document.querySelectorAll('.ratio-toggle-option');

    if (!cameraBtn || !exitBtn || !captureBtn || !cropGuide || !cropBox ||
        !resultPopup || !resultImg || !resultCloseBtn || !downloadBtn || !shareBtn ||
        typeof CameraCapture === 'undefined') {
        console.error("카메라 촬영 관련 요소 또는 CameraCapture 모듈을 찾을 수 없습니다!");
        return;
    }

    CameraCapture.init(cropGuide, cropBox);

    let lastCapturedCanvas = null;

    function openCameraMode() {
        window.isPhotoMode = true;
        cropGuide.classList.add('active');
        cameraBtn.classList.add('active');
        CameraCapture.open();
        // 💡 촬영 모드에 들어올 때마다 비율 버튼 표시도 기본값(9:16)으로 초기화
        ratioBtns.forEach(btn => btn.classList.toggle('active', btn.id === 'ratio-btn-9-16'));
    }

    function closeCameraMode() {
        window.isPhotoMode = false;
        cropGuide.classList.remove('active');
        cameraBtn.classList.remove('active');
        CameraCapture.close();
    }

    function closeResultPopup() {
        resultPopup.style.display = 'none';
        if (resultImg.src) {
            URL.revokeObjectURL(resultImg.src);
            resultImg.removeAttribute('src');
        }
        lastCapturedCanvas = null;
    }

    cameraBtn.addEventListener('click', () => {
        if (window.isPhotoMode) closeCameraMode();
        else openCameraMode();
    });

    exitBtn.addEventListener('click', closeCameraMode);

    ratioBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            ratioBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            CameraCapture.setRatio(Number(btn.dataset.ratioW), Number(btn.dataset.ratioH));
        });
    });

    captureBtn.addEventListener('click', () => {
        const sourceCanvas = document.querySelector('#canvas-container canvas');
        if (!sourceCanvas) {
            console.error("p5 캔버스를 찾을 수 없습니다!");
            return;
        }

        const doCapture = () => {
            CameraCapture.capture(sourceCanvas, (blob, outCanvas) => {
                lastCapturedCanvas = outCanvas;
                resultImg.src = URL.createObjectURL(blob);
                closeCameraMode();
                resultPopup.style.display = 'flex';
            });
        };

        // 💡 집 캐릭터가 마침 사진 속에 들어가 있으면, 촬영 결과에 어색하게 잡히지 않도록 커서가
        // 있는 방향의 화면 모서리로 옮긴 뒤 캡처한다 — 지금 이 클릭 핸들러 시점의 캔버스는 "지난
        // 프레임"이 그려진 상태라 옮기자마자 바로 캡처하면 반영이 안 되므로, requestAnimationFrame
        // 두 번으로 p5가 새 위치를 최소 한 프레임 그릴 시간을 준 뒤에 실제로 캡처한다.
        if (typeof window.relocateHouseIfInsidePhotoForCapture === 'function' &&
            window.relocateHouseIfInsidePhotoForCapture()) {
            requestAnimationFrame(() => requestAnimationFrame(doCapture));
        } else {
            doCapture();
        }
    });

    resultCloseBtn.addEventListener('click', closeResultPopup);

    downloadBtn.addEventListener('click', () => {
        if (!lastCapturedCanvas) return;
        lastCapturedCanvas.toBlob((blob) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `photo_${Date.now()}.png`;
            a.click();
            URL.revokeObjectURL(url);
        }, 'image/png');
    });

    shareBtn.addEventListener('click', () => {
        if (!lastCapturedCanvas) return;
        shareToInstagram(lastCapturedCanvas, `photo_${Date.now()}.png`);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (resultPopup.style.display === 'flex') closeResultPopup();
        else if (window.isPhotoMode) closeCameraMode();
    });
});