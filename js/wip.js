// js/wip.js

// 💡 sketch.js를 불러오지 않는 이 페이지에서는 window.isTouchDevice가 정의된 적이 없어서
// (main.js의 커서 로직과 CustomCursor.draw()가 이 값을 참조함) 항상 false로 취급되던 문제 —
// sketch.js와 동일한 방식으로 여기서도 직접 판정해둔다.
window.isTouchDevice = window.matchMedia('(pointer: coarse)').matches;

// 💡 이 페이지도 sketch.js와 동일한 기준(768px)으로 모바일/PC 레이아웃을 나눠야 한다 —
// sketch.js를 안 불러오므로 window.isNarrowViewport/body.is-mobile-layout 클래스가 이 페이지에서는
// 한 번도 설정된 적이 없었다(타이틀 폰트 크기, 햄버거 메뉴 CSS 분기가 전부 이 값에 의존한다).
const WIP_MOBILE_LAYOUT_BREAKPOINT = 768;
window.isNarrowViewport = window.innerWidth <= WIP_MOBILE_LAYOUT_BREAKPOINT;
if (window.isNarrowViewport && document.body) {
    document.body.classList.add('is-mobile-layout');
}

let house;
let lastFrameTime = 0;

function setup() {
    let canvas = createCanvas(windowWidth, windowHeight);
    canvas.parent('canvas-container');
    lastFrameTime = millis();

    // 💡 발열/배터리 대응 — sketch.js와 동일한 이유로 여기서도 캔버스 해상도/프레임 속도 상한을
    // 둔다(자세한 이유는 sketch.js의 동일 주석 참고).
    pixelDensity(min(window.devicePixelRatio || 1, 2));
    frameRate(60);

    // 💡 sketch.js와 동일한 이유로 여기서도 적용 — draw()가 매 프레임 다시 그리므로 실패해도
    // catch로 조용히 폴백 시스템 폰트를 쓴다.
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => { textFont('Pretendard Variable'); }).catch(() => {});
    }

    // 🏠 화면 정중앙에 집 캐릭터 단독 생성
    house = new HouseChar(width / 2, height / 2, 0.8);
}

function draw() {
    background(window.isDarkMode ? 0 : 255);

    let currentTime = millis();
    let dt = currentTime - lastFrameTime;
    lastFrameTime = currentTime;

    // 빈 장애물 배열 (피해 다닐 사진이 없음)
    let emptyBoxes = [];

    // 💡 사진 찍기 모드(크롭 박스 드래그) 중엔 집이 마우스를 쫓아다니지 않게 멈춘다 — index.html과
    // 동일한 이유(구도를 잡는 도중 캐릭터가 계속 움직이면 산만함).
    if (!window.isPhotoMode) {
        house.update(mouseX, mouseY, false, false, emptyBoxes, dt, currentTime);
    }

    // 렌더링
    let renderQueue = house.getRenderItems();
    renderQueue.sort((a, b) => a.y - b.y);
    for (let item of renderQueue) {
        item.render();
    }

    house.drawTopLayer(mouseX, mouseY);

    // 커스텀 커서 호버 처리
    if (typeof window.setCursorHover === 'function') {
        let isHovering = house.checkBubbleClick(mouseX, mouseY);
        window.setCursorHover(isHovering);
    }

    // 💡 커스텀 커서는 이제 js/CursorOverlay.js가 별도의 오버레이 캔버스에서 독립적으로
    // 그린다(항상 최상단, #main-title 같은 DOM 위에서도 보임) — 여기서는 더 이상 호출할 필요가 없다.
}

// 💡 이제 이 페이지에도 실제 DOM 버튼(햄버거/언어/카메라/사운드)이 있어서, 그 위를 클릭해도
// p5의 전역 mousePressed가 같이 불려 house.checkBubbleClick과 우연히 겹쳐 엉뚱하게 메인으로
// 이동해버릴 수 있다 — index.html(sketch.js)의 isClickOnUIElement와 동일한 가드.
const WIP_UI_ELEMENT_SELECTOR = 'button, a, .icon-btn, .ratio-toggle-option, .crop-guide-box';
function isClickOnWipUIElement(event) {
    return !!(event && event.target && event.target.closest && event.target.closest(WIP_UI_ELEMENT_SELECTOR));
}

let wipClickStartX = 0, wipClickStartY = 0;

function mousePressed(event) {
    wipClickStartX = mouseX; wipClickStartY = mouseY;
}

// 💡 index.html(sketch.js)과 동일한 이유로 페이지 이동을 mousePressed가 아니라 mouseReleased에서
// 처리한다 — 누른 자리와 뗀 자리가 거의 같을 때만(드래그가 아닌 진짜 클릭일 때만) 이동한다.
function mouseReleased(event) {
    if (window.isPhotoMode) return; // 💡 사진 찍기 모드 중엔 캔버스 클릭으로 다른 동작이 끼어들지 않게
    if (isClickOnWipUIElement(event)) return;
    if (dist(wipClickStartX, wipClickStartY, mouseX, mouseY) >= 5) return;
    // 💡 집 캐릭터 말풍선을 클릭하면 메인 화면(index.html)으로 돌아갑니다.
    if (house.checkBubbleClick(mouseX, mouseY)) {
        window.location.href = 'index.html';
    }
}

function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
    house.cx = width / 2;
    house.cy = height / 2;
}