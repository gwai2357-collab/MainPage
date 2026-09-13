// js/sketch.js

// 💡 터치 여부: 접속 시 1회만 판정하고 세션 내내 고정.
//    화면 크기가 아니라 실제 입력 방식(pointer: coarse)을 기준으로 함 —
//    터치스크린 노트북(넓은 화면+터치)이나 좁힌 데스크탑 창(좁은 화면+마우스) 같은
//    엣지 케이스를 화면 폭만으로 오판하지 않기 위함.
window.isTouchDevice = window.matchMedia('(pointer: coarse)').matches;

// 💡 화면 폭: 접속 시 1회만 판정 (터치 여부와 완전히 독립된 신호).
//    레이아웃/사진 배치 관련 기능은 이 값을, 조작법 관련 기능은 위 isTouchDevice를 참조할 것.
const MOBILE_LAYOUT_BREAKPOINT = 768;
window.isNarrowViewport = window.innerWidth <= MOBILE_LAYOUT_BREAKPOINT;
// 💡 이 프로젝트는 CSS 미디어 쿼리 대신 이 플래그를 body 클래스로 실어서 스타일을 분기하는
// 방식(body.dark-mode와 동일한 패턴)을 쓴다 — 타이틀 폰트를 모바일에서만 줄이기 위해 사용.
if (window.isNarrowViewport && document.body) {
    document.body.classList.add('is-mobile-layout');
}

// 💡 모바일 레이아웃 확정 시, 메인화면(MAIN 모드) 전체 사진에 추가로 곱해지는 배율.
//    항목별 mainDisplayScale과 곱셈으로 중첩 적용됨. 필요시 이 값만 조정.
const MOBILE_MAIN_PHOTO_SCALE = 0.8;

// 💡 mainDisplayScale이 큰(2.0~3.0) 플립북은 MOBILE_MAIN_PHOTO_SCALE(0.8배)을 곱해도 여전히
// 화면 폭보다 훨씬 큰 baseDim이 나올 수 있다(예: 350*1.5*3.0*0.8=1260px, 화면은 보통 360~430px).
// 이 경우 pX를 화면 안에 넣으려는 clamp 공식 자체가 무너져서(범위가 뒤집혀 하나의 값으로 고정됨)
// 화면 양쪽 밖으로 넘치는 채로 고정 배치된다. 이 비율만큼 화면 폭을 넘지 않도록 baseDim 자체에
// 상한을 둔다 — 플립북에만 적용(일반 사진은 제외하기로 결정, 크기가 커도 그대로 둠).
const MOBILE_MAX_ITEM_WIDTH_RATIO = 0.85;

// 💡 스티커(새싹/안경/모자)·명함은 항상 매 프레임 렌더 큐에 들어갔다(가시성 체크 없음) —
// 모바일에서 여러 개가 세로로 밀집된 화면에 들어오면 동시에 image() 합성 + 그림자 타원을
// 그리느라 일시적 버벅임이 생겼다. 화면(세로) 범위 밖이면 렌더 자체를 건너뛴다.
// 데스크톱은 세로 스크롤이 없어 cy가 항상 화면 높이 안이므로 사실상 no-op 필터다.
const RENDER_CULL_MARGIN = 200;
function isVerticallyOnScreen(cy) {
    return cy > -RENDER_CULL_MARGIN && cy < height + RENDER_CULL_MARGIN;
}

// 💡 사진별로 스크롤 속도가 달라지는 정도(패럴랙스). 데스크탑은 화면이 넓어서 0.8~1.15 정도의
// 차이도 눈에 보이지만, 모바일은 화면이 작아 그 차이가 잘 안 보여서 범위를 훨씬 넓게 잡는다.
const MOBILE_SCROLL_FACTOR_MIN = 0.4;
const MOBILE_SCROLL_FACTOR_MAX = 2.0;

// 💡 모바일 세로 스크롤의 관성(손을 뗀 뒤 미끄러지는 속도).
// 💡 인스타그램류 네이티브 앱 스크롤 느낌 목표로 재조정 — 강하게 튕기면 화면 여러 개를 시원하게
// 넘어갈 만큼 멀리 미끄러지도록 상한을 다시 올리고(9→18), 감쇠는 느리게 유지(0.96)해서 부드럽게
// 멈춘다. MOBILE_SCROLL_VELOCITY_SMOOTHING(아래 touchMoved 참고)과 함께 조정한다.
const MOBILE_SCROLL_MAX_SPEED = 18;
const MOBILE_SCROLL_DECAY = 0.96;
// 💡 마지막 한 프레임의 델타만 속도로 쓰면, 손을 떼기 직전 손가락이 미세하게 느려지는(자연스러운
// 감속) 프레임 때문에 강하게 튕겼는데도 거의 안 미끄러지는 경우가 흔했다 — 네이티브 앱들은
// 최근 움직임을 저역통과 필터로 매끄럽게 누적해서 이런 "막판 실속"을 피한다. 1에 가까울수록
// 최신 프레임에 더 민감(반응은 빠르지만 튈 수 있음), 낮을수록 더 매끄럽지만 둔해진다.
const MOBILE_SCROLL_VELOCITY_SMOOTHING = 0.4;

// 💡 우측 하단 자동재생 버튼 — 켜져 있는 동안 매 프레임 이만큼씩 배경을 이동시킨다.
// PC 수동 드래그 관성(velocityX)의 상한이 25인 것에 비하면 훨씬 느긋한 속도(콘텐츠를
// 눈으로 따라가며 감상하는 용도이므로 관람 속도).
const AUTO_SCROLL_SPEED = 3;

// 💡 데스크탑 MAIN 모드의 배경 이동 방식 — false면 드래그 패닝이 꺼지고, 대신
// mouseWheel()이 가로 스크롤(휠)로 패닝하도록 바뀐다.
const DESKTOP_DRAG_PAN_ENABLED = true;

let globalTextureCache = {}; // 이미지 중앙 보관소
let pendingImageLoads = {};  // 💡 로딩이 이미 진행 중인 경로를 기록 (중복 로드 방지)
let imageGlobalScale = 1.5; // 💡 전체 크기 1.5배(원본 기준) — 실험 값이었으나 확정, 기본값으로 유지

// 💡 메모리 누수 수정 — globalTextureCache에서 delete로 참조만 지우는 것만으로는 브라우저가
// 그 이미지의 디코딩된 픽셀 데이터(GPU/네이티브 쪽에 보관됨)를 반드시 즉시 회수하지는 않는다
// (실측: 탐색한 청크 수에 비례해 GPU 메모리가 3분간 계속 늘어나기만 하고 전혀 안 줄어드는
// 누수를 확인함 — Chrome 작업관리자 GPU 메모리 열로 검증). <img>/캔버스의 폭·높이를 명시적으로
// 아주 작게 줄이는 건 브라우저가 디코딩 메모리를 즉시 포기하도록 만드는 잘 알려진 기법이다 —
// p5.Image가 내부적으로 .elt(HTMLImageElement)나 .canvas(픽셀 접근 시 지연 생성) 중 어느
// 쪽을 쓰든 안전하게 처리하도록 둘 다 방어적으로 확인한다. 캐시에서 완전히 빠지는 이미지에만
// 호출해야 한다(같은 p5.Image를 다른 곳에서 여전히 쓰고 있으면 그쪽도 망가짐).
function disposeCachedImage(img) {
    if (!img) return;
    try {
        if (img.canvas) { img.canvas.width = 1; img.canvas.height = 1; }
        if (img.elt) {
            if ('src' in img.elt) img.elt.src = '';
            img.elt.width = 1; img.elt.height = 1;
        }
    } catch (e) { /* 정리 실패해도 치명적이지 않으니 무시 */ }
}

// 💡 드래그 중 미세한 버벅임 수정 — 청크 경계를 넘는 순간 한 청크 분량(여러 장)의 이미지가
// 한 프레임 안에서 한꺼번에 disposeCachedImage()되면(캔버스/이미지 엘리먼트 크기 변경은 브라우저
// 리플로우를 유발할 수 있음) 그 프레임만 눈에 띄게 느려진다. 즉시 처리하는 대신 대기열에 쌓아두고
// draw()가 매 프레임 몇 개씩만 꺼내 처리해서(drainDisposalQueue) 같은 작업량을 여러 프레임에
// 걸쳐 나눠 하므로 한 프레임이 튀지 않는다 — 결과물은 동일(evict된 이미지는 곧 정리됨), 체감만 부드러워짐.
let disposalQueue = [];
const DISPOSALS_PER_FRAME = 3;
function queueDisposeCachedImage(img) {
    if (img) disposalQueue.push(img);
}
function drainDisposalQueue() {
    for (let i = 0; i < DISPOSALS_PER_FRAME && disposalQueue.length > 0; i++) {
        disposeCachedImage(disposalQueue.shift());
    }
}

// 💡 안전장치 — mainDisplayPool 샘플링이 "복원 추출"이라 같은 사진이 캐시 창 안의 여러 청크에
// 동시에 등장할 수 있고(랜덤이라 흔함), 갤러리 모드의 galleryItems도 같은 globalTextureCache를
// 공유한다. 지금 지우려는 청크(excludeChunkIdx) 말고 다른 어딘가가 이 path를 여전히 쓰고
// 있다면 disposeCachedImage()를 부르면 안 된다 — 그쪽에 보이던 사진이 갑자기 1x1로 찌그러지는
// 사고를 막는다.
function isTexturePathStillNeeded(path, excludeChunkIdx) {
    for (let ck in chunkImagePaths) {
        if (parseInt(ck) === excludeChunkIdx) continue;
        let paths = chunkImagePaths[ck];
        if (paths && paths.indexOf(path) !== -1) return true;
    }
    if (typeof galleryItems !== 'undefined' && galleryItems) {
        for (let g of galleryItems) {
            if (g.srcPath === path || g.srcPathThumb === path || g.srcPathDark === path || g.srcPathDarkThumb === path) {
                return true;
            }
        }
    }
    return false;
}

// 💡 캐시에 있으면 즉시 콜백, 로딩 중이면 대기열에 합류, 둘 다 아니면 새로 로드
function loadImageCached(path, onLoaded) {
    if (globalTextureCache[path]) {
        onLoaded(globalTextureCache[path]);
        return;
    }
    if (pendingImageLoads[path]) {
        pendingImageLoads[path].push(onLoaded);
        return;
    }
    pendingImageLoads[path] = [onLoaded];
    loadImage(path, img => {
        globalTextureCache[path] = img;
        let callbacks = pendingImageLoads[path] || [];
        delete pendingImageLoads[path];
        callbacks.forEach(cb => cb(img));
    });
}

// 💡 다크모드 3단계: 아이템의 "현재 테마에 맞는 이미지"를 돌려주는 공용 헬퍼.
// 다크 이미지가 아직 로딩 중이어도(imgDark가 null) 라이트 이미지로 계속 그려서
// 빈 화면이 뜨지 않도록 하고, 로드가 끝나는 순간 자연스럽게 다크 이미지로 교체된다.
function getDisplayImage(item) {
    if (window.isDarkMode && item.srcPathDark && item.imgDark && item.imgDark.width > 1) {
        return item.imgDark;
    }
    return item.img;
}

// 💡 사진이 포커스(확대)된 동안 쓸 표시용 이미지 — openFocusOn()이 지연 로드해둔 원본
// (_fullImg/_fullImgDark)이 준비됐으면 그걸(또렷함), 아직 로딩 중이면 기존 썸네일을 그대로
// 반환한다(로드가 끝나는 순간 다음 프레임부터 자연스럽게 원본으로 교체됨). 매직 확대(magnify)
// 크롭도 이 함수가 반환하는 이미지를 그대로 쓰므로, 원본이 로드된 뒤엔 돋보기 화질도 함께 좋아진다.
function getFocusedDisplayImage(item) {
    if (window.isDarkMode && item.srcPathDark && item._fullImgDark && item._fullImgDark.width > 1) {
        return item._fullImgDark;
    }
    if (item._fullImg && item._fullImg.width > 1) return item._fullImg;
    return getDisplayImage(item);
}

// 💡 모바일 전용 축소본(srcPathMobileThumb/srcPathDarkMobileThumb, scripts/generate_thumbnails.py의
// mobile_needed_max_side()로 생성됨)이 있으면 모바일에서 최우선으로 그걸 쓴다 — 데스크톱에서
// "원본 강제(길이가 긴 사진 규칙)" 대상인 초대형 원본(예: 9698x2363, 4678x6623)을 모바일이
// 그대로 디코딩하면 이미지 한 장에 60~120MB씩 먹어 메모리 부족으로 탭이 죽는 문제를 막는다.
// 데스크톱이거나 모바일 전용 축소본이 없는 항목은 기존과 동일하게 동작한다(thumb || original).
function pickMobileAwarePath(mobileThumb, thumb, original) {
    if (window.isNarrowViewport && mobileThumb) return mobileThumb;
    return thumb || original;
}

// 💡 BoxChar.js/PebbleChar.js의 wrapTextLines()와 동일한 원리(단어 단위 줄바꿈) — 사진 포커스
// UI(긴 캡션)처럼 클래스에 속하지 않는 곳에서도 재사용하기 위한 전역 버전. textSize()를 먼저
// 설정한 뒤에 호출해야 textWidth() 측정이 정확하다.
function wrapTextLinesGlobal(txt, maxWidth) {
    let lines = [];
    for (let paragraph of (txt || '').split('\n')) {
        if (paragraph.length === 0) { lines.push(''); continue; }
        let words = paragraph.split(' ');
        let currentLine = '';
        for (let word of words) {
            let testLine = currentLine.length === 0 ? word : currentLine + ' ' + word;
            if (textWidth(testLine) > maxWidth && currentLine.length > 0) {
                lines.push(currentLine);
                currentLine = word;
            } else {
                currentLine = testLine;
            }
        }
        lines.push(currentLine);
    }
    return lines;
}

// 💡 사진 포커스(확대) 상태일 때 그 위/아래에 그리는 UI — X 닫기 버튼(사진 우상단에 살짝 걸침),
// 긴 캡션(단어 단위 줄바꿈), More 버튼(기존 모달의 .image-modal-more-btn과 동일하게 wip.html로
// 이동). 히트 판정용 좌표는 b._focusCloseBtnHit/_focusMoreBtnHit에 매 프레임 저장해두고
// mouseReleased()가 그대로 읽어서 클릭을 판정한다.
function drawFocusedPhotoUI(b, x, y, w, h) {
    push();

    // X 닫기 버튼
    let btnR = 18;
    let btnX = x + w - 6;
    let btnY = y - 6;
    noStroke();
    fill(window.isDarkMode ? 235 : 30);
    ellipse(btnX, btnY, btnR * 2, btnR * 2);
    stroke(window.isDarkMode ? 30 : 235);
    strokeWeight(2.5);
    let r = 7;
    line(btnX - r, btnY - r, btnX + r, btnY + r);
    line(btnX - r, btnY + r, btnX + r, btnY - r);
    b._focusCloseBtnHit = { x: btnX, y: btnY, r: btnR };

    // 긴 캡션 — detailCaption(상세 설명)을 우선하고, 없으면 caption으로 대체
    noStroke();
    textSize(16);
    textAlign(CENTER, TOP);
    fill(window.isDarkMode ? 235 : 40);
    let captionText = getLocalizedText(b.detailCaption) || getLocalizedText(b.caption);
    let lines = wrapTextLinesGlobal(captionText, w);
    let lineHeight = 16 * 1.5;
    let captionTop = y + h + 24;
    for (let i = 0; i < lines.length; i++) {
        text(lines[i], x + w / 2, captionTop + i * lineHeight);
    }

    // More 버튼 — 기존 모달의 more 링크(wip.html 이동)와 동일한 목적지
    let moreW = 90, moreH = 36;
    let moreX = x + w / 2 - moreW / 2;
    let moreY = captionTop + lines.length * lineHeight + 16;
    noStroke();
    fill(window.isDarkMode ? 235 : 30);
    rectMode(CORNER);
    rect(moreX, moreY, moreW, moreH, 18);
    fill(window.isDarkMode ? 30 : 235);
    textAlign(CENTER, CENTER);
    textSize(14);
    text('more', moreX + moreW / 2, moreY + moreH / 2 + 1);
    b._focusMoreBtnHit = { x: moreX, y: moreY, w: moreW, h: moreH };

    pop();
}

// 💡 사진 돋보기(길게-누름 확대) 중일 때 사진 좌상단 안쪽에 그리는 작은 미니맵 — 사진 전체
// 비율에 맞춘 테두리 사각형 안에, 지금 보이는(확대된) 영역을 나타내는 꽉 찬 흰색 사각형을 겹쳐
// 그린다(포토샵 내비게이터 패널과 동일한 개념). img는 원본 이미지(가로세로 비율 계산용),
// photoX/photoY는 지금 확대된 사진 프레임의 화면상 좌상단 좌표.
function drawPhotoMagnifyMinimap(img, photoX, photoY) {
    if (!img || img.width < 2) return;
    push();
    rectMode(CORNER);
    noStroke();

    let maxSide = 56;
    let aspect = img.width / img.height;
    let mmW = aspect >= 1 ? maxSide : maxSide * aspect;
    let mmH = aspect >= 1 ? maxSide / aspect : maxSide;
    let inset = 14; // 💡 사진 좌상단 모서리보다 안쪽으로 들어온 정도
    let mmX = photoX + inset, mmY = photoY + inset;

    // 사진 전체 영역 — 테두리만 있는 반투명 사각형
    stroke(255); strokeWeight(1); fill(0, 0, 0, 90);
    rect(mmX, mmY, mmW, mmH);

    // 지금 보이는(확대된) 영역 — 꽉 찬 흰색 사각형
    let lvl = photoMagnify.level;
    let vw = mmW / lvl, vh = mmH / lvl;
    let vx = constrain(photoMagnify.u * mmW - vw / 2, 0, mmW - vw);
    let vy = constrain(photoMagnify.v * mmH - vh / 2, 0, mmH - vh);
    noStroke(); fill(255);
    rect(mmX + vx, mmY + vy, vw, vh);

    pop();
}

// 💡 회전된 사각형(중심 cx,cy / 절반폭 hw / 절반높이 hh / 각도 angle 라디안)을 수평선 y로 자르면
// 어디서부터 어디까지 걸리는지 구한다. 볼록 사각형이라 경계선 4개 중 정확히 2개가 y와 교차하므로,
// 그 교차 X 두 값의 min/max가 곧 이 y에서의 가로 범위 — 회전각이 있으면 이 범위가 y에 따라
// 연속적으로(선형으로) 이동해서, 여러 줄에 걸쳐 계단식 대각선 경계가 자연스럽게 생긴다.
function getRotatedRectXRangeAtY(cx, cy, hw, hh, angle, y) {
    let cosA = Math.cos(angle), sinA = Math.sin(angle);
    let corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) => [
        cx + lx * cosA - ly * sinA,
        cy + lx * sinA + ly * cosA
    ]);
    let xs = [];
    for (let i = 0; i < 4; i++) {
        let [x1, y1] = corners[i];
        let [x2, y2] = corners[(i + 1) % 4];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
            xs.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1));
        }
    }
    if (xs.length === 0) return null;
    return [Math.min(...xs), Math.max(...xs)];
}

// 💡 LiquidText 실험용 — 화면에 있는 모든 장애물(사진/플립북/명함/메모장/캐릭터)을 돌려준다.
// 각 장애물은 {yTop, yBottom, getXRangeAtY(y)} 형태 — 축 정렬 장애물은 어떤 y를 넣어도 항상 같은
// 가로 범위를 돌려주고, 회전된 사진(rotationAngle)은 그 y에서 실제로 걸리는 가로 범위를 매번 다시
// 계산해서 돌려준다. LiquidText._draw()가 이걸 받아 "줄(행)마다" 그 줄의 Y에서 실제로 겹치는
// 가로 구간만 피해서 시작 위치/폭을 다시 계산한다.
function computeObstacleRects() {
    let rects = [];
    let addAxisAligned = (x, y, w, h) => {
        rects.push({ yTop: y, yBottom: y + h, getXRangeAtY: () => [x, x + w] });
    };
    let addRotated = (cx, cy, w, h, angle) => {
        let hw = w / 2, hh = h / 2;
        let cosA = Math.cos(angle), sinA = Math.sin(angle);
        let cornerYs = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) => cy + lx * sinA + ly * cosA);
        rects.push({
            yTop: Math.min(...cornerYs), yBottom: Math.max(...cornerYs),
            getXRangeAtY: (y) => getRotatedRectXRangeAtY(cx, cy, hw, hh, angle, y)
        });
    };
    // 💡 새싹(위로 갈수록 넓어지는 사다리꼴) 근사용 — topY/bottomY 사이를 선형 보간해서 그
    // 줄의 세로 위치에 맞는 가로 폭을 돌려준다(topHalfW/bottomHalfW는 중심 cx 기준 반폭).
    let addTrapezoid = (cx, topY, bottomY, topHalfW, bottomHalfW) => {
        rects.push({
            yTop: topY, yBottom: bottomY,
            getXRangeAtY: (y) => {
                let t = constrain((y - topY) / (bottomY - topY), 0, 1);
                let halfW = lerp(topHalfW, bottomHalfW, t);
                return [cx - halfW, cx + halfW];
            }
        });
    };

    for (let b of boxes) {
        if (b === focusedBox && focusedKind === 'photo') {
            // 💡 클릭해서 확대되는 중인 사진 — 자연 위치/크기 대신, 지금 이 순간 실제로 커지고
            // 이동하는 중인 포커스 좌표(_focusCx/_focusW 등)를 써야 텍스트가 그 움직임을 그대로
            // 따라간다. 확대 중엔 회전도 꺼지므로(드로우 코드와 동일하게) 축 정렬로 취급한다.
            addAxisAligned(b._focusCx - b._focusW / 2, b._focusCy - b._focusH / 2, b._focusW, b._focusH);
        } else if (b.rotationAngle) {
            // 💡 사진 배치 각도(rotationAngle) 실험과 연동 — 회전된 사진은 축 정렬 사각형이 아니라
            // 실제 기울어진 모양 그대로 텍스트 줄마다 다시 잘라서 반영한다(대각선 경계가 생기는 지점).
            let pushX = b._focusPushX || 0;
            let pushY = b._focusPushY || 0;
            addRotated(b.x + pushX + b.w / 2, b.y + pushY + b.h / 2, b.w, b.h, b.rotationAngle);
        } else {
            let pushX = b._focusPushX || 0;
            let pushY = b._focusPushY || 0;
            addAxisAligned(b.x + pushX, b.y + pushY, b.w, b.h);
        }
    }
    for (let fb of flipbooks) {
        // 💡 플립북도 마찬가지 — 확대 중이면 포커스 중심(_focusCx/_focusCy)에서의 충돌 박스를 써서
        // 커지고 이동하는 모션을 텍스트가 실시간으로 따라가게 한다.
        let isFocusedFb = (fb === focusedBox && focusedKind === 'flipbook');
        let box = fb.fbInstance.getCollisionBox(
            isFocusedFb ? fb._focusCx : fb._lastDrawX,
            isFocusedFb ? fb._focusCy : fb._lastDrawY
        );
        if (box) addAxisAligned(box.x, box.y, box.w, box.h);
    }
    for (let m of memos) {
        if (!m.mwInstance.isClosed) {
            let box = m.mwInstance.getCollisionBox();
            addAxisAligned(box.x, box.y, box.w, box.h);
        }
    }
    if (businessCard) {
        if (businessCard === focusedBox && focusedKind === 'businessCard') {
            // 💡 명함이 확대(포커스)되는 중이면, 자연 크기 대신 지금 커지고 이동하는 중인
            // 포커스 좌표를 써야 텍스트가 그 움직임을 실시간으로 따라간다(사진과 동일한 원리).
            addAxisAligned(businessCard._focusCx - businessCard._focusW / 2, businessCard._focusCy - businessCard._focusH / 2, businessCard._focusW, businessCard._focusH);
        } else {
            let box = businessCard.getCollisionBox();
            addAxisAligned(box.x, box.y, box.w, box.h);
        }
    }
    // 💡 집은 몸통(원형 히트박스, 반지름 55*scale)만 피하면 지붕/굴뚝/말풍선/"건축 프로젝트" 라벨처럼
    // 실제로 그려지는 범위가 훨씬 넓어서 그 위로 텍스트가 그대로 지나가 버렸다 — 처음엔 이 전체를
    // 하나의 큰 사각형으로 넉넉하게 감쌌는데, 그러면 빈 공간 자체가 "네모"로 너무 규칙적으로
    // 읽혔다. HouseChar.js의 drawObliqueHouse()가 실제로 그리는 좌표(몸통/지붕/굴뚝 — w=70s,
    // h=90s, depth=80s, roofH=w/2, overhang=13s, chimX/chimY/chimH 등, 전부 그 함수와 동일한
    // 값)를 그대로 가져와, 아래로 갈수록 넓고 위로 갈수록 좁아지는 여러 개의 작은 사각형을
    // 쌓아서 "집 모양"에 더 가깝게 근사한다 — 대각선 지붕선/기울임(shear) 자체까지 정확히
    // 재현하진 않지만(그 정도로 정밀할 필요는 없음), 최소한 지붕이 좁아지고 굴뚝이 뾰족 튀어나온
    // "계단식 실루엣"은 만들어진다. 말풍선/"About" 라벨은 house.globalBubbleX/Y(실제 그 프레임에
    // 그려지는 좌표)를 그대로 써서 별도의 작은 사각형 하나로 감싼다.
    let hs = house.charScale;
    let hx = house.cx;
    let hy = (typeof house.houseY === 'number') ? house.houseY : house.cy; // 💡 앉기/보빙까지 반영된 실제 그려지는 y
    // 💡 실루엣 전체를 텍스트 줄 1.5개 높이만큼 아래로 평행이동 — 현재 계산값이 실제 집보다
    // 살짝 위에 걸려 보여서 보정. LIQUID_TEXT_LINE_HEIGHT는 LiquidText.js가 정의하는 전역 상수.
    let hyNudge = LIQUID_TEXT_LINE_HEIGHT * 1.5;
    hy += hyNudge;
    // 몸통(정면 + 깊이 측면 일부) — 아래쪽이 가장 넓은 밴드.
    addAxisAligned(hx - 35 * hs, hy - 45 * hs, 125 * hs, 90 * hs);
    // 지붕 아래쪽(처마) — 몸통보다 약간 넓게 튀어나오고, 깊이 측면이 오른쪽으로 더 뻗어있다.
    addAxisAligned(hx - 48 * hs, hy - 65 * hs, 128 * hs, 20 * hs);
    // 지붕 위쪽(꼭짓점 쪽) — 폭을 좁혀서 뾰족해지는 느낌을 준다.
    addAxisAligned(hx - 20 * hs, hy - 80 * hs, 70 * hs, 15 * hs);
    // 굴뚝 — 지붕 위로 가늘고 길게 튀어나온 부분.
    addAxisAligned(hx + 16 * hs, hy - 141 * hs, 18 * hs, 45 * hs);
    // 말풍선 + "About" 라벨 — 실제 렌더 좌표(globalBubbleX/Y) 기준의 작은 사각형(동일하게 평행이동).
    if (typeof house.globalBubbleX === 'number') {
        addAxisAligned(house.globalBubbleX - 45 * hs, house.globalBubbleY + hyNudge - 65 * hs, 90 * hs, 110 * hs);
    }
    // #PC 💡 조약돌/박스/연필 — 집(House)과 동일한 원리: 실제로 그 캐릭터를 그리는 함수
    // (PebbleChar.drawPebbleBody()/BoxChar.drawBoxBody()/PencilChar.drawBody())가 쓰는 실제
    // 좌표를 그대로 가져와, 진짜 실루엣에 가까운 몇 개의 사각형으로 근사한다 — 예전엔 캐릭터
    // 이동 충돌용으로 미리 축소해둔 원(getHitboxShape())을 그대로 재사용했는데, 그건 다른
    // 캐릭터가 "밀려나는" 용도로 일부러 실제 크기보다 작게 잡은 값이라 텍스트 회피용으로는
    // 실제 윤곽보다 헐렁했다. 여유(padding)를 둬서 텍스트가 외곽선에 바짝 붙지 않고 시선이
    // 캐릭터에 집중되게 한다(doodle과 동일한 값 — 조금 더 넓게 해달라는 요청 반영).
    const CHAR_OBSTACLE_PADDING = 18;

    // 💡 조약돌/박스 둘 다, 몸체와 별개로 "익명의 방명록" 배지(늘 떠있는 note 아이콘 — 댓글이
    // 타이핑되는 동안엔 commentBubbleW/H로 커짐, drawTopLayer()가 그림)가 몸체 오른쪽 위에
    // 항상 떠 있다. 몸체만 회피 대상에 넣으면 이 배지 위로 글자가 그대로 지나가 버려서(실제로
    // 겪은 문제), 배지도 별도 사각형으로 추가한다. rectMode(CENTER)로 그려지는 실제 로컬 좌표
    // (중심 (-20, -bh/2-20), 크기 (bw+2.5, bh+2.5))를 그대로 월드 좌표로 변환한다.
    let addBubbleBadge = (bubbleX, bubbleY, bw, bh, bs, pad) => {
        let cx = bubbleX + (-20) * bs;
        let cy = bubbleY + (-bh / 2 - 20) * bs;
        let hw = (bw + 2.5) / 2 * bs;
        let hh = (bh + 2.5) / 2 * bs;
        addAxisAligned(cx - hw - pad, cy - hh - pad, hw * 2 + pad * 2, hh * 2 + pad * 2);
    };

    // 💡 조약돌/박스 여유 — "안쪽으로 두 줄 삭제" 후 "밖으로 한 줄 오프셋"이 누적된 값(순 -1줄).
    const PEBBLE_BOX_PADDING = CHAR_OBSTACLE_PADDING - LIQUID_TEXT_LINE_HEIGHT;

    // 조약돌 — drawPebbleBody()의 beginShape() 감자 모양 폴리곤(11개 vertex, 대략
    // x:[-58s,60s] y:[-45s,42s])을 위쪽이 좁고 아래쪽이 넓은 두 개의 밴드로 근사(아래쪽은
    // "익명의 방명록" 라벨 텍스트까지 살짝 여유 있게 포함하도록 조금 더 키움).
    {
        let s = pebble.charScale;
        let pad = PEBBLE_BOX_PADDING;
        addAxisAligned(pebble.cx - 45 * s - pad, pebble.cy - 45 * s - pad, 90 * s + pad * 2, 35 * s + pad * 2); // 위쪽(좁은 머리)
        addAxisAligned(pebble.cx - 58 * s - pad, pebble.cy - 10 * s - pad, 118 * s + pad * 2, 65 * s + pad * 2); // 아래쪽(넓은 몸통 + 라벨)
        addBubbleBadge(pebble.bubbleX, pebble.bubbleY, pebble.commentBubbleW, pebble.commentBubbleH, pebble.charScale * pebble.bubbleScale, pad);
    }

    // 박스 — drawBoxBody()가 그리는 정면(w×h) + 등각(isometric) 윗면/옆면(depth, 45도 투영)을
    // 두 개의 사각형(몸통 / 뚜껑+옆면 위쪽)으로 근사. 뚜껑 위로 살짝 튀어나온 초록 잎 장식도
    // 이 두 사각형 범위 안에 대부분 들어와 별도 처리가 필요 없다.
    {
        let w = boxChar.w, h = boxChar.h, depth = boxChar.depth;
        let dx = depth * Math.cos(Math.PI / 4);
        let dy = -depth * Math.sin(Math.PI / 4);
        let pad = PEBBLE_BOX_PADDING;
        // 몸통(정면 + 옆면 아래쪽)
        addAxisAligned(boxChar.cx - w / 2 - pad, boxChar.cy - h / 2 - pad, w + dx + pad * 2, h + pad * 2);
        // 뚜껑(윗면 + 옆면 위쪽 + 잎 장식)
        addAxisAligned(boxChar.cx - w / 2 + dx * 0.3 - pad, boxChar.cy - h / 2 + dy - pad, w * 0.7 + dx * 0.7 + pad * 2, -dy + pad * 2);
        // 💡 박스는 배지 scale이 charScale 없이 bubbleScale만 쓴다(BoxChar.drawTopLayer() 참고).
        addBubbleBadge(boxChar.bubbleX, boxChar.bubbleY, boxChar.commentBubbleW, boxChar.commentBubbleH, boxChar.bubbleScale, pad);
    }

    // 연필 — 다른 캐릭터와 달리 기울어진 채(this.angle + motionLeanAngle) 그려지므로, 사진처럼
    // 회전을 그대로 반영하는 addRotated를 쓴다. drawBody()의 로컬 좌표(팁 y=0 ~ 지우개 위 y=-155,
    // 폭 30) 기준 중심은 로컬 (0,-77.5)인데, 이 오브젝트는 팁(y=0)을 기준으로 회전하므로 그
    // 중심을 실제 회전각만큼 돌려야 진짜 월드 중심 좌표가 나온다.
    if (typeof pencilChar !== 'undefined' && pencilChar) {
        let s = pencilChar.charScale;
        let ang = pencilChar.angle + pencilChar.motionLeanAngle;
        let localCx = 0, localCy = -77.5 * s;
        let worldCx = pencilChar.cx + (localCx * Math.cos(ang) - localCy * Math.sin(ang));
        let worldCy = pencilChar.cy + (localCx * Math.sin(ang) + localCy * Math.cos(ang));
        addRotated(worldCx, worldCy, 30 * s + CHAR_OBSTACLE_PADDING * 2, 155 * s + CHAR_OBSTACLE_PADDING * 2, ang);
    }
    // #PC 💡 드래그 가능한 부착물(새싹/안경/모자)도 텍스트가 피해가도록 히트박스를 추가한다 —
    // 캐릭터 회피용 allObstacles에는 넣지 않으므로 캐릭터는 그대로 통과할 수 있고, 오직
    // LiquidText만 이 오브젝트들 옆으로 밀려난다. 알파 채널을 매 줄 다시 스캔하는
    // getSilhouetteObstacle() 방식은 "!" 모양으로 구멍이 두 개 뚫리는 버그가 있어(원인 미상 —
    // 알파 노이즈로 추정), 손으로 잡은 단순 도형(사각형/사다리꼴) 근사로 되돌린다 — 집/조약돌/
    // 박스와 같은 원리, doodles 배열은 setup()에서 [새싹, 안경, 모자] 순서로 고정 생성된다.
    const LINE = LIQUID_TEXT_LINE_HEIGHT;

    // 💡 모바일은 스티커(새싹/안경/모자) 자체를 숨겨서 doodles=[]다 — 고정 인덱스로 접근하면
    // 터진다(LiquidText가 모바일에서도 다시 켜져서 이 함수가 모바일에서도 호출됨).
    if (doodles.length >= 3) {
        // 새싹 — 위로 갈수록 넓어지는 사다리꼴. 원래 3줄(72px)에서 위쪽 한 줄을 삭제해 2줄(48px) —
        // 아래쪽 경계(bottomY)는 그대로, 위쪽 경계만 한 줄만큼 아래로 당김.
        {
            let plant = doodles[0];
            let bottomY = plant.cy + LINE * 1.5; // 원래 h/2(=LINE*3/2)와 동일, 그대로 유지
            let topY = bottomY - LINE * 2;        // 원래 3줄이었던 높이에서 위쪽 한 줄 삭제 → 2줄
            addTrapezoid(plant.cx, topY, bottomY, /*topHalfW*/ 26, /*bottomHalfW*/ 10);
        }

        // 안경 — 단순 사각형. 위아래 한 줄씩 삭제(2줄→0) — 가로 폭만 남기고 세로는 사실상 한 줄
        // 경계선 수준으로 얇아짐(다음 조정을 위한 중간 단계).
        {
            let glasses = doodles[1];
            let w = 72, h = 0;
            addAxisAligned(glasses.cx - w / 2, glasses.cy - h / 2, w, h);
        }

        // 모자 — 아래(챙, 긴 사각형 2줄)를 통째로 삭제하고, 남은 위(짧은 사각형 1줄)만 아래로
        // 두 줄 내림 — 원래 챙이 있던 자리(cy 아래쪽)로 크라운만 옮겨온 형태.
        {
            let hat = doodles[2];
            let crownW = 50, crownH = LINE; // 짧은 사각형(원래 "위") 하나만 남김
            addAxisAligned(hat.cx - crownW / 2, hat.cy, crownW, crownH); // 원래보다 2줄(LINE*2) 아래로 이동한 위치
        }
    }

    return rects;
}

// 💡 다크모드가 "처음 켜지는 시점"에만 main.js의 토글 핸들러가 호출 — srcPathDark가 있는데
// 아직 다크 이미지를 안 받아온 아이템들만 그제서야 loadImageCached()로 불러온다.
// 다크모드를 한 번도 안 켜면 이 함수 자체가 안 불려서 다크 이미지 요청이 전혀 발생하지 않는다.
window.loadDarkImagesForCurrentItems = function() {
    let allItems = [];
    if (typeof galleryItems !== 'undefined' && galleryItems) allItems = allItems.concat(galleryItems);
    if (typeof chunkMemory !== 'undefined' && chunkMemory) {
        for (let key in chunkMemory) {
            if (chunkMemory[key]) allItems = allItems.concat(chunkMemory[key]);
        }
    }
    for (let item of allItems) {
        if (item.renderKind === 'image' && item.srcPathDark && !item.imgDark) {
            loadImageCached(pickMobileAwarePath(item.srcPathDarkMobileThumb, item.srcPathDarkThumb, item.srcPathDark), img => { item.imgDark = img; });
        }
    }
};

// 💡 촬영(카메라) 버튼을 누르는 순간, 집이 사진 속에 들어가 있으면 촬영 결과에 어색하게 잡히지
// 않도록 커서가 있는 방향의 화면 모서리로 빠르게 옮겨준다 — main.js의 캡처 버튼 핸들러가
// CameraCapture.capture()를 부르기 직전에 호출한다(그래야 옮겨진 새 위치가 캔버스에 최소 한 프레임
// 반영된 뒤 캡처된다). house는 rawX/rawY를 카메라 델타와 함께 직접 누적하는 스킴이라 shiftHouseWorld가
// 항상 0(=house.cx/cy가 곧 화면 좌표)이라 별도 위상 보정 없이 바로 옮길 수 있다. 사진 속에 없으면
// 아무것도 하지 않고 false를 반환한다.
window.relocateHouseIfInsidePhotoForCapture = function () {
    if (typeof house === 'undefined' || !house || typeof boxes === 'undefined') return false;
    let insidePhoto = boxes.some(b =>
        b.renderKind === 'image' &&
        house.cx > b.x && house.cx < b.x + b.w && house.cy > b.y && house.cy < b.y + b.h
    );
    if (!insidePhoto) return false;

    let margin = 90 * house.charScale;
    let targetX = (mouseX < width / 2) ? margin : width - margin;
    let targetY = (mouseY < height / 2) ? margin : height - margin;
    house.rawX += (targetX - house.cx);
    house.rawY += (targetY - house.cy);
    house.cx = targetX;
    house.cy = targetY;
    return true;
};

// 💡 열려있는 DOM 팝업/모달이 하나라도 있는지 확인. 이게 없으면(image-detail-modal만 체크하던 예전 방식)
// 예를 들어 방명록 팝업의 ✕(닫기) 버튼을 눌러도 p5의 전역 mousePressed/mouseReleased가 그대로 실행되어,
// 그 좌표에 마침 사진이 있으면 방명록을 닫는 동시에 그 사진의 상세 모달이 열려버리는 버그가 생긴다.
function isAnyModalOpen() {
    const speechPopup = document.getElementById('speech-popup');
    if (speechPopup && !speechPopup.classList.contains('hidden')) return true;

    const flexModalIds = ['image-detail-modal', 'guestbookPopup', 'feedbackPopup', 'cameraResultPopup'];
    for (let id of flexModalIds) {
        const el = document.getElementById(id);
        if (el && el.style.display === 'flex') return true;
    }
    return false;
}

// 💡 같은 이유로, 모드 토글/카메라 버튼처럼 캔버스 위에 떠 있는 DOM 버튼을 클릭했을 때도
// p5의 전역 mousePressed/mouseReleased가 그대로 실행되어 그 좌표에 있는 사진이 함께 열려버릴 수 있다.
// (target.tagName !== 'CANVAS' 로 판별하면 안 된다 — index.html에 남아있던 빈 #canvas-container 중복 div가
// 실제 캔버스를 완전히 덮고 있어서, 캔버스를 클릭해도 event.target이 항상 그 빈 div였다. 그 중복은 제거했지만,
// 이 판별은 특정 DOM 구조에 기대지 말고 "실제로 상호작용 가능한 UI 요소를 클릭했는가"만 명시적으로 확인한다.)
const UI_ELEMENT_SELECTOR = 'button, a, .mode-toggle-option, .ratio-toggle-option, .icon-btn, .crop-guide-box';
function isClickOnUIElement(event) {
    return !!(event && event.target && event.target.closest && event.target.closest(UI_ELEMENT_SELECTOR));
}

let boxes = [];
let flipbooks = [];
let typingFlipbooks = [];
// memos는 파일 상단(currentlyHoveredMemo 근처)에 이미 선언됨
// 💡 타이핑 플립북 전용 폰트 — 사이트 전역 폰트(Pretendard)와 독립적으로 이 컴포넌트만 이 폰트를 쓴다.
// preload()에서 로드해야 draw()가 시작되기 전에 로딩이 보장된다(p5.js 기본 동작).
let typingFlipbookFont;
let offsetX = 0;
let offsetY = 0;
let isDraggingSpace = false;
let dragStartX = 0;
let dragStartY = 0;
let preDragOffsetX = 0;
let preDragOffsetY = 0;
let lastFrameTime = 0;
let velocityX = 0;
let velocityY = 0; 

let house;
let pebble;
let boxChar;
let letterChar;
let pencilChar;
let doodles = [];
let businessCard;
// 💡 실험: 사진처럼 scrollFactor를 갖지 않고 드래그 그대로(1:1) 움직이는 긴 글 칼럼들 —
// 랜덤 풀 없이 몇 개만 고정 배치해서 "장애물을 피해 액체처럼 흐르는" 동작을 시험해본다.
let liquidTexts = [];
let memos = []; // 💡 사진/플립북과 동일하게 청크 단위로 채워지는 메모장 풀 (generateChunk의 'memo' 분기)
let draggingMemoItem = null; // 💡 그랩바로 드래그 중인 memo 청크 아이템 — mouseReleased에서 released() 호출용
let currentlyHoveredMemo = null; // 💡 마우스 휠 스크롤을 사이트 대신 이 메모 내용으로 가로챌지 판정
// 💡 모바일 터치 스크롤 전용 — 스와이프가 특정 메모 위에서 "시작"되면 그 메모를 여기 붙잡아두고,
// touchMoved()가 매 프레임 다시 엄격 판정(containsPoint)하는 대신 상하로 넓힌 버퍼존
// (containsPointVerticalBuffer)으로 계속 그 메모를 스크롤 대상으로 유지한다. touchEnded에서 해제.
let memoScrollLockTarget = null;
const MEMO_SCROLL_VERTICAL_BUFFER = 1.5;
let strokeLayer;
let brushScale = 4; // 클수록 더 거칠고 픽셀 느낌이 강함

let clickStartX = 0;
let clickStartY = 0;

let zoomLevel = 1.0;
let targetZoom = 1.0;
let prevPinchDist = null; // 💡 두 손가락 핀치줌용 — 직전 프레임의 손가락 사이 거리

// [MAIN 모드] 전용 변수 (기존 무한스크롤 로직)
let loopWidth = 5000;
let loopHeight = 5000; // 💡 모바일 세로 스크롤용 — loopWidth와 동일한 개념을 세로축에 대칭 적용
let chunkWidth = 2500;
// 💡 MAIN 모드 청크당 사진 밀도. 값만 바꾸면 밀도가 조절됨(생성 로직은 그대로).
// 💡 원래(3/6) 기준 빈도 0.7배인 2.1/4.2 — 실험 값이었으나 확정, 기본값으로 유지
const DENSITY_MIN = 2.1;
const DENSITY_MAX = 4.2;
// 💡 청크 안에서 사진 사이 최소 간격(스크롤 축 기준 — 데스크탑은 가로 pX, 모바일은 세로 scrollAxisPos).
// 클수록 널찍하게, 작을수록 촘촘하게(0에 가까우면 사실상 지금까지의 완전 무작위와 동일).
// DENSITY_MIN/MAX(개수)와 서로 영향을 준다 — chunkWidth ÷ MIN_GAP이 개수보다 훨씬 작으면
// 재시도가 거의 다 실패해서 MAX_RETRY만 소진하고 겹친 채로 배치되는 경우가 잦아진다.
const MIN_GAP = 150;          // 데스크탑 기본값
const MIN_GAP_MOBILE = 220;   // 모바일은 화면이 좁으니 오히려 더 널찍하게 둬야 덜 붐벼 보임
const MAX_RETRY = 10;         // 이 횟수만큼 시도해도 간격을 못 찾으면 포기하고 그냥 배치(무한루프 방지, 겹침 허용)
// 💡 통합 풀에서 타이핑 플립북이 뽑힐 확률에 곱하는 가중치 — 1.0이면 순수 개수 비율대로(다른
// 항목과 동일 취급), 작을수록 등장 빈도가 낮아진다. pickWeightedFromPool()에서 소비.
const TYPING_FLIPBOOK_FREQUENCY_WEIGHT = 0.5;

// 💡 이미지 플립북 렌더 정렬키에서 뺄 값 — 캐릭터와의 자연스러운 앞/뒤 가림(원래 y-정렬 깊이감)은
// 그대로 두면서, 일반 사진(boxes)과 나란히 있을 때는 플립북이 대체로 뒤로 깔리도록 편향만 준다.
// 절대 규칙이 아니라 순수 정렬키 트릭이라, 값을 키울수록 "사진보다 뒤" 경향이 강해진다.
const FLIPBOOK_DEPTH_BIAS = 200;

// 💡 메모장 카드의 기본(평소, 최대화 전) 크기 — mainDisplayScale/모바일 배율이 여기에 곱해진다.
const MEMO_BASE_W = 220;
const MEMO_BASE_H = 170;

// 💡 사진 포커스(확대) 애니메이션 — 클릭한 사진과 가장 가까운 이웃 사진이 밀려나는 최대 거리(px).
// 실제로 밀리는 양은 여기에 거리 기반 감쇠(closeness)를 곱한 값이라, 이 값보다 항상 작거나 같다.
const FOCUS_PUSH_MAX_DISTANCE = 500;

// 💡 갤러리 타일 밀어내기 — 조약돌/박스/연필이 이 반경(px) 안에 들어오면 갤러리 타일이 옆으로
// 밀려난다(드래그 가능 스티커는 갤러리 모드에서 아예 숨겨지므로 대상이 아니다). RADIUS는 갤러리
// 격자 간격 정도, MAX는 딱 겹칠 때 밀리는 최대량.
const GALLERY_CHAR_PUSH_RADIUS = 140;
const GALLERY_CHAR_PUSH_MAX = 70;

// 💡 클릭해서 확대 중인 사진(boxes 배열의 실제 아이템 참조) — null이면 아무것도 포커스되지 않음.
let focusedBox = null;
// 💡 focusedBox가 boxes(일반 사진) 항목인지 flipbooks 항목인지 구분 — 'photo' | 'flipbook'.
// 위치/크기 계산 방식이 서로 달라서(코너 기준 vs 중심 기준, 크기도 w/h 직접 vs fbInstance.scale)
// 어느 루프가 이 포커스를 책임지고 갱신/정리할지 결정하는 데 쓴다.
let focusedKind = null;
// 💡 true면 X버튼을 눌러 자연 위치/크기로 돌아가는 애니메이션이 진행 중 — 다 돌아오면
// draw()의 포커스 갱신 블록이 스스로 focusedBox를 null로 정리한다.
let isClosingFocus = false;
// 💡 mousePressed가 스티커/메모장/캐릭터 등 "위에 있는" 요소의 눌림을 이미 처리했음을
// mouseReleased에 알리는 신호 — true면 그 아래 깔린 사진/플립북이 겹쳐서 함께 열리지 않도록
// mouseReleased의 클릭 판정을 건너뛴다. 매 mousePressed 호출마다 새로 초기화된다.
let suppressClickThisRelease = false;

// 💡 메모장을 클릭해서 맨 앞으로 올릴 때마다 하나씩 증가 — MemoWidget.bringToFront()에 넘겨서
// "가장 최근에 클릭한 메모장"이 항상 제일 위에 남도록 순서를 매긴다.
let memoFrontCounter = 0;

// 💡 포커스(확대)된 사진 위를 "길게" 누르고 있으면 그 지점을 중심으로 사진 자체를 돋보기처럼
// 확대하고, 누른 채 움직이면 확대된 화면을 드래그(패닝)하며, 손을 떼면 원래 크기로 돌아온다.
// u/v는 사진 안에서 확대 중심으로 삼은 지점을 0~1 비율로 표현(드래그하면 이 값이 바뀐다).
const PHOTO_MAGNIFY_LONG_PRESS_MS = 350;
const PHOTO_MAGNIFY_LEVEL = 2.4;
const PHOTO_MAGNIFY_PAN_SENSITIVITY = 1.6; // 💡 손 이동량 대비 패닝 이동 배율 — 클수록 조금만 움직여도 더 많이 이동
let photoMagnify = {
    active: false,      // 실제로 확대가 진행/유지 중인지(레벨이 1보다 큰 동안 렌더 쪽에서 이 값 대신 level>1을 본다)
    triggered: false,   // 이번 누름에서 이미 길게-누름 판정이 발동했는지(중복 발동 방지)
    level: 1.0,          // 현재 확대 배율(부드럽게 lerp) — 1이면 확대 없음
    u: 0.5, v: 0.5,      // 확대 중심(사진 로컬 0~1 비율)
    pressStartTime: 0,   // 누르기 시작한 시각(millis())
    pressX: 0, pressY: 0, // 누르기 시작한 지점(줌 보정된 화면 좌표) — 최초 확대 중심 계산용
    lastMouseX: 0, lastMouseY: 0 // 드래그 팬 계산용 직전 프레임 마우스 위치
};
// 💡 돋보기를 지원하는 포커스 종류 — 일반 사진과 플립북(현재 프레임 이미지를 잘라서 확대).
// 명함(businessCard)은 앞/뒷면 전환이 따로 있어 제외한다.
function isMagnifiableFocusKind() {
    return focusedKind === 'photo' || focusedKind === 'flipbook';
}

let chunkMemory = {};
// 💡 메모리 최적화 §1 — 청크 인덱스 -> 그 청크가 사용했던(globalTextureCache에 캐시됐을 수
// 있는) 이미지 경로 목록. chunkMemory[i]는 좁은 창(±2)에서 곧바로 지워지지만, 이미지 자체는
// 더 넓은 창(±4, 모바일 ±2)까지 남겨둬서 경계를 살짝 넘나들 때 다시 로드하며 깜빡이는 것을
// 막는다 — 그래서 chunkMemory와는 독립적인, 더 오래 살아있는 이 별도 기록이 필요하다.
let chunkImagePaths = {};

// 💡 chunkMemory[chunkIndex]에 들어갈 아이템 목록에서 실제로 globalTextureCache에 캐시될 수
// 있는 모든 이미지 경로를 모은다(사진의 원본/썸네일/다크 변형, 플립북의 모든 프레임 경로).
// 플립북 프레임은 지연 로딩(§3)이라 이 시점엔 대부분 아직 캐시에 없을 수 있지만, 나중에
// 스크러빙으로 캐시되더라도 이 청크가 벗어날 때 함께 청소되도록 미리 전부 기록해둔다.
function collectChunkImagePaths(items) {
    let paths = [];
    for (let item of items) {
        if (item.renderKind === 'image') {
            if (item.srcPath) paths.push(item.srcPath);
            if (item.srcPathThumb) paths.push(item.srcPathThumb);
            if (item.srcPathDark) paths.push(item.srcPathDark);
            if (item.srcPathDarkThumb) paths.push(item.srcPathDarkThumb);
            // 💡 모바일 전용 축소본 — force_original(길이가 긴 사진 규칙) 대상 항목에만 존재.
            if (item.srcPathMobileThumb) paths.push(item.srcPathMobileThumb);
            if (item.srcPathDarkMobileThumb) paths.push(item.srcPathDarkMobileThumb);
            // 💡 포커스(확대) 전용 축소본 — force_original이 아닌 항목에만 존재.
            if (item.srcPathFocusThumb) paths.push(item.srcPathFocusThumb);
            if (item.srcPathDarkFocusThumb) paths.push(item.srcPathDarkFocusThumb);
        } else if (item.renderKind === 'flipbook' && item.fbInstance && item.fbInstance.framePaths) {
            paths = paths.concat(item.fbInstance.framePaths);
        }
    }
    return paths;
}
// 💡 청크 아이템(사진/플립북)에 부여할 전역 고유 id 카운터.
// `${chunkIndex}_${i}` 방식은 같은 chunkIndex가 삭제된 뒤 나중에 다시 생성되면(스크롤로 왔다갔다)
// 완전히 다른 내용/위치의 새 아이템이 예전과 똑같은 id를 재사용하게 됨 — 집이 예전 그 id를
// activeCollidingBoxId로 잠금 중이었다면, 새로 생성된 전혀 다른 위치의 아이템으로 잘못 재매칭되어
// 순간이동처럼 보이는 버그가 생김. 절대 재사용되지 않는 전역 카운터로 바꿔서 원천 차단한다.
let obstacleIdCounter = 0;
// 💡 모바일(좁은 화면) MAIN 모드 전용: 사진을 화면 폭 안에 가두고, 이 값을 누적시켜
// 세로 스크롤로 다음 사진들을 스트리밍한다. 데스크탑의 offsetX(가로 스크롤)와 동일한 역할을
// 세로축에서 수행하는 값이며, 데스크탑에서는 전혀 쓰이지 않는다.
// (마우스 휠 이벤트만으로는 실제 터치스크린에서 손가락 스와이프가 반영되지 않는다 —
// 실기기 스와이프는 wheel이 아니라 touchstart/move/end로 들어오므로 아래에서 별도로 처리한다.)
let mobileScrollOffset = 0;
let mobileTouchScrollActive = false;
let lastTouchScrollY = 0;
let mobileTouchStartX = 0;
let mobileTouchStartY = 0;
let mobileScrollVelocity = 0; // 💡 PC의 velocityX(드래그 관성)와 동일한 감쇠 계수를 적용해 미끄러지는 느낌을 맞춘다
let mobileScrollVelocitySample = 0; // 💡 저역통과 필터로 최근 델타를 매끄럽게 누적한 값(touchMoved) — 손을 떼는 순간 mobileScrollVelocity로 확정
// 💡 손가락이 이 거리(px)보다 적게 움직이면 "탭"으로 보고 스크롤을 시작하지 않는다.
// 이 값보다 많이 움직여야 비로소 "스와이프(스크롤)"로 확정한다 — 조약돌/집 말풍선 탭과
// 스크롤 스와이프가 같은 영역에서 겹치기 때문에 이 구분이 없으면 탭이 전부 스크롤로 먹힌다.
const MOBILE_TOUCH_TAP_THRESHOLD = 10;
let rawFlipbookData = [];
let rawTypingFlipbookData = [];
let rawMemoData = [];
let rawContentData = [];
let dataListLoaded = false;
// 💡 MAIN 모드 통합 랜덤 풀 — 이미지(content.json)와 플립북(flipbook.json)을 하나의 배열로 합쳐서
// "무엇을 뽑을지"를 이 풀 안에서 한 번에 결정한다(과거처럼 종류를 50:50으로 먼저 고르고 그 안에서
// 다시 고르지 않음 — 플립북 소스 개수가 이미지보다 훨씬 적어서 그 방식은 플립북이 실제 비율보다
// 훨씬 자주 등장해 보이는 문제가 있었다). 각 항목에 renderKind('image'|'flipbook')를 남겨서
// "고른 걸 어떻게 그릴지"는 generateChunk()에서 renderKind로만 분기한다.
// showInMain !== false 필터도 이 통합 단계에서 한 번만 적용해, 매 청크 생성마다 다시 거르지 않는다.
let mainDisplayPool = [];
// 💡 texts.json은 GALLERY 모드에서만, 그것도 처음 갤러리에 들어갈 때만 지연 로드한다.
// MAIN 모드는 이 데이터를 아예 참조하지 않으므로 로드조차 발생하지 않는다.
let rawTextsData = [];
let textsDataLoaded = false;
let textsDataLoading = false;

// [GALLERY 모드] 전용 변수
window.isGalleryMode = false;
// 💡 isDarkMode 기본값은 main.js가 (index.html/wip.html 양쪽에서 먼저 로드되므로) 초기화한다 —
// 여기서 다시 선언하면 main.js가 설정한 기본값을 이 스크립트가 나중에 덮어써버린다.
let galleryItems = [];
let pebbleCommentsData = [];
let boxCommentsData = [];

// 💡 메인 화면에 흘러다니는 LiquidText 3칼럼의 원문(둘 다 의미 없는 채움 텍스트 — 실제 콘텐츠
// 아님). 캔버스에 직접 그려지는 문자열이라 index.html의 data-i18n-* 방식이 안 닿으므로,
// 여기 모듈 스코프에 ko/en을 나란히 두고 window.refreshLiquidTextLanguage()(아래)가 언어 전환
// 시 다시 읽어간다.
const LIQUID_TEXT_KO = [
    `벗기도록 점으로 세에 종합처럼 연고지와 위하다. 중순이 석유를 있고 밝히어 면적을 하소연이 형태다 허용이 반대하다. "옥상과 조처도 지회의 다음의 계열은 정밀의 의하다" 바람직한 중 특히 모를지 과시한다. 높은 절약에 대종회는 캠페인으로 아이스하키를 비롯하는 화면을 높이다.`,
    `무기가 각오는 하루에서 경수로에, 이미 평의회를 따르다. "사태로 제품은 듯 피해는 달이 이 마시다 대하여 점하다" "것 허탈하는 5,650,000원 학생의 거짓말이 넘치는 부인하는 물집의 행사는 맞다" 물론 등 놓아 청소년이어 소폭이 없다. 위원은 진행의, 소환의 조사가 측근을 비상이게 노동자를 개편은 상황의 있다. 통제를 35톤 설사를 99채 내용인 2025년 운운의 광기를 불러옴 보다. 구국이다 피고인도, 믿다 인근에서 수술을 염이라고 뇌물성이는 의무화에 갖다 촉구하다.`,
    `찾아지다 대비하고 움푹 40대 확대는 그 이로 것 금융에 지나라. "있으면서 청년을, 모임과 것 나선 그 흘리는 19일 붙이다" 돕는 살핀다, 지난 그림의 그림이 아닐 않다. 부담을 76퍼센트 뒹굴고 조직이다 둔다. 될 팝의 선뜻 지나면 생각하다 보내다니.`
];
const LIQUID_TEXT_EN = [
    `Committee resolves toward the quarterly index, whereas the municipal charter suspends without notice. "The appendix regarding fiscal year adjustments remains pending review," the delegate maintains near the threshold. Rising sharply since the merger, the campaign broadens its outreach across three unrelated departments.`,
    `The apparatus, in principle, precedes the subcommittee at dawn, already deferring to the standing order. "The matter concerning the settlement is, in a sense, reluctantly acknowledged" "Also, the sum of $5,650,000 belonging to the students overflows, denying the affair of the blanket" — naturally, minors are rarely consulted, and the shortfall goes unmentioned. The officer of the proceeding, regarding the investigation, marginalizes the workforce while restructuring the situation that exists. Regulating 35 tons, an estimate of 99 units, content pertaining to 2025, the madness of rumor is invoked, allegedly. The defendant too, it is believed, accepted the bribery near an acquaintance, obligatorily submitting to the demand.`,
    `Having been found, in preparation, hollow, the 40s expand for that reason toward finance. "While present, toward the youth, gathering and departing, that flowing 19th is attached," assists, observes — the past painting's painting is not, in fact, absent. Bearing 76 percent, rolling, being an organization, settles. Will the pop's readiness, upon passing, be considered, sending along.`
];

// 💡 한/영 전환 버튼(main.js)이 부르는 진입점 — liquidTexts[i]는 setup() 시점에 이미 만들어진
// LiquidText 인스턴스라 새로 만들지 않고 .text만 갈아 끼운다. LiquidText._ensureWords()가
// this.words가 이미 있으면(캐시) 다시 안 만드므로, words를 null로 비워야 다음 프레임에 새
// 텍스트로 다시 토큰화된다.
window.refreshLiquidTextLanguage = function() {
    if (!liquidTexts || liquidTexts.length === 0) return;
    let src = (window.currentLang === 'en') ? LIQUID_TEXT_EN : LIQUID_TEXT_KO;
    let repeatText = (s, n) => new Array(n).fill(s).join(' ');
    // 💡 모바일 경량판은 문단을 5회가 아니라 1.5회만 반복해서 쓴다(setup()과 동일한 배율 유지) —
    // 언어를 전환해도 이 배율이 그대로 지켜져야 다시 무거워지지 않는다.
    let repeatTextFrac = (s, factor) => {
        let whole = Math.floor(factor);
        let frac = factor - whole;
        let text = whole > 0 ? repeatText(s, whole) : '';
        if (frac > 0) {
            let partial = s.slice(0, Math.floor(s.length * frac));
            text = text ? (text + ' ' + partial) : partial;
        }
        return text;
    };
    liquidTexts.forEach((lt, i) => {
        if (src[i] === undefined) return;
        lt.text = window.isNarrowViewport ? repeatTextFrac(src[i], 1.5) : repeatText(src[i], 5);
        lt.words = null;
    });
};

// 💡 p5.js가 setup()보다 먼저 자동 실행하는 특수 함수 — 이 로딩이 끝나기 전까지 draw()는
// 시작되지 않으므로(p5 기본 동작), 별도의 로딩 완료 대기 로직이 필요 없다.
function preload() {
    typingFlipbookFont = loadFont('font/YES24MyoungjoR.ttf');
}

function setup() {
    let canvas = createCanvas(windowWidth, windowHeight);
    canvas.parent('canvas-container');
    lastFrameTime = millis();

    // 💡 발열/배터리 대응 — p5 기본값은 기기 devicePixelRatio를 그대로 캔버스 해상도로 쓴다.
    // 레티나/고밀도 폰(2~3배)에서는 화면에 보이는 크기보다 실제로 그리는 픽셀 수가 4~9배가 돼서,
    // 매 프레임 전체 화면을 새로 그리는 이 사이트 구조(P2D, background()로 전체 재도색)와 맞물려
    // GPU 부담이 커진다 — 2배로 상한을 둔다(육안 화질 차이는 거의 없음). devicePixelRatio가 아예
    // 없는 환경(구형 브라우저 등)은 1로 안전하게 폴백.
    pixelDensity(min(window.devicePixelRatio || 1, 2));
    // 💡 같은 이유로 프레임 속도도 60으로 상한 — 주사율이 90/120Hz인 기기에서 화면 주사율에 맞춰
    // 그만큼 더 자주 다시 그리던 것을 막는다(이 사이트 콘텐츠 특성상 60fps 이상은 체감 차이가
    // 거의 없다).
    frameRate(60);

    // 💡 draw()가 매 프레임 다시 그리는 구조라, 폰트가 조금 늦게 로드돼도 로드 완료 즉시
    // 다음 프레임부터 자동 반영된다 — document.fonts.ready는 초반 몇 프레임의 폰트 깜빡임을
    // 줄이기 위한 것일 뿐, 실패해도(구형 브라우저 등) catch로 조용히 폴백 시스템 폰트를 쓴다.
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => { textFont('Pretendard Variable'); }).catch(() => {});
    }

    // 💡 모바일(좁은 화면)에서는 네 캐릭터(집+편지, 조약돌, 상자, 색연필) 모두 0.8배로 축소
    let mobileCharScale = window.isNarrowViewport ? 0.8 : 1.0;
    house = new HouseChar(width / 2, height / 2 + 50, 0.7 * mobileCharScale);
    pebble = new PebbleChar(width / 2 + 350, height / 2 + 50, 0.85 * mobileCharScale);
    boxChar = new BoxChar(width / 2 - 350, height / 2 + 50, 0.6 * mobileCharScale);
    letterChar = new LetterChar(150, 0, 0.5 * mobileCharScale);
    pencilChar = new PencilChar(width / 2 - 150, height / 2 - 280, 0.6 * mobileCharScale);
    // 💡 마지막 인자가 오브젝트별 크기 배율(objScale) — 이 값만 바꾸면 그 오브젝트의 크기만 조절된다.
    // 위치(x,y)는 페이지가 처음 열릴 때 한 번만 무작위로 뽑는다 — setup()은 첫 로드 시 딱 한 번만
    // 실행되므로(갤러리↔메인 전환 등 이후에는 다시 안 불림) 이 값들도 그 뒤로는 고정된다.
    // 💡 가로(rawX)는 화면(초기 뷰포트) 안이 아니라, 조약돌/박스/집과 동일하게 원통형으로 반복되는
    // 전체 세계(loopWidth) 안에서 뽑는다 — loopWidth 범위 안 아무 값이나 shiftDoodleWorld의 위상
    // 보정(camWorldX 기준 가장 가까운 반복 지점 찾기)을 그대로 타므로, 실제로는 그 폭 전체에 고르게
    // 흩뿌려지는 효과가 난다(초기 화면에만 몰리지 않음). 세로(rawY)는 화면 안이라 잘림 방지를 위해
    // 오브젝트 자신의 절반 높이 + 약간의 여유(20px)만큼만 상하 여백을 둔다.
    // #모바일 💡 스티커(새싹/안경/모자)+명함이 화면에 한꺼번에 몰려 나타나면 그 순간 그릴 게
    // 많아져 일시적으로 버벅인다(실기기로 확인됨) — 모바일에서는 이 넷의 세로 위치를 화면 높이
    // 안이 아니라 loopHeight(세로 무한 스크롤 세계) 전체에 걸쳐, 서로 최소 간격
    // (MOBILE_OBJECT_MIN_GAP)을 두고 pickSpacedPosition으로 흩뿌린다 — 한 화면에 여러 개가
    // 동시에 보일 확률 자체를 낮춘다. 데스크톱은 세로 스크롤이 없어(항상 같은 화면 높이 안에
    // 고정) 기존처럼 화면 높이 안에서만 뽑는다.
    let placedMobileVerticalPositions = [];
    // 💡 간격을 "확실히" 확보하기 위해 1.5배→2배로 늘림 — 실기기에서 밀집 구간 진입 시 여전히
    // 일시적 버벅임이 보고됨(스티커/명함끼리는 떨어뜨렸지만 더 넓혀야 체감이 확실해짐).
    const MOBILE_OBJECT_MIN_GAP = height * 2;
    // 💡 집/조약돌/박스/편지/연필("안뜰" 장면)은 setup() 시작부터 이미 height/2+50(화면 초반)에
    // 고정으로 모여 있다 — 이 다섯이 한 자리에 몰려있는 것 자체가 이미 하나의 "밀집 지점"이므로,
    // 스티커/명함을 흩뿌리기 전에 이 지점을 먼저 예약해둬서 pickSpacedPosition이 이 지점과도
    // 최소 간격을 두게 한다(안 그러면 스티커/명함이 하필 이 지점 바로 옆에 배치될 수 있음).
    if (window.isNarrowViewport) {
        placedMobileVerticalPositions.push(height / 2 + 50);
    }
    let randomGroundY = (objH, pad = 20) => {
        if (window.isNarrowViewport) {
            let y = pickSpacedPosition(objH / 2 + pad, loopHeight - objH / 2 - pad, placedMobileVerticalPositions, MOBILE_OBJECT_MIN_GAP, 30);
            placedMobileVerticalPositions.push(y);
            return y;
        }
        return random(objH / 2 + pad, height - objH / 2 - pad);
    };
    // #모바일 💡 위 comment(가로는 loopWidth 전체에 흩뿌려서 가로 드래그로 찾아가게 함)는 가로
    // 스크롤이 있는 데스크톱 전제다 — 모바일은 가로로 안 움직이므로 random(0, loopWidth)로 뽑으면
    // 화면 밖에 고정 배치될 확률이 훨씬 높다(LiquidText/명함과 동일한 버그 패턴). 모바일은 조약돌/
    // 박스처럼 화면 폭 기준 좌표를 쓴다.
    let randomDoodleX = (objW) => window.isNarrowViewport ? random(objW / 2 + 20, width - objW / 2 - 20) : random(0, loopWidth);
    // #PC 💡 5번째 인자(getImgFn)는 "지금 실제로 그려지는 이미지"를 돌려주는 함수 — 히트박스를
    // 사각형 대신 사진의 알파 채널(실루엣)로 판정하기 위해 DraggableDoodle.contains()가 쓴다.
    // 모자/안경은 drawHat()/drawGlasses()와 동일하게 다크모드에 따라 이미지가 바뀐다.
    // 💡 드래그 가능 스티커(새싹/안경/모자) — 모바일은 일단 숨김 처리(요청에 따른 임시 조치).
    // 이미지 로드(loadDoodleImages)도 같이 건너뛰어 불필요한 다운로드/디코딩을 막는다. 데스크톱은
    // 기존과 동일.
    if (window.isNarrowViewport) {
        doodles = [];
    } else {
        doodles = [
            new DraggableDoodle(randomDoodleX(130 * 0.4), randomGroundY(160), 130, 160, drawPlant, 0.4, () => doodlePlantImg),
            new DraggableDoodle(randomDoodleX(180 * 0.4), randomGroundY(120), 180, 120, drawGlasses, 0.4, () => window.isDarkMode ? doodleGlassesImgDark : doodleGlassesImgWhite),
            new DraggableDoodle(randomDoodleX(220 * 0.4), randomGroundY(140), 220, 140, drawHat, 0.4, () => window.isDarkMode ? doodleHatImgDark : doodleHatImgWhite)
        ];
        // 💡 doodle 이미지(새싹/모자/안경) 로드 — setup() 안(p5 인스턴스가 이미 생성된 뒤)에서 불러야
        // loadImage()가 정상적으로 동작한다(DraggableDoodle.js 쪽 주석 참고).
        loadDoodleImages();
    }
    // 💡 땅바닥에 놓인 아주 작은 소품 — 15:9 비율(45x27), 클릭하면 다른 사진과 동일한 포커스
    // 시스템으로 원본 해상도 사진이 화면 중앙에 뜬다. preview는 작게 보일 때 쓰는 가벼운 버전,
    // full은 확대됐을 때 쓰는 원본 — 흰색/어두운색 명함 두 벌이 있고, 다크모드엔 흰색 명함을,
    // 라이트모드엔 어두운색 명함을 보여준다(BusinessCardChar.js의 getPreviewImage/getFullImage).
    // #모바일 💡 LiquidText와 같은 이유로 random(0, loopWidth)는 가로 스크롤이 없는 모바일에서
    // 화면 밖에 고정 배치될 확률이 높다(실기기에서 "안 보임" 확인) — 모바일은 화면 폭 안(가로는
    // 조약돌/박스처럼 화면 기준 좌표) 랜덤 위치를 쓴다.
    let businessCardX = window.isNarrowViewport ? random(60, width - 60) : random(0, loopWidth);
    // 💡 preview*는 실제 화면에 45x27px로 아주 작게만 그려지는데, 예전엔 원본(9753x5213, 장당
    // 디코드 시 약 200MB)을 그대로 preview로도 썼다 — 화면에 스크롤해서 처음 나타나는 순간
    // 브라우저가 그 거대한 원본을 처음 디코드/리샘플하느라 그 프레임이 튀었다("명함이 뜰 때
    // 버벅거림"의 실제 원인, 실측 확인). 진짜 작은 축소본(400px 상한)을 새로 만들어 대신 쓴다.
    // full*도 포커스(확대) 시에나 필요하므로 원본 대신 사이트 전역 FORCE_ORIGINAL_CAP과 동일한
    // 2000px 상한 축소본을 쓰고, 그마저도 즉시 로드하지 않고 실제 클릭 시 지연 로드한다
    // (BusinessCardChar.js의 ensureFullImagesLoaded 참고).
    businessCard = new BusinessCardChar(businessCardX, randomGroundY(27), 45, 27, {
        previewWhite: 'contents/system/system-contents/namecard_preview_white_thumb.png',
        previewDark: 'contents/system/system-contents/namecard_preview_dark_thumb.png',
        fullWhite: 'contents/system/system-contents/namecard_white_thumb2000.png',
        fullDark: 'contents/system/system-contents/namecard_dark_thumb2000.png'
    }, { ko: '의문의 명함', en: 'A Curious Card' });
    businessCard.loadPreviewImages();

    // 💡 실험 2차: 줄 전체를 통으로 막는 대신, 줄(행) 단위로 사진과의 가로 겹침만 피해서 그 줄의
    // 시작 위치/폭을 다시 계산하는 방식으로 바꿈(사진 옆으로 글이 파고드는 그림). 칼럼 폭을
    // 780px로 넓혀서 장애물 옆 여유 공간이 잘 보이게 하고, 변화를 더 잘 확인할 수 있도록 각
    // 문단을 5배 늘려 훨씬 긴 줄글로 만들었다(랜덤 풀 없이 고정 배치 3개, 메모장 최초 테스트와 동일한 방식).
    // 💡 세로 범위를 화면 높이에 딱 맞추면, 장애물이 가로 폭을 줄여서 같은 글자수를 표시하는 데
    // 더 많은 줄이 필요해질 때 뒷부분이 화면 아래에서 잘려버려("침범한 만큼 세로 영역이 늘어나지
    // 않음") 좁아진 줄들이 빽빽하게 눌려 붙어 보였다. 화면 높이의 몇 배로 넉넉하게 늘려서, 장애물
    // 때문에 줄이 더 필요해지면 그만큼 아래로 자연스럽게 더 길어지도록 한다(화면 밖은 안 보일 뿐).
    let liquidTextColH = height * 5;
    let liquidTextW = 780;
    // 💡 현재 언어(window.currentLang, main.js가 초기화)에 맞는 판을 고른다 — 이후 언어를
    // 바꾸면 window.refreshLiquidTextLanguage()(아래)가 liquidTexts[i].text를 다시 채워 넣는다.
    let liquidTextSrc = (window.currentLang === 'en') ? LIQUID_TEXT_EN : LIQUID_TEXT_KO;
    let [lt1, lt2, lt3] = liquidTextSrc;
    let repeatText = (s, n) => new Array(n).fill(s).join(' ');
    // 💡 서로 다른 LiquidText 칼럼끼리 좌우로 겹치지 않도록 — loopWidth(위상 반복 주기, 5000) 안에서
    // 칼럼 개수만큼 균등한 간격으로 배치한다. 예전엔 world X를 임의로(-1000/+1800/+3400) 정했었는데,
    // loopWidth로 위상 보정되며 반복될 때 lt3(+3400)의 오른쪽 끝과 "한 바퀴 돈" lt1(-1000+5000=+4000)의
    // 왼쪽 끝이 칼럼 폭(780)보다 가깝게 겹쳐서, 서로 다른 두 글이 같은 자리에서 뒤섞여 보이는 버그가
    // 있었다. loopWidth를 칼럼 수로 나눈 간격으로 배치하면 반복 지점을 포함해 항상 칼럼 사이(간격 -
    // 칼럼폭)만큼 여백이 보장된다.
    let liquidTextSpacing = loopWidth / 3;
    let liquidTextBaseX = width / 2 - 1000;
    // #모바일 💡 데스크톱은 가로로 무한 스크롤되는 세계라 3칼럼을 loopWidth 안에서 가로로 흩어
    // 놓고 드래그로 찾아가게 했는데, 모바일은 가로 스크롤 자체가 없다(세로 전용) — 그래서
    // 이 가로 배치를 그대로 쓰면 화면 밖(고정된 X)에 영원히 위치해 아예 안 보였다(실기기로 확인된
    // 버그). 모바일에서는 화면 폭에 맞는 폭으로 줄이고, 가로 위치는 화면 중앙에 고정한 뒤(어차피
    // 가로로는 안 움직이므로), 대신 세로(loopHeight) 방향으로 세 칼럼을 흩어놓아 세로 스크롤로
    // 서로 다른 지점에서 만나게 한다 — 이미지/메모 항목들이 scrollAxisPos로 세로 분산되는 것과
    // 같은 원리.
    if (window.isNarrowViewport) {
        // #모바일 💡 재실험(경량판) — 완전 비활성화 대신, 부담을 크게 줄여 다시 켜본다.
        // LiquidText._draw()의 while(y+LINE_HEIGHT<=colBottom && wordIdx<words.length) 줄 루프는
        // 단어가 바닥나는 즉시 멈춘다 — 즉 글 길이 자체가 매 프레임 도는 줄 수(=비용)를 직접
        // 결정한다. 세로(loopHeight) 방향으로 칼럼을 흩어 세로 스크롤로 서로 다른 지점에서
        // 만나게 하고, colH도 글 분량에 맞춰 잡아서 다른 오브젝트가 회피할 충돌 박스도 과도하게
        // 크지 않게 한다. 여전히 무겁다고 판단되면 liquidTexts = []로 다시 끌 수 있다.
        // 💡 요청 반영 — 빈도를 칼럼 2개→3개(데스크톱과 동일 개수)로 다시 올리고, 글 길이도
        // 1.5배로 늘렸다. 늘어난 만큼의 비용은 draw()의 렌더 컬링(화면 밖 칼럼은 getRenderItems()
        // 자체를 건너뜀, RENDER_CULL_MARGIN 참고)으로 상쇄한다.
        // 💡 좌우 폭을 아주 조금 줄임(요청 반영) — 340→310, 여백도 40→50.
        let liquidTextWMobile = min(310, width - 50);
        let liquidTextColHMobile = height * 1.5;
        let mobileLiquidTextSpacing = loopHeight / 3;
        let mobileLiquidTextBaseY = random(0, loopHeight);
        // 💡 글자 포인트를 데스크톱(15px) 대비 아주 조금만 줄인다(요청 반영).
        const MOBILE_LIQUID_TEXT_FONT_SIZE = 13;
        // 💡 repeatText는 정수배만 지원 — 1.5배처럼 반배수를 표현하려고 원문 뒤에 그 절반
        // 길이만큼만 이어붙이는 소수배 버전을 따로 둔다.
        let repeatTextFrac = (s, factor) => {
            let whole = Math.floor(factor);
            let frac = factor - whole;
            let text = whole > 0 ? repeatText(s, whole) : '';
            if (frac > 0) {
                let partial = s.slice(0, Math.floor(s.length * frac));
                text = text ? (text + ' ' + partial) : partial;
            }
            return text;
        };
        liquidTexts = [
            new LiquidText(width / 2, mobileLiquidTextBaseY, liquidTextWMobile, liquidTextColHMobile, repeatTextFrac(lt1, 1.5), MOBILE_LIQUID_TEXT_FONT_SIZE),
            new LiquidText(width / 2, mobileLiquidTextBaseY + mobileLiquidTextSpacing, liquidTextWMobile, liquidTextColHMobile, repeatTextFrac(lt2, 1.5), MOBILE_LIQUID_TEXT_FONT_SIZE),
            new LiquidText(width / 2, mobileLiquidTextBaseY + mobileLiquidTextSpacing * 2, liquidTextWMobile, liquidTextColHMobile, repeatTextFrac(lt3, 1.5), MOBILE_LIQUID_TEXT_FONT_SIZE)
        ];
    } else {
        liquidTexts = [
            new LiquidText(liquidTextBaseX, 120, liquidTextW, liquidTextColH, repeatText(lt1, 5)),
            new LiquidText(liquidTextBaseX + liquidTextSpacing, 120, liquidTextW, liquidTextColH, repeatText(lt2, 5)),
            new LiquidText(liquidTextBaseX + liquidTextSpacing * 2, 120, liquidTextW, liquidTextColH, repeatText(lt3, 5))
        ];
    }

    setupStrokeLayer();

    // 💡 브라우저 기본 우클릭 메뉴 차단 (p5.js 권장 방식)
    document.oncontextmenu = function() { return false; };

    Promise.all([
        fetch('data/flipbook.json').then(r => r.json()),
        fetch('data/content.json').then(r => r.json()),
        fetch('data/typingFlipbook.json').then(r => r.json()).catch(() => []),
        fetch('data/memo.json').then(r => r.json()).catch(() => []),
        fetch('data/pebbleComments.json').then(r => r.json()).catch(() => []),
        fetch('data/boxComments.json').then(r => r.json()).catch(() => [])
    ]).then(([flipbookData, contentData, typingFlipbookData, memoData, commentsData, boxComments]) => {
        rawFlipbookData = flipbookData;
        rawTypingFlipbookData = typingFlipbookData || [];
        rawMemoData = memoData || [];
        rawContentData = contentData;
        mainDisplayPool = [];
        // 💡 _poolId — 청크 생성 시 "최근에 어디서 나왔는지" 추적하기 위한 안정적인 고유 키.
        // 원본 데이터(content.json 등)마다 id 스키마가 제각각이라, 풀에 들어가는 순서(배열 인덱스)를
        // 그대로 쓴다 — 풀 자체는 로드 후 다시 안 바뀌므로 세션 내내 안정적이다.
        rawContentData.forEach(d => {
            if (d.showInMain !== false) mainDisplayPool.push({ renderKind: 'image', ...d, _poolId: mainDisplayPool.length });
        });
        rawFlipbookData.forEach(fb => {
            if (fb.showInMain !== false && fb.frames && fb.frames.length > 0) {
                mainDisplayPool.push({ renderKind: 'flipbook', ...fb, _poolId: mainDisplayPool.length });
            }
        });
        // 💡 타이핑 플립북은 Flipbook과 마찬가지로 MAIN 모드 전용 소스 — buildFiniteGallery()의
        // GALLERY용 allData에는 추가하지 않는다(GALLERY 노출 안 함).
        // 💡 임시로 주석 처리 — mainDisplayPool에 추가하지 않으므로 타이핑 플립북이 아예 등장하지
        // 않는다. 되돌릴 땐 아래 블록 주석만 풀면 됨(데이터 로드/다른 로직은 그대로 유지).
        // rawTypingFlipbookData.forEach(tf => {
        //     if (tf.showInMain !== false && tf.text) {
        //         mainDisplayPool.push({ renderKind: 'typingFlipbook', ...tf });
        //     }
        // });
        // 💡 메모장도 타이핑 플립북과 동일하게 MAIN 전용 — GALLERY 풀에는 넣지 않는다.
        rawMemoData.forEach(m => {
            if (m.showInMain !== false && m.text) {
                mainDisplayPool.push({ renderKind: 'memo', ...m, _poolId: mainDisplayPool.length });
            }
        });
        pebbleCommentsData = commentsData || [];
        boxCommentsData = boxComments || [];
        dataListLoaded = true;

        buildFiniteGallery();
    }).catch(err => console.error("JSON 메타데이터 연동 실패:", err));

    const popup = document.getElementById('speech-popup');
    const closeBtn = document.getElementById('popup-close-btn');
    if (popup && closeBtn) {
        closeBtn.addEventListener('click', () => { popup.classList.add('hidden'); });
    }

    const modeGalleryBtn = document.getElementById('mode-toggle-gallery');
    const modeMainBtn = document.getElementById('mode-toggle-main');

    function setGalleryMode(isGallery) {
        // 💡 사진 찍기(크롭) 모드 중에는 메인/갤러리 전환이 안 되어야 한다 — 촬영 중에 배경 레이아웃이
        // 바뀌면 크롭 박스가 가리키던 장면 자체가 사라진다. 마우스든 터치든 동일하게 막는다.
        if (window.isPhotoMode) return;
        if (window.isGalleryMode === isGallery) return;

        // 💡 사진이 포커스(확대)된 채로 모드를 전환하면, focusedBox가 이제 바뀔 모드가 쓰는
        // 배열(boxes ↔ galleryItems) 어디에도 없는 "유령" 참조가 되어 — 포커스 애니메이션이
        // 영원히 끝나지 않고(원래 대상이 안 보이므로) 나머지 사진들이 계속 밀려나 보이는 버그가
        // 생긴다. 전환 직전에 즉시(애니메이션 없이) 정리한다.
        if (focusedBox) {
            resetCurrentFocusInstantly();
            focusedBox = null;
            focusedKind = null;
            isClosingFocus = false;
            photoMagnify.active = false;
            photoMagnify.triggered = false;
            photoMagnify.pressStartTime = 0;
            photoMagnify.level = 1.0;
        }

        window.isGalleryMode = isGallery;
        if (modeGalleryBtn) modeGalleryBtn.classList.toggle('active', isGallery);
        if (modeMainBtn) modeMainBtn.classList.toggle('active', !isGallery);

        offsetX = 0;
        offsetY = 0;
        velocityX = 0;
        velocityY = 0;

        if (window.isGalleryMode) {
            // 💡 texts.json은 GALLERY 모드에 처음 들어갈 때만 지연 로드 — MAIN 모드에서는 절대 호출되지 않음
            if (!textsDataLoaded) {
                loadTextsDataAndBuildGallery();
            } else if (galleryItems.length === 0) {
                buildFiniteGallery();
            }
            pebble.rawX = width / 2 + 200; pebble.rawY = height / 2 + 100;
            boxChar.rawX = width / 2 - 200; boxChar.rawY = height / 2 + 100;
            house.rawX = width / 2; house.rawY = height / 2 + 50;
        }
    }

    if (modeGalleryBtn && modeMainBtn) {
        modeGalleryBtn.addEventListener('click', () => setGalleryMode(true));
        modeMainBtn.addEventListener('click', () => setGalleryMode(false));
    }
}


// 💡 texts.json은 GALLERY 모드에서만, 그것도 처음 딱 한 번만 불러온다. MAIN 모드는 이 함수를
// 절대 호출하지 않으므로 texts.json 요청 자체가 발생하지 않는다.
function loadTextsDataAndBuildGallery() {
    if (textsDataLoaded) { buildFiniteGallery(); return; }
    if (textsDataLoading) return; // 이미 불러오는 중이면 중복 요청 방지
    textsDataLoading = true;
    fetch('data/texts.json').then(r => r.json()).then(textsData => {
        rawTextsData = textsData || [];
        textsDataLoaded = true;
        textsDataLoading = false;
        buildFiniteGallery();
    }).catch(err => {
        console.error("texts.json 로드 실패:", err);
        rawTextsData = [];
        textsDataLoaded = true; // 실패해도 재시도가 무한 반복되지 않도록 로드 완료로 처리(빈 배열로 진행)
        textsDataLoading = false;
        buildFiniteGallery();
    });
}

function buildFiniteGallery() {
    galleryItems = [];
    let allData = [];

    if (rawContentData) {
        rawContentData.forEach(d => {
            allData.push({
                renderKind: 'image',
                srcPath: d.srcPath,
                // 💡 갤러리 카드는 화면에 아주 작게(가로 5열) 표시되므로 "길이가 긴 사진 규칙"
                // (force_original, 메인 모드 전용)을 적용하지 않는다 — srcPathGalleryThumb(항상
                // 기본 상한 800px, mainDisplayScale 무시)이 있으면 그걸 우선 쓰고, 없으면(대부분의
                // 항목 — 애초에 force_original이 아니라 srcPathThumb 자체가 이미 작음) 기존처럼
                // srcPathThumb로 폴백한다. 확대(포커스)했을 때만 원본/모바일 축소본을 보여준다.
                srcPathThumb: d.srcPathGalleryThumb || d.srcPathThumb || null,
                srcPathDark: d.srcPathDark || null,
                srcPathDarkThumb: d.srcPathDarkGalleryThumb || d.srcPathDarkThumb || null,
                // 💡 확대(포커스) 시 모바일에서 원본 대신 쓸 용량 상한 축소본 — openFocusOn()이 읽는다.
                srcPathMobileThumb: d.srcPathMobileThumb || null,
                srcPathDarkMobileThumb: d.srcPathDarkMobileThumb || null,
                // 💡 확대(포커스) 시 데스크톱에서 원본 대신 쓸 2000px 상한 축소본(비-force_original
                // 항목만 — force_original 항목은 srcPathThumb 자체가 이미 이 상한이라 안 만들어짐).
                srcPathFocusThumb: d.srcPathFocusThumb || null,
                srcPathDarkFocusThumb: d.srcPathDarkFocusThumb || null,
                caption: d.caption || "",
                detailCaption: d.detailCaption || "상세 설명이 없습니다.",
                workNumber: d.workNumber || "",
                category: d.category || "",
                order: (typeof d.order === 'number') ? d.order : 0
            });
        });
    }

    if (rawFlipbookData) {
        rawFlipbookData.forEach(fb => {
            if (fb.frames && fb.frames.length > 0) {
                allData.push({
                    renderKind: 'flipbook',
                    srcPath: fb.frames[0],
                    // 💡 갤러리 카드는 플립북의 대표 프레임 한 장만 정지 이미지로 보여준다 —
                    // framesThumb[0]이 있으면 그걸(없으면 원본 첫 프레임을) 쓴다.
                    srcPathThumb: (fb.framesThumb && fb.framesThumb[0]) || null,
                    caption: fb.caption || "",
                    detailCaption: fb.detailCaption || "상세 설명이 없습니다.",
                    frames: fb.frames,
                    workNumber: fb.workNumber || "",
                    category: fb.category || "",
                    order: (typeof fb.order === 'number') ? fb.order : 0
                });
            }
        });
    }

    // 💡 texts.json 항목엔 srcPath/srcPathDark 필드 자체가 없다(undefined) — GALLERY 전용이라
    // MAIN 모드에선 rawTextsData가 항상 빈 배열이라 이 블록이 사실상 아무 것도 추가하지 않는다.
    if (rawTextsData) {
        rawTextsData.forEach(t => {
            allData.push({
                renderKind: 'text',
                srcPath: t.srcPath || null,
                srcPathDark: t.srcPathDark || null,
                caption: t.caption || "",
                detailCaption: t.detailCaption || "상세 설명이 없습니다.",
                workNumber: t.workNumber || "",
                category: t.category || "",
                order: (typeof t.order === 'number') ? t.order : 0
            });
        });
    }

    // 💡 카테고리(알파벳 A→B→C, project→story→diary) 우선, 그 다음 order 오름차순으로 정렬
    const categoryRank = { project: 0, story: 1, diary: 2 };
    allData.sort((a, b) => {
        let rankA = categoryRank[a.category] ?? 99;
        let rankB = categoryRank[b.category] ?? 99;
        if (rankA !== rankB) return rankA - rankB;
        return a.order - b.order;
    });

    // 💡 가로 5장이 항상 한 화면 폭에 딱 맞도록, 캔버스 폭 기준으로 칸 크기를 계산한다
    // (imageGlobalScale은 메인 모드 박스 크기에도 쓰이는 전역값이라 여기서 건드리지 않는다 — 메인모드는 동일하게 유지).
    // 💡 모바일: 5열을 좁은 화면에 그대로 나누면 칸이 너무 작아지므로, 열 수를 줄이고 여백도 줄인다
    let cols = 5; // 💡 모바일도 데스크탑과 동일하게 한 줄에 5장
    let galleryPadding = window.isNarrowViewport ? 24 : 60; // 좌우 여백
    let spacingX = (width - galleryPadding * 2) / cols;
    let spacingY = spacingX; // 정사각형 그리드로 통일
    let gallerySelfShift = -width * 0.05; // 💡 전체 레이아웃을 살짝 왼쪽으로
    let categoryGapY = spacingY * 0.5; // 💡 카테고리(A/B/C) 경계에 추가되는 세로 여백. 이 배수만 조정하면 여백 크기 조절 가능

    // 💡 사진을 칸 중심 기준으로 살짝 줄여서 그 사이로 집이 지나다닐 수 있는 틈을 만든다.
    // 대신 호버 시 커지는 절대 크기는 이전과 똑같이 유지되도록, 줄인 비율만큼 호버 배율을 키워서 상쇄한다.
    let fullDim = spacingX * 0.82; // 기존(축소 전) 칸 크기
    let shrinkFactor = 0.62;       // 이 비율만큼 줄임 (작을수록 더 많이 줄어듦 → 틈이 커짐)
    let baseDim = fullDim * shrinkFactor;
    let hoverScaleTarget = 1.6 / shrinkFactor; // 호버 시 절대 크기 = fullDim*1.6 (이전과 동일)

    // 💡 카테고리가 바뀌는 지점마다 진행 중인 줄을 마무리하고 새 줄(맨 왼쪽)로 강제 개행 + 여백을 쌓는다.
    // 전체 배치를 끝낸 뒤에야 정확한 총 높이를 알 수 있으므로, 우선 (열,행,누적여백) 기준으로만 배치하고
    // 세로 중앙 정렬은 마지막에 한 번에 적용한다.
    let col = 0;
    let rowIndex = 0;
    let extraGapAccum = 0;
    let prevCategory = null;
    let placed = [];

    for (let i = 0; i < allData.length; i++) {
        let source = allData[i];

        if (prevCategory !== null && source.category !== prevCategory) {
            if (col !== 0) { rowIndex++; col = 0; }
            extraGapAccum += categoryGapY;
        }
        prevCategory = source.category;

        let item = {
            id: `gallery_${i}`,
            renderKind: source.renderKind,
            rawX: (col - floor(cols / 2)) * spacingX + gallerySelfShift,
            rawY: rowIndex * spacingY + extraGapAccum,
            w: baseDim,
            h: baseDim,
            hoverScale: hoverScaleTarget,
            caption: source.caption,
            detailCaption: source.detailCaption,
            srcPath: source.srcPath,
            srcPathThumb: source.srcPathThumb || null,
            srcPathDark: source.srcPathDark || null, // 💡 flipbook 항목은 이 필드가 애초에 없어(undefined) 자연히 대상에서 빠짐
            srcPathDarkThumb: source.srcPathDarkThumb || null,
            // 💡 openFocusOn()이 확대(포커스) 시 모바일에서 원본 대신 쓸 용량 상한 축소본.
            srcPathMobileThumb: source.srcPathMobileThumb || null,
            srcPathDarkMobileThumb: source.srcPathDarkMobileThumb || null,
            // 💡 openFocusOn()이 확대(포커스) 시 데스크톱에서 원본 대신 쓸 2000px 상한 축소본.
            srcPathFocusThumb: source.srcPathFocusThumb || null,
            srcPathDarkFocusThumb: source.srcPathDarkFocusThumb || null,
            workNumber: source.workNumber,
            category: source.category,
            currentScale: 1.0,
            img: null,
            imgDark: null
        };
        placed.push(item);

        col++;
        if (col >= cols) { col = 0; rowIndex++; }
    }

    // 💡 강제 개행 때문에 총 행 수가 단순 ceil(개수/cols)가 아니게 됐으므로, 배치가 끝난 뒤
    // 실제 쌓인 높이를 기준으로 세로 중앙 정렬을 한 번에 적용한다.
    let totalRows = rowIndex + (col > 0 ? 1 : 0);
    let totalHeight = totalRows * spacingY + extraGapAccum;
    let offsetCenterY = -totalHeight / 2;

    for (let item of placed) {
        item.rawY += offsetCenterY;

        // 💡 texts.json 항목은 srcPath가 없다(null) — 이미지 로드를 아예 시도하지 않고
        // baseDim 크기의 빈 카드(캡션만 호버 시 표시)로 남겨둔다.
        // 💡 메모리 최적화 — 표시용 썸네일(srcPathThumb)이 있으면 그걸 로드하고, 없으면(아직
        // scripts/generate_thumbnails.py를 안 돌렸거나 이미 작은 원본) 기존처럼 원본을 쓴다.
        let imgPath = item.srcPathThumb || item.srcPath;
        if (imgPath) {
            loadImageCached(imgPath, img => {
                item.img = img;
                if (img && img.width > 1) {
                    let rawW = img.width;
                    let rawH = img.height;
                    if (rawW > rawH) {
                        item.h = baseDim * (rawH / rawW); item.w = baseDim;
                    } else {
                        item.w = baseDim * (rawW / rawH); item.h = baseDim;
                    }
                }
            });
            // 💡 다크모드가 이미 켜져있는 상태에서 갤러리가 (재)빌드되는 경우에도 다크 이미지를 놓치지 않음
            let darkPath = item.srcPathDarkThumb || item.srcPathDark;
            if (window.isDarkMode && darkPath) {
                loadImageCached(darkPath, img => { item.imgDark = img; });
            }
        }
        galleryItems.push(item);
    }
}

// 💡 모바일에서 사진/플립북(renderKind:'image'|'flipbook') 등장 빈도를 조금 올린다 — 요청 반영
// (처음엔 사진만이었는데, 플립북도 포함하는 것으로 정정). pickWeightedFromPool()에서 소비.
const MOBILE_IMAGE_FREQUENCY_BOOST = 1.5;

// 💡 통합 풀에서 완전 균등(random())이 아니라 가중치를 적용해서 하나 뽑는다 — 타이핑 플립북는
// TYPING_FLIPBOOK_FREQUENCY_WEIGHT를 곱해 등장 빈도를 낮추고, 모바일에서는 사진/플립북에
// MOBILE_IMAGE_FREQUENCY_BOOST를 곱해 등장 빈도를 높인다(그 외 항목은 가중치 1.0, 기존과 동일).
function pickWeightedFromPool(pool) {
    let totalWeight = 0;
    let weights = pool.map(item => {
        let w = 1.0;
        if (item.renderKind === 'typingFlipbook') w = TYPING_FLIPBOOK_FREQUENCY_WEIGHT;
        else if (window.isNarrowViewport && (item.renderKind === 'image' || item.renderKind === 'flipbook')) w = MOBILE_IMAGE_FREQUENCY_BOOST;
        totalWeight += w;
        return w;
    });
    let r = random(totalWeight);
    let acc = 0;
    for (let i = 0; i < pool.length; i++) {
        acc += weights[i];
        if (r < acc) return pool[i];
    }
    return pool[pool.length - 1]; // 부동소수점 오차로 못 걸리는 경우를 위한 안전망
}

// 💡 사진 중복 등장 방지(A+D 통합) — 활성 청크 창(±2, 최대 5청크가 동시에 떠 있음)은 물론, 화면
// 밖으로 나간 직후에도 곧바로 다시 나오지 않도록, 같은 항목이 "최근 몇 청크 안에서" 나왔으면
// 이번엔 후보에서 빼고 뽑는다. 거리 기준(청크 인덱스 차이) 하나로 두 요구사항을 함께 만족한다 —
// MIN_REAPPEAR_CHUNK_GAP(4)은 활성 창의 최대 폭(currentChunk±2, 즉 두 청크가 동시에 활성 창에
// 들어갈 수 있는 최대 차이 4)보다 크거나 같게 잡아서, "동시에 두 번 보임"과 "떠나자마자 바로
// 재등장"을 하나의 메커니즘으로 같이 막는다.
const MIN_REAPPEAR_CHUNK_GAP = 4;
let poolItemLastChunk = {}; // _poolId → 가장 최근에 배치됐던 chunkIndex

function pickWeightedFromPoolAvoidingRecent(pool, chunkIndex) {
    let eligible = pool.filter(item => {
        let last = poolItemLastChunk[item._poolId];
        return last === undefined || Math.abs(chunkIndex - last) >= MIN_REAPPEAR_CHUNK_GAP;
    });
    // 💡 후보가 다 걸러지면(풀이 작거나 청크당 개수가 많을 때) 빈 청크가 생기는 것보다 중복을
    // 허용하는 쪽이 낫다 — 원래 풀 전체로 폴백.
    let source = pickWeightedFromPool(eligible.length > 0 ? eligible : pool);
    poolItemLastChunk[source._poolId] = chunkIndex;
    return source;
}

// 💡 [min,max) 구간에서 이미 배치된 좌표들(placedPositions)과 minGap 이상 떨어진 값을 뽑는다.
// maxRetry번 시도해도 못 찾으면 마지막으로 뽑은 값을 그냥 반환(겹침 허용, 무한루프 방지 최우선).
function pickSpacedPosition(minVal, maxVal, placedPositions, minGap, maxRetry) {
    let candidate = random(minVal, maxVal);
    let attempts = 0;
    while (attempts < maxRetry) {
        let tooClose = placedPositions.some(p => abs(candidate - p) < minGap);
        if (!tooClose) break;
        candidate = random(minVal, maxVal);
        attempts++;
    }
    return candidate;
}

function generateChunk(chunkIndex) {
    if (!dataListLoaded) return;
    if (chunkMemory[chunkIndex]) return;

    let newItems = [];
    let startX = chunkIndex * chunkWidth;
    let numItems = floor(random(DENSITY_MIN, DENSITY_MAX));
    let mobilePadding = 30; // 💡 모바일에서 사진이 화면 좌우 가장자리에 딱 붙지 않도록 하는 여백
    let minGapForPlatform = window.isNarrowViewport ? MIN_GAP_MOBILE : MIN_GAP;
    // 💡 이 청크 안에서 지금까지 배치한 아이템들의 "스크롤 축" 좌표 — 데스크탑은 가로(pX),
    // 모바일은 세로(scrollAxisPos). 청크 경계를 넘나드는 간격은 범위 밖이라 청크마다 새로 시작한다.
    let placedAxisPositions = [];

    if (mainDisplayPool.length === 0) {
        if (chunkImagePaths[chunkIndex]) {
            for (let p of chunkImagePaths[chunkIndex]) {
                if (globalTextureCache[p]) {
                    if (!isTexturePathStillNeeded(p, chunkIndex)) queueDisposeCachedImage(globalTextureCache[p]);
                    delete globalTextureCache[p];
                }
            }
        }
        chunkMemory[chunkIndex] = newItems; chunkImagePaths[chunkIndex] = []; return;
    }

    for (let i = 0; i < numItems; i++) {
        // 💡 통합 풀에서 1회 선택 — 타이핑 플립북만 TYPING_FLIPBOOK_FREQUENCY_WEIGHT만큼 가중치를
        // 낮춰서 뽑고(등장 빈도 조절), 나머지는 기존과 동일하게 순수 개수 비율대로 고른다.
        // 같은 항목이 최근 청크(MIN_REAPPEAR_CHUNK_GAP 이내)에서 이미 나왔으면 이번엔 후보에서
        // 뺀다(활성 창 안 동시 중복 + 화면을 벗어나자마자 재등장 방지, 둘 다 이 하나로 처리).
        // "고른 걸 어떻게 그릴지"는 아래에서 source.renderKind로 분기한다.
        let source = pickWeightedFromPoolAvoidingRecent(mainDisplayPool, chunkIndex);
        // 💡 데스크탑: pX가 곧 가로 스크롤 축 좌표(rawX)라 여기서 간격 검사 대상. 모바일: pX는 화면
        // 폭 안에 가둔 "가로 위치"일 뿐 스크롤 축이 아니라 간격 검사 대상이 아니고, 실제 스크롤
        // (세로 이동)을 담당하는 scrollAxisPos 쪽이 간격 검사 대상이다.
        let pX, scrollAxisPos;
        if (window.isNarrowViewport) {
            pX = random(mobilePadding, width - mobilePadding);
            scrollAxisPos = pickSpacedPosition(startX + 200, startX + chunkWidth - 200, placedAxisPositions, minGapForPlatform, MAX_RETRY);
            placedAxisPositions.push(scrollAxisPos);
        } else {
            pX = pickSpacedPosition(startX + 200, startX + chunkWidth - 200, placedAxisPositions, minGapForPlatform, MAX_RETRY);
            placedAxisPositions.push(pX);
            scrollAxisPos = null;
        }

        if (source.renderKind === 'flipbook') {
            // 💡 플립북은 기존부터 baseDim에 1.2배를 추가로 곱해왔다(Flipbook 생성자의 scale 인자) —
            // 통합 풀 전환 이후에도 이 차이를 유지하되, renderKind === 'flipbook'일 때만 곱한다는 것을
            // 여기 이렇게 명시적으로 남겨서 암묵적 차이로 묻히지 않도록 한다.
            const FLIPBOOK_SCALE_BONUS = 1.2;
            // 💡 항목별 mainDisplayScale + 모바일 레이아웃 배율을 baseDim에 반영 (곱셈으로 중첩)
            let mobileFactor = window.isNarrowViewport ? MOBILE_MAIN_PHOTO_SCALE : 1.0;
            let baseDim = 350 * imageGlobalScale * (source.mainDisplayScale || 1.0) * mobileFactor;
            // #모바일 💡 mainDisplayScale이 큰 항목은 mobileFactor를 곱해도 화면보다 커서 항상
            // 양쪽 밖으로 넘치는 채로 고정 배치되던 버그 — 화면 폭의 일정 비율을 넘지 않게 상한.
            if (window.isNarrowViewport) baseDim = min(baseDim, width * MOBILE_MAX_ITEM_WIDTH_RATIO);
            // #모바일 💡 baseDim(폭 추정치)을 알고 난 뒤 pX를 다시 뽑아, 양 끝이 화면 폭을 넘지 않게 한다.
            // Flipbook은 imageMode(CENTER)라 pX가 "중심" x좌표 — half-width(baseDim/2)만큼 안쪽으로
            // 들여서 뽑아야 한다(그렇지 않으면 왼쪽 절반이 화면 밖으로 나가는 경우가 있었음).
            if (window.isNarrowViewport) {
                // 💡 사진과 동일한 이유로(위 참고) — baseDim 추정치가 화면보다 크면 항상 같은 쪽
                // 경계로 고정되던 것을 min/max 정리로 좌우 모두에 자연스럽게 흩어지도록 고침.
                let fbHalfW = baseDim / 2;
                let fbA = mobilePadding + fbHalfW;
                let fbB = width - mobilePadding - fbHalfW;
                pX = random(min(fbA, fbB), max(fbA, fbB));
            }
            let fb = new Flipbook(pX, 100, FLIPBOOK_SCALE_BONUS);
            fb.srcPath = source.frames[0];
            fb.caption = source.caption || "";
            fb.detailCaption = source.detailCaption || "상세 설명이 없습니다.";
            fb.frames = new Array(source.frames.length);
            // 💡 메모리 최적화 — 프레임별 표시용 썸네일(framesThumb, scripts/generate_thumbnails.py로
            // 생성)이 있으면 그걸 로드한다. 길이가 항상 frames와 같도록 스크립트 쪽에서 보장한다
            // (원본이 이미 작아 썸네일이 없는 인덱스는 원본 경로를 그대로 채워 넣음).
            fb.framePaths = (source.framesThumb && source.framesThumb.length === source.frames.length)
                ? source.framesThumb : source.frames;
            fb._framesRequested = new Array(source.frames.length).fill(false);
            // 💡 지연 로딩(메모리 최적화) — 청크가 생성되는 즉시 처음 몇 장(FLIPBOOK_PRELOAD_RADIUS,
            // Flipbook.js 참고 — 스크러빙 중 로딩이 못 따라와 검게 깜빡이는 것을 줄이기 위해 1→3으로
            // 넓힘)을 미리 요청해두고, 나머지는 실제로 스크러빙해서 그 인덱스 근처에 다다랐을 때
            // Flipbook.update()/updateByScrollY()가 그때그때 요청한다. 끝까지 스크러빙하지 않으면
            // 전체 프레임을 다 받지는 않는다(여전히 전량 로드는 아님).
            fb._ensureFramesLoaded(0);

            // 💡 Flipbook은 imageMode(CENTER)로 그려져서 y가 "중심"인데, random(120, height-baseDim-150)은
            // y를 "코너"(위쪽 끝)처럼 취급하는 공식이었다 — 그러면 최대값(height-baseDim-150)에서도
            // 실제 이미지 아래쪽 끝은 그보다 baseDim/2만큼 더 위에서 끝나버려, 화면 아래쪽 절반을
            // 전혀 못 쓰고 위쪽에만 몰리는 버그가 있었다. 중심 기준으로 상/하 여백을 절반씩 준다.
            let fbHalfH = baseDim / 2;
            let fbYMin = 120 + fbHalfH;
            let fbYMax = max(fbYMin, height - 150 - fbHalfH);

            newItems.push({
                id: 'obs_' + (obstacleIdCounter++),
                renderKind: 'flipbook',
                rawX: pX,
                scrollAxisPos: scrollAxisPos, // 💡 모바일 전용: 세로 스크롤 축 좌표 (데스크탑에서는 null, 안 씀)
                scrollFactor: window.isNarrowViewport
                    ? random(MOBILE_SCROLL_FACTOR_MIN, MOBILE_SCROLL_FACTOR_MAX)
                    : random(0.8, 1.15),
                fbInstance: fb,
                srcPath: fb.srcPath,
                caption: fb.caption,
                detailCaption: fb.detailCaption,
                y: random(fbYMin, fbYMax)
            });

        } else if (source.renderKind === 'typingFlipbook') {
            // 💡 이미지 브랜치와 동일하게 mainDisplayScale + 모바일 배율을 곱해서 실제 표시 크기에
            // 정확히 반영한다(Flipbook 브랜치처럼 고정 보너스만 곱하고 mainDisplayScale을 사실상
            // 무시하는 기존 방식은 따르지 않음 — 이미지 브랜치가 이 필드를 올바르게 반영하는 쪽이라
            // 그 패턴을 따른다).
            let mobileFactor = window.isNarrowViewport ? MOBILE_MAIN_PHOTO_SCALE : 1.0;
            // 💡 image/flipbook과 동일하게 imageGlobalScale도 곱해서 "전체적으로" 커지게 함
            // (imageGlobalScale=1.5가 기본값으로 확정됨 — 더 이상 실험 값이 아님)
            let tfScale = (source.mainDisplayScale || 1.0) * mobileFactor * imageGlobalScale;
            // 💡 TypingFlipbook은 생성 시점에 이미지 로드를 기다릴 필요가 없어(순수 텍스트),
            // this.w/this.h가 생성자에서 즉시 확정된다 — 그 값으로 바로 모바일 pX 재조정이 가능하다.
            let tf = new TypingFlipbook(pX, 100, tfScale, source.text, source.link, source.style);
            // #모바일 💡 TypingFlipbook도 imageMode(CENTER)와 동일하게 중심 기준이라, Flipbook과
            // 같은 이유로 half-width(tf.w/2)만큼 안쪽으로 들여서 뽑아야 한다.
            if (window.isNarrowViewport) {
                let tfHalfW = tf.w / 2;
                pX = random(mobilePadding + tfHalfW, max(mobilePadding + tfHalfW, width - mobilePadding - tfHalfW));
                tf.rawX = pX;
            }

            // 💡 TypingFlipbook도 drawY를 "중심"으로 취급해서 그리므로(getCollisionBox의
            // y: drawY - h/2 참고), Flipbook과 동일한 이유로 상/하 여백을 절반씩 줘야 한다.
            let tfHalfH = tf.h / 2;
            let tfYMin = 120 + tfHalfH;
            let tfYMax = max(tfYMin, height - 150 - tfHalfH);

            newItems.push({
                id: 'obs_' + (obstacleIdCounter++),
                renderKind: 'typingFlipbook',
                rawX: pX,
                scrollAxisPos: scrollAxisPos, // 💡 모바일 전용: 세로 스크롤 축 좌표 (데스크탑에서는 null, 안 씀)
                scrollFactor: window.isNarrowViewport
                    ? random(MOBILE_SCROLL_FACTOR_MIN, MOBILE_SCROLL_FACTOR_MAX)
                    : random(0.8, 1.15),
                tfInstance: tf,
                y: random(tfYMin, tfYMax)
            });

        } else if (source.renderKind === 'memo') {
            // 💡 사진/플립북과 동일한 통합 풀에서 뽑힌 메모장 — 위치/스크롤 계산은 완전히 동일한
            // 패턴이고, 실제 카드는 MemoWidget 인스턴스(mwInstance)가 그린다.
            let mobileFactor = window.isNarrowViewport ? MOBILE_MAIN_PHOTO_SCALE : 1.0;
            // 💡 image/flipbook과 동일하게 imageGlobalScale도 곱해서 "전체적으로" 커지게 함
            // (imageGlobalScale=1.5가 기본값으로 확정됨 — 더 이상 실험 값이 아님)
            let memoScale = (source.mainDisplayScale || 1.0) * mobileFactor * imageGlobalScale;
            let mw = new MemoWidget(pX, 100, MEMO_BASE_W * memoScale, MEMO_BASE_H * memoScale, source.text);
            // #모바일 💡 메모장도 renderX가 "중심" 기준(MemoWidget.getCollisionBox() 참고)이라,
            // Flipbook/TypingFlipbook과 같은 이유로 half-width(mw.w/2)만큼 안쪽으로 들여서 뽑아야
            // 왼쪽 절반이 화면 밖으로 나가지 않는다(예전엔 이 보정이 빠져있던 버그).
            if (window.isNarrowViewport) {
                let mwHalfW = mw.w / 2;
                pX = random(mobilePadding + mwHalfW, max(mobilePadding + mwHalfW, width - mobilePadding - mwHalfW));
            }

            // 💡 Flipbook/TypingFlipbook과 동일한 이유로 중심 기준 상/하 여백을 절반씩 준다.
            let mwHalfH = mw.h / 2;
            let mwYMin = 120 + mwHalfH;
            let mwYMax = max(mwYMin, height - 150 - mwHalfH);

            newItems.push({
                id: 'obs_' + (obstacleIdCounter++),
                renderKind: 'memo',
                rawX: pX,
                scrollAxisPos: scrollAxisPos, // 💡 모바일 전용: 세로 스크롤 축 좌표 (데스크탑에서는 null, 안 씀)
                scrollFactor: window.isNarrowViewport
                    ? random(MOBILE_SCROLL_FACTOR_MIN, MOBILE_SCROLL_FACTOR_MAX)
                    : random(0.8, 1.15),
                mwInstance: mw,
                y: random(mwYMin, mwYMax)
            });

        } else {
            // 💡 renderKind === 'image' (showInMain !== false인 항목만 통합 풀에 이미 포함되어 있음 — 로드 시점에 한 번만 필터링해둠)
            // 💡 항목별 mainDisplayScale + 모바일 레이아웃 배율을 baseDim에 반영 (곱셈으로 중첩)
            let mobileFactor = window.isNarrowViewport ? MOBILE_MAIN_PHOTO_SCALE : 1.0;
            let baseDim = 350 * imageGlobalScale * (source.mainDisplayScale || 1.0) * mobileFactor;
            // 💡 모바일: baseDim(폭 추정치)을 알고 난 뒤에 pX를 다시 뽑아서, 사진의 오른쪽 끝이
            // 화면 폭을 넘어가지 않도록 한다 (위에서 미리 뽑은 pX는 폭을 몰랐을 때의 값이라 버림).
            // 💡 [버그] baseDim이 화면 폭보다 큰 경우(mainDisplayScale이 큰 항목들) 위쪽
            // random(mobilePadding, width-mobilePadding-baseDim)의 두 번째 인자가 mobilePadding보다
            // 작아져서(음수) max()로 인해 항상 mobilePadding으로 고정됐다 — 큰 사진이 전부 항상
            // 왼쪽 가장자리에 고정된 채 오른쪽으로만 넘치고, 왼쪽으로 넘치는 배치는 전혀 안 나온
            // 원인. 두 경계를 작은/큰 순서로 정리해서 넘기면, 못 다 들어갈 때도 화면 정중앙을
            // 사이에 두고 좌우 어느 쪽으로든 자연스럽게 넘치도록 흩어진다(들어갈 때는 기존과 동일).
            if (window.isNarrowViewport) {
                let pXA = mobilePadding;
                let pXB = width - mobilePadding - baseDim;
                pX = random(min(pXA, pXB), max(pXA, pXB));
            }
            let itemClone = {
                id: 'obs_' + (obstacleIdCounter++),
                renderKind: 'image',
                type: source.type || 'image', // 💡 'drawing'이면 아래 obstacle 등록 루프에서 걸러져 캐릭터가 밟고 지나감
                // 💡 실험 중: 사진마다 배치 각도를 살짝 무작위로 틀어본다(시각 효과만 — 충돌
                // 판정/클릭 히트박스는 기존처럼 회전 없는 사각형 그대로라 별도 계산 불필요).
                rotationAngle: radians(random(-8, 8)),
                rawX: pX,
                scrollAxisPos: scrollAxisPos, // 💡 모바일 전용: 세로 스크롤 축 좌표 (데스크탑에서는 null, 안 씀)
                // 💡 모바일 화면이 작아 패럴랙스 차이가 잘 안 보이는 문제 — 모바일에서는 훨씬 넓은 범위로 뽑는다
                scrollFactor: window.isNarrowViewport
                    ? random(MOBILE_SCROLL_FACTOR_MIN, MOBILE_SCROLL_FACTOR_MAX)
                    : random(0.8, 1.15),
                caption: source.caption || "",
                detailCaption: source.detailCaption || "상세 설명이 없습니다.",
                srcPath: source.srcPath,
                srcPathThumb: source.srcPathThumb || null,
                srcPathDark: source.srcPathDark || null,
                srcPathDarkThumb: source.srcPathDarkThumb || null,
                // 💡 force_original(길이가 긴 사진 규칙) 대상 항목에만 존재하는 모바일 전용 축소본.
                srcPathMobileThumb: source.srcPathMobileThumb || null,
                srcPathDarkMobileThumb: source.srcPathDarkMobileThumb || null,
                // 💡 openFocusOn()이 확대(포커스) 시 데스크톱에서 원본 대신 쓸 2000px 상한 축소본
                // (force_original이 아닌 항목만 존재 — force_original 항목은 srcPathThumb 자체가
                // 이미 이 상한이라 별도로 없음).
                srcPathFocusThumb: source.srcPathFocusThumb || null,
                srcPathDarkFocusThumb: source.srcPathDarkFocusThumb || null,
                img: null,
                imgDark: null,
                w: baseDim,
                h: baseDim,
                y: 150
            };

            // 💡 메모리 최적화 — 표시용 썸네일(srcPathThumb, scripts/generate_thumbnails.py로 생성)이
            // 있으면 그걸 로드한다. 원본(srcPath)은 itemClone에 계속 남아있어 필요하면(고해상도가
            // 필요한 곳) 언제든 따로 쓸 수 있다 — 이 화면(작게 흩뿌려진 사진)에서만 썸네일을 쓴다.
            // 💡 모바일 — force_original 항목(srcPathThumb가 없음)은 데스크톱에선 의도적으로
            // 원본을 그대로 쓰지만, 모바일이 그 초대형 원본(60~120MB 디코딩)을 그대로 받으면
            // 메모리 부족으로 탭이 죽을 수 있다. srcPathMobileThumb(용량 상한 축소본)이 있으면
            // 모바일에서 최우선으로 그걸 쓴다.
            let imgPath = pickMobileAwarePath(itemClone.srcPathMobileThumb, itemClone.srcPathThumb, source.srcPath);

            loadImageCached(imgPath, img => {
                itemClone.img = img;
                if (img && img.width > 1) {
                    let rawW = img.width; let rawH = img.height;
                    if (rawW > rawH) { itemClone.h = baseDim * (rawH / rawW); }
                    else { itemClone.w = baseDim * (rawW / rawH); }

                    // #모바일 💡 가로로 긴(파노라마형) 사진은 위 분기에서 폭이 항상 baseDim
                    // 그대로라(높이만 줄어듦) 좁은 모바일 화면 폭을 쉽게 넘어선다. 원래 의도는
                    // "회전시켜서 세로로 길게 보이게" 하는 것이었는데, 이전 구현(±18~35도 사이
                    // 아무 값이나 랜덤)은 각도가 얕은 쪽으로 뽑히면 여전히 가로로 넓게 걸쳐서
                    // 의도한 효과가 안 나왔다(가로세로비가 극단적인 사각형은 애초에 얕은 회전으로는
                    // 가로 폭이 거의 안 줄어듦 — 90도에 가까워져야 실제로 세로가 길어짐). 이제는
                    // 가로세로비가 클수록 90도에 가까운 각도로 "확실히" 돌아가도록 목표각을 정하고,
                    // 그 근처(±8도)에서만 랜덤 변주를 준다 — 항상 세로로 길게 나오는 걸 보장한다.
                    // 세로/정방형 사진, 데스크톱은 기존 각도(-8~8도) 그대로 둔다. 이미지가 로드된
                    // 뒤에야 실제 가로세로비를 알 수 있어 여기(콜백)에서 rotationAngle을 다시
                    // 정한다 — img가 없으면 아직 아무것도 안 그려지므로 나중에 바뀌어도 안 튄다.
                    if (window.isNarrowViewport && rawW > rawH) {
                        let aspectRatio = rawW / rawH;
                        if (aspectRatio > 1.6) {
                            let t = constrain((aspectRatio - 1.6) / (4.0 - 1.6), 0, 1);
                            let targetTilt = lerp(30, 85, t); // 넓을수록 90도에 가깝게(=세로로 길어짐)
                            let jitter = 8;
                            let sign = random() < 0.5 ? -1 : 1;
                            itemClone.rotationAngle = radians(sign * (targetTilt + random(-jitter, jitter)));

                            // 💡 [버그] rawX(=화면 X 고정 위치, b.x)는 회전을 전혀 모르는 채로 이미
                            // "회전 전" 폭(baseDim, 예 1260px)을 기준으로 뽑혀 있었다(위 pX 재계산
                            // 참고) — mainDisplayScale이 큰 극단적 파노라마(A-2_001 등)는 baseDim이
                            // 화면 폭보다 훨씬 커서 pX 재계산 공식(random(pad, width-pad-baseDim))이
                            // 항상 음수 범위로 붕괴해 pX=pad에 고정됐다. 중심(cx=x+w/2)이
                            // pad+baseDim/2로, 화면 밖(수백px)에 박혀 있었던 것 — 회전해서 눈에
                            // 보이는 폭 자체는 좁아져도(≈415px) 그 좁은 상자가 화면 밖 중심을 축으로
                            // 돌아가니 그대로 안 보였다("단순 회전만 해서 화면 안에 안 들어옴"이 정확한
                            // 진단). 이제 실제로 화면에 보이는 회전된 경계상자(AABB) 폭을 계산해서,
                            // 그 중심이 화면 안에 들어오도록 rawX를 다시 잡는다.
                            let rotAabbW = itemClone.w * Math.abs(Math.cos(itemClone.rotationAngle)) +
                                           itemClone.h * Math.abs(Math.sin(itemClone.rotationAngle));
                            let halfAabbW = rotAabbW / 2;
                            let safeMin = mobilePadding + halfAabbW;
                            let safeMax = width - mobilePadding - halfAabbW;
                            // 💡 [버그2 재수정] 화면 정중앙(width/2) 고정값으로 폴백했더니, 안 들어가는
                            // 큰 사진들이 전부 "항상 똑같은 한 지점"에만 나와서 이번엔 왼쪽으로 치우친
                            // 배치가 전혀 안 나왔다("왼쪽에 겹치는 큰 사진이 없다"). safeMin>safeMax인
                            // 경우(=화면보다 커서 못 다 들어감)에도 두 값은 여전히 항상 정중앙을 사이에
                            // 두고 있다(safeMax<width/2<safeMin) — random()에 두 값을 작은/큰 순서로만
                            // 정리해서 넘기면, 못 들어갈 때도 정중앙을 기준으로 좌우 어느 쪽으로도
                            // 자연스럽게 흩어진다(들어갈 때는 기존과 동일하게 화면 안에서 랜덤).
                            let safeCx = random(min(safeMin, safeMax), max(safeMin, safeMax));
                            itemClone.rawX = safeCx - itemClone.w / 2; // b.cx = b.x + b.w/2 이 safeCx가 되도록 역산
                        }
                    }
                }
                // 💡 [결론: 가로형 사진 y 쏠림 버그의 원인] y 범위를 baseDim(정사각형 가정치, 예 350)
                // 기준으로 계산하면, 실제 높이가 그보다 훨씬 작은 가로형 사진(itemClone.h가 위에서
                // 이미 축소됨)에게는 필요 이상으로 넓은 "아래쪽 여백"을 강제로 남겨서, 화면 위쪽의
                // 좁은 구간에만 몰리게 됐다. 보정이 끝난 실제 itemClone.h로 범위를 계산해야
                // 가로형 사진도 화면 아래쪽까지 넓게 퍼져서 배치된다. img 로드가 끝난 뒤(=itemClone.h가
                // 확정된 뒤)에만 계산하므로, 렌더링 시점(img가 있어야 실제로 그려짐)에는 항상 이미
                // 올바른 값이 반영돼 있다.
                itemClone.y = random(120, height - itemClone.h - 150);
            });
            // 💡 다크모드가 이미 켜져있는 상태에서 새 청크가 생성되는 경우(스크롤 중 등)에도
            // 다크 이미지를 놓치지 않도록 생성 시점에 함께 요청. 다크모드를 안 쓰면 이 분기 자체가
            // 실행되지 않으므로 추가 메모리 부담이 없다.
            if (window.isDarkMode && itemClone.srcPathDark) {
                loadImageCached(pickMobileAwarePath(itemClone.srcPathDarkMobileThumb, itemClone.srcPathDarkThumb, itemClone.srcPathDark), img => { itemClone.imgDark = img; });
            }

            newItems.push(itemClone);
        }
    }
    // 💡 메모리 누수 수정 — 이 청크가 예전에 한 번 생성됐다가 chunkMemory에서만 지워지고
    // (§1 이미지 캐시 창 ±4가 메타데이터 창 ±2보다 넓어서 아직 이미지 캐시 쪽엔 안 지워짐)
    // 사용자가 다시 이 위치로 돌아와 지금 재생성되는 경우, 청크 내용은 매번 새로 뽑는 무작위라
    // 예전과 다른 사진들로 채워진다 — 그대로 chunkImagePaths[chunkIndex]를 덮어쓰면 예전
    // 사진들의 경로가 어떤 chunkImagePaths 항목에도 안 남아 globalTextureCache에서 영원히
    // 안 지워지는(참조를 잃은) 고아 이미지로 남는다. 덮어쓰기 직전에 예전 경로부터 지운다.
    if (chunkImagePaths[chunkIndex]) {
        for (let p of chunkImagePaths[chunkIndex]) {
            if (globalTextureCache[p]) {
                if (!isTexturePathStillNeeded(p, chunkIndex)) queueDisposeCachedImage(globalTextureCache[p]);
                delete globalTextureCache[p];
            }
        }
    }
    chunkMemory[chunkIndex] = newItems;
    chunkImagePaths[chunkIndex] = collectChunkImagePaths(newItems);
}

function setupStrokeLayer() {
    strokeLayer = createGraphics(Math.ceil(width / brushScale), Math.ceil(height / brushScale));
    strokeLayer.pixelDensity(1);
    strokeLayer.noSmooth();
    strokeLayer.clear();
}

// 💡 히트박스(타원) 겹침 해소: selfShape가 obstacles 중 하나와 겹치면
//    그 장애물 타원 경계선 위의 가장 가까운 지점으로 밀어냄.
//    두 타원 반경의 합을 "정규화된 거리(각 축을 그 축의 반경 합으로 나눈 거리)" 기준으로 판정 —
//    rx===ry(원)인 경우엔 기존 원-원 겹침 판정과 완전히 동일하게 동작함.
// shape: { cx, cy, rx, ry }
function resolveHitboxOverlap(selfShape, obstacles) {
    let cx = selfShape.cx, cy = selfShape.cy;
    for (let obs of obstacles) {
        let effRx = selfShape.rx + obs.rx;
        let effRy = selfShape.ry + obs.ry;
        let dx = cx - obs.cx;
        let dy = cy - obs.cy;
        let normDist = sqrt((dx / effRx) * (dx / effRx) + (dy / effRy) * (dy / effRy));
        if (normDist < 1) {
            if (normDist < 0.0001) { dx = effRx; dy = 0; normDist = 1; } // 완전히 겹친 경우 임의 방향으로 밀어냄
            let scale = 1 / normDist;
            cx = obs.cx + dx * scale;
            cy = obs.cy + dy * scale;
        }
    }
    return { cx, cy };
}

function mouseWheel(event) {
    let detailModal = document.getElementById('image-detail-modal');
    let guestbookModal = document.getElementById('guestbookPopup');
    if ((detailModal && detailModal.style.display === 'flex') ||
        (guestbookModal && guestbookModal.style.display === 'flex')) return;

    // 💡 사진 찍기 모드에서는 좌우 드래그 외의 모든 마우스 상호작용을 막는다
    if (window.isPhotoMode) return false;

    // 💡 메모장 위에서 휠을 굴리면 사이트 스크롤/줌 대신 메모 내용만 스크롤한다.
    if (currentlyHoveredMemo) {
        currentlyHoveredMemo.handleWheel(event.delta);
        return false;
    }

    // 💡 갤러리 모드에서는 스크롤이 확대/축소 대신 상하 이동으로 동작한다 (메인 모드는 기존 줌 유지)
    // 💡 velocityY에 실어서(직접 offsetY를 바꾸지 않고) draw()의 감쇠 루프가 이어받아 미끄러지게
    // 한다 — PC 드래그 패닝(velocityX)/모바일 스크롤과 동일한 느낌을 갤러리 휠 스크롤에도 맞춘다.
    // 포커스(확대) 중엔 사진 포커스 드래그 잠금과 동일한 이유로 배경 스크롤 자체를 잠근다.
    if (window.isGalleryMode) {
        if (!isFocusLockingScroll()) {
            velocityY = constrain(velocityY - event.delta * 0.6, -40, 40);
            offsetY += velocityY;
        }
        return false;
    }

    // 💡 모바일(좁은 화면) MAIN 모드: 사진이 화면 폭 안에 고정되어 있으므로 줌 대신 세로 스크롤로 탐색
    if (window.isNarrowViewport) {
        // 💡 터치스크린은 보통 wheel 이벤트를 안 쓰지만, 트랙패드가 달린 기기(아이패드+키보드 등)나
        // 데스크톱 브라우저의 모바일 에뮬레이션(반응형 모드)에서는 실제로 이 경로를 탄다 — 포커스
        // (확대) 중엔 touchMoved()와 동일하게 배경 스크롤을 잠가야 한다(안 그러면 포커스된 플립북/
        // 사진 뒤에서 배경이 같이 스크롤되어 버렸다).
        if (!isFocusLockingScroll()) { mobileScrollOffset -= event.delta; }
        return false;
    }

    targetZoom -= event.delta * 0.0008;
    targetZoom = constrain(targetZoom, 0.3, 1.0);
    return false;
}

// 💡 실제 터치스크린에서의 스와이프는 wheel 이벤트가 아니라 touchstart/move/end로 들어온다.
// mobileScrollOffset을 mouseWheel()에서만 갱신하면 마우스/트랙패드에서는 동작해도
// 손가락 스와이프로는 전혀 반응하지 않는다 — 그래서 손가락이 움직인 만큼 직접 반영한다.
// 💡 메모장이 최대화된 상태면 배경(세계) 스크롤을 잠근다 — PC의 isOverUI(배경 드래그 잠금)와
// 동일한 이유. 메모장 "내용" 스크롤은 이 함수와 무관한 별도 경로(touchMoved()의
// currentlyHoveredMemo 처리)로 항상 동작한다.
function isAnyMemoMaximized() {
    return memos.some(m => m.mwInstance.isMaximized);
}

// 💡 사진/명함이 포커스(확대)된 동안은 PC의 isOverUI와 동일하게 배경(세계) 스크롤을 잠근다 —
// 이 체크가 빠져 있어서 포커스 확대 중에 스와이프하면 배경 세계도 같이 밀리는 버그가 있었다
// (실기기 확인). 닫히는 애니메이션 중(isClosingFocus)엔 PC와 동일하게 다시 풀어준다.
function isFocusLockingScroll() {
    return !!focusedBox && !isClosingFocus;
}

function isMobileMainScrollTarget() {
    return window.isNarrowViewport && !window.isGalleryMode && !window.isPhotoMode && !isAnyModalOpen() && !isAnyMemoMaximized() && !isFocusLockingScroll();
}

// 💡 GALLERY 모드는 데스크탑에서 마우스 휠(offsetY)로만 스크롤되도록 만들어져 있었고,
// 모바일 터치 드래그로 offsetY를 갱신하는 경로가 애초에 없었다 — 그래서 갤러리에서
// 스크롤이 전혀 안 됐다. MAIN 모드와 동일한 터치 스크롤 메커니즘을 공유하되, 갱신 대상만
// (mobileScrollOffset이 아니라) offsetY로 다르게 잡는다.
function isMobileGalleryScrollTarget() {
    return window.isNarrowViewport && window.isGalleryMode && !window.isPhotoMode && !isAnyModalOpen() && !isAnyMemoMaximized() && !isFocusLockingScroll();
}

// 💡 커스텀 touchStarted/Moved/Ended를 정의하면 브라우저의 마우스 이벤트 합성 타이밍이
// 기기/브라우저마다 달라서(특히 손을 대자마자 움직이는 드래그의 경우) mousePressed/mouseReleased가
// 안정적으로 안 걸릴 수 있다 — 그래서 캐릭터/스티커 관련 상호작용은 합성에 기대지 않고
// 여기서 직접 mousePressed()/mouseReleased()를 호출해 확정적으로 처리한다.
function isAnyCharDraggingTouch() {
    // 💡 연필은 "펜촉을 들고만 있는 상태"(붙었지만 아직 그리기 전, isDrawing=false)에서는 배경을
    // 자유롭게 스크롤할 수 있어야 한다(요청 반영) — 실제로 "꾹 눌러" 그리기 모드에 들어간
    // 동안(isDrawing=true)만 그 드래그가 그림을 그리는 동작이므로 화면이 같이 움직이면 안 된다.
    return pebble.isDragging || boxChar.isDragging || doodles.some(d => d.isDragging) ||
        memos.some(m => m.mwInstance.isDragging) ||
        (pencilChar && pencilChar.isAttached && pencilChar.isDrawing);
}

function touchStarted(event) {
    if (touches.length === 0) return true;

    // 💡 모달(방명록/피드백 팝업 등)이 열려있는 동안은 그 안의 입력창(input/textarea)을 탭해도
    // 여기서 항상 preventDefault(return false)하던 게 브라우저의 기본 "탭하면 포커스+키보드 열기"
    // 동작까지 막아버려서 글자를 입력할 수 없었다. UI_ELEMENT_SELECTOR엔 input/textarea가 없어서
    // isClickOnUIElement로도 걸러지지 않았던 문제 — 모달이 열려있으면 통째로 손대지 않는다.
    if (isAnyModalOpen()) return true;

    // 💡 DOM UI 버튼(다크모드 토글, 모달 닫기/more 등) 위의 터치는 여기서 손대지 않고 그대로
    // 흘려보내야 브라우저가 정상적으로 클릭을 발생시킨다. 이 함수가 항상 preventDefault(return false)
    // 하도록 되어 있어서, 이 가드가 없으면 캔버스 바깥 DOM 버튼도 터치가 전혀 안 먹었다.
    if (isClickOnUIElement(event)) return true;

    // 💡 연필은 탭/꾹누르기/3초누르기를 구분하는 자체 홀드 상태 머신이 있어서, 터치 시작 시점을
    // 명시적으로 알려줘야 한다(줌 보정된 좌표로 근접 판정을 하므로 zoomedMouseX/Y와 동일한 공식 사용).
    if (pencilChar) {
        let touchZX = (mouseX - width / 2) / zoomLevel + width / 2;
        let touchZY = (mouseY - height / 2) / zoomLevel + height / 2;
        pencilChar.handleTouchStart(touchZX, touchZY);
    }

    // 💡 이제 탭/드래그 모두 여기서 직접 mousePressed()를 호출해 확정적으로 처리하므로(위 주석 참고),
    // 브라우저의 마우스 이벤트 합성에 더 이상 기대지 않는다 — 항상 preventDefault해서 중복 실행을 막는다.
    // p5는 커스텀 touchStarted를 정의해도 mouseX/mouseY는 내부적으로 터치 좌표로 계속 갱신해주므로
    // mousePressed()가 그 좌표를 그대로 읽어 정상 동작한다.
    mousePressed();

    prevPinchDist = null; // 💡 손가락 수가 바뀌는 시작점이라 항상 리셋(핀치 중 급격한 튐 방지)

    if (isAnyCharDraggingTouch()) {
        // 캐릭터/스티커가 집혔으면 이번 터치는 완전히 그쪽 몫 — 페이지 스크롤 판정은 건너뛴다.
        mobileTouchScrollActive = false;
    } else if (isMobileMainScrollTarget() || isMobileGalleryScrollTarget() || currentlyHoveredMemo) {
        // 💡 메모장 위에서 시작한 터치도(최대화로 배경 스크롤이 잠긴 상태 포함) 좌표를 추적해야
        // touchMoved()의 메모장 내용 스크롤이 정상적으로 델타를 계산할 수 있다.
        mobileTouchStartX = touches[0].x;
        mobileTouchStartY = touches[0].y;
        lastTouchScrollY = touches[0].y;
        mobileScrollVelocity = 0;
        mobileScrollVelocitySample = 0; // 💡 이전 제스처의 잔여 속도가 새 제스처로 새어들지 않도록
    }
    return false;
}

function touchMoved(event) {
    if (touches.length === 0) return true;
    if (isAnyModalOpen()) return true;
    if (isClickOnUIElement(event)) return true;

    // 💡 두 손가락 = 핀치줌 전용. 한 손가락 스크롤/드래그 판정보다 먼저 처리하고 여기서 끝낸다.
    if (touches.length === 2) {
        let d = dist(touches[0].x, touches[0].y, touches[1].x, touches[1].y);
        if (prevPinchDist !== null) {
            let delta = d - prevPinchDist;
            targetZoom += delta * 0.003; // 💡 감도 조정 지점 — 실기기에서 체감하며 숫자 조정
            targetZoom = constrain(targetZoom, 0.3, 1.0);
        }
        prevPinchDist = d;
        return false; // 브라우저 기본 핀치줌(페이지 확대) 차단
    }
    prevPinchDist = null;

    // 💡 캐릭터/스티커를 드래그하는 중이면 페이지 자체의 스크롤/줌 등 기본 동작만 막고,
    // 실제 위치 추적은 매 프레임 draw()가 (p5가 갱신해주는) mouseX/mouseY를 읽어서 알아서 한다.
    if (isAnyCharDraggingTouch()) return false;

    // 💡 메모장 위에서 스와이프하면 배경(세계)이 아니라 메모장 내용이 스크롤되어야 한다 —
    // 데스크톱 mouseWheel()의 currentlyHoveredMemo 처리와 같은 원리인데, 실제 터치 스와이프는
    // wheel 이벤트로 안 들어오므로 여기서 별도로 처리한다. 최대화 여부/배경 스크롤 잠금과
    // 무관하게 항상 최우선으로 적용(메모장이 최대화된 동안 유일하게 동작해야 하는 제스처).
    // 💡 이미 이 메모 위에서 스크롤이 시작된 상태면(memoScrollLockTarget), 손가락이 메모 박스를
    // 살짝 벗어나도(스와이프 특성상 흔함) 상하 1.5배 버퍼존 안이면 계속 이 메모를 스크롤한다 —
    // 버퍼존까지 벗어나야 잠금을 풀고 아래 배경 스크롤 판정으로 넘어간다.
    if (memoScrollLockTarget && memoScrollLockTarget.isClosed) memoScrollLockTarget = null;
    if (memoScrollLockTarget && !memoScrollLockTarget.containsPointVerticalBuffer(touches[0].x, touches[0].y, MEMO_SCROLL_VERTICAL_BUFFER)) {
        memoScrollLockTarget = null;
    }
    let activeScrollMemo = memoScrollLockTarget || currentlyHoveredMemo;
    if (activeScrollMemo) {
        if (!mobileTouchScrollActive) {
            let movedDist = dist(touches[0].x, touches[0].y, mobileTouchStartX, mobileTouchStartY);
            if (movedDist < MOBILE_TOUCH_TAP_THRESHOLD) return true; // 아직 탭일 수 있으니 기본 동작 유지
            mobileTouchScrollActive = true;
        }
        memoScrollLockTarget = activeScrollMemo; // 실제로 스크롤이 시작된 시점에 잠금
        let deltaYMemo = touches[0].y - lastTouchScrollY;
        // 💡 부호 반전 — "위로 스와이프"는 세계 패닝에서는 카메라를 위로 옮기지만(deltaY 그대로),
        // 문서 스크롤에서는 반대로 아래쪽 내용을 더 보여줘야(contentScrollY 증가) 자연스럽다.
        activeScrollMemo.handleWheel(-deltaYMemo);
        lastTouchScrollY = touches[0].y;
        return false;
    }

    let scrollTargetIsGallery = isMobileGalleryScrollTarget();
    if (!isMobileMainScrollTarget() && !scrollTargetIsGallery) return true;

    if (!mobileTouchScrollActive) {
        let movedDist = dist(touches[0].x, touches[0].y, mobileTouchStartX, mobileTouchStartY);
        if (movedDist < MOBILE_TOUCH_TAP_THRESHOLD) return true; // 아직 탭일 수 있으니 기본 동작 유지
        mobileTouchScrollActive = true; // 임계값을 넘은 순간부터 스와이프(스크롤)로 확정
    }

    let deltaY = touches[0].y - lastTouchScrollY;
    // 💡 GALLERY 모드는 offsetY(기존 마우스 휠 스크롤과 동일한 대상)를, MAIN 모드는 mobileScrollOffset을 갱신
    if (scrollTargetIsGallery) {
        offsetY += deltaY;
    } else {
        mobileScrollOffset += deltaY; // 손가락을 위로 밀면(deltaY<0) 사진도 위로 따라 올라가도록
    }
    // 💡 마지막 한 프레임의 델타를 그대로 속도로 쓰지 않고, 최근 움직임을 저역통과 필터로 매끈하게
    // 이어붙인다(MOBILE_SCROLL_VELOCITY_SMOOTHING) — 손을 떼는 순간 mobileScrollVelocity로 확정
    // 돼서, PC 드래그 패닝(velocityX)과 동일하게 그 속도로 미끄러지다가 감쇠한다.
    mobileScrollVelocitySample = lerp(mobileScrollVelocitySample, deltaY, MOBILE_SCROLL_VELOCITY_SMOOTHING);
    mobileScrollVelocity = constrain(mobileScrollVelocitySample, -MOBILE_SCROLL_MAX_SPEED, MOBILE_SCROLL_MAX_SPEED);
    lastTouchScrollY = touches[0].y;
    return false;
}

function touchEnded(event) {
    if (isAnyModalOpen()) return true;
    if (isClickOnUIElement(event)) return true;

    prevPinchDist = null;
    mobileTouchScrollActive = false;
    memoScrollLockTarget = null; // 💡 손을 떼면 다음 터치는 새로 판정하도록 잠금 해제
    if (pencilChar) pencilChar.handleTouchEnd();
    // 💡 캐릭터를 놓거나(release) 말풍선/버튼을 탭했을 때의 반응(부착/네비게이션 등)도 직접 호출.
    // touchStarted와 마찬가지로 브라우저 합성에 기대지 않으므로 항상 preventDefault한다.
    mouseReleased();
    return false;
}


function draw() {
    // 💡 청크를 벗어나며 쌓인 이미지 정리 작업을 프레임당 조금씩만 처리(드래그 중 버벅임 방지 —
    // drainDisposalQueue() 정의 참고). 항상 맨 위에서 한 번만 불러 어떤 조기 return과도 무관하게
    // 매 프레임 꾸준히 소진되도록 한다.
    drainDisposalQueue();

    background(window.isDarkMode ? 0 : 255);
    let currentTime = millis();
    let dt = currentTime - lastFrameTime;
    lastFrameTime = currentTime;

    targetZoom = lerp(targetZoom, 1.0, 0.08);
    zoomLevel = lerp(zoomLevel, targetZoom, 0.2);

    let hazeEl = document.getElementById('haze-overlay');
    if (hazeEl) {
        hazeEl.style.opacity = map(zoomLevel, 1.0, 0.3, 0, 0.95);
    }

    // 💡 사진이 포커스(확대)된 동안은 모달이 열려있을 때와 동일하게 취급 — 배경 드래그/자동재생
    // 스크롤, 캐릭터의 마우스 추적 등 다른 상호작용이 전부 멈춘다(닫히는 애니메이션 중엔 다시 풀림).
    // #PC 💡 메모장이 최대화된 상태도 동일하게 취급 — 메모장 밖(배경)을 드래그해도 화면이
    // 움직이지 않는다(사진 포커스 모드와 동일한 원리). 메모장 "내부" 클릭(그랩바/버튼/스크롤 등)은
    // 이 값과 무관한 별도 경로(mousePressed의 메모장 히트테스트)라 그대로 정상 동작한다.
    let isOverUI = isAnyModalOpen() || (!!focusedBox && !isClosingFocus) || memos.some(m => m.mwInstance.isMaximized);

    let oldOffsetX = offsetX;
    let oldOffsetY = offsetY;
    let oldMobileScrollOffset = mobileScrollOffset;
    let isAnyCharDragging = (pebble && pebble.isDragging) || (boxChar && boxChar.isDragging) || doodles.some(d => d.isDragging) || memos.some(m => m.mwInstance.isDragging);

    // 💡 좌클릭일 때만 배경을 드래그해서 스크롤(패닝)하도록 수정
    // — 갤러리 모드: 드래그 이동 완전 비활성화(스크롤 휠로만 이동)
    // — 사진 찍기 모드: 배경 패닝 대신 16:9 박스 자체를 드래그하므로 여기서도 비활성화
    // — 모바일(좁은 화면) MAIN 모드: 사진이 화면 폭 안에 고정이라 가로 패닝이 의미가 없고,
    //   offsetX가 커지면 캐릭터 쪽 loopWidth 랩어라운드 보정(shiftHouseWorld 등)과 어긋나서 비활성화
    if (DESKTOP_DRAG_PAN_ENABLED && !window.isGalleryMode && !window.isPhotoMode && !window.isNarrowViewport && mouseIsPressed && mouseButton === LEFT && !isOverUI && !isAnyCharDragging && abs(zoomLevel - 1.0) < 0.02) {
        if (!isDraggingSpace) {
            isDraggingSpace = true;
            dragStartX = mouseX; dragStartY = mouseY;
            preDragOffsetX = offsetX; preDragOffsetY = offsetY;
            velocityX = 0; velocityY = 0;
        }
        velocityX = constrain((preDragOffsetX + (mouseX - dragStartX) - offsetX) * 0.6, -25, 25);
        offsetX += velocityX;
    } else if (!window.isGalleryMode && !window.isPhotoMode && !window.isNarrowViewport && !isOverUI) {
        isDraggingSpace = false;
        if (window.isAutoPlaying) {
            // 💡 자동재생: 마우스 드래그 없이도 매 프레임 일정 속도로 계속 이동한다.
            // 방향(빼기)은 새 콘텐츠가 화면 오른쪽에서 들어와 왼쪽으로 흘러가며 지나가는
            // "앞으로 진행" 방향 — 아래 update() 호출부에서 커서를 화면 중앙으로 고정한 것과
            // 짝을 이뤄, 지나가는 플립북/타이핑 플립북이 중앙을 지나며 자연스럽게 애니메이션된다.
            offsetX -= AUTO_SCROLL_SPEED;
            velocityX = 0; // 수동 드래그 관성과 뒤섞이지 않도록 리셋
        } else if (abs(velocityX) > 0.05) {
            offsetX += velocityX; velocityX *= 0.93;
        }
    } else if (window.isGalleryMode && !window.isNarrowViewport && !window.isPhotoMode && !isOverUI) {
        // 💡 데스크톱 갤러리 휠 스크롤 관성 — mouseWheel()이 velocityY에 실어둔 값을 이어받아
        // PC 드래그 패닝과 동일한 느낌으로 감쇠시킨다(모바일은 mobileScrollVelocity가 담당).
        isDraggingSpace = false;
        velocityX = 0;
        if (abs(velocityY) > 0.05) {
            offsetY += velocityY; velocityY *= 0.93;
        } else {
            velocityY = 0;
        }
    } else {
        isDraggingSpace = false;
        velocityX = 0; velocityY = 0;
    }

    // 💡 모바일 세로 스크롤은 MOBILE_SCROLL_DECAY(요청으로 PC의 0.93보다 느리게 0.96 조정됨)를
    // 써서 손을 뗀 뒤 PC보다 더 오래/멀리 미끄러진다. 정지 임계값(0.05)은 PC와 동일. 터치 중일
    // 때는 touchMoved()가 직접 갱신하므로 건너뛴다.
    if (window.isNarrowViewport && !mobileTouchScrollActive) {
        // 💡 모바일 자동재생 — 데스크톱(offsetX -= AUTO_SCROLL_SPEED)과 동일한 속도로, 세로 스크롤
        // 세계를 계속 아래로(=콘텐츠가 위로 흘러가며 더 아래쪽 내용이 드러나는 방향, touchMoved()의
        // "손가락을 위로 밀면 사진도 위로" 관례와 동일한 부호) 내려간다. 데스크톱과 동일하게 MAIN
        // 모드 전용(갤러리/포커스/모달 중엔 멈춤 — isMobileMainScrollTarget()이 이미 그 조건들을 포함).
        if (window.isAutoPlaying && isMobileMainScrollTarget()) {
            mobileScrollOffset -= AUTO_SCROLL_SPEED;
            mobileScrollVelocity = 0; // 수동 스와이프 관성과 뒤섞이지 않도록 리셋
        } else if (abs(mobileScrollVelocity) > 0.05) {
            // 💡 GALLERY 모드는 offsetY가 스크롤 대상이므로 관성도 거기로 흘려줘야 한다
            if (window.isGalleryMode) { offsetY += mobileScrollVelocity; }
            else { mobileScrollOffset += mobileScrollVelocity; }
            mobileScrollVelocity *= MOBILE_SCROLL_DECAY;
        } else {
            mobileScrollVelocity = 0;
        }
    }

    let currentDeltaX = offsetX - oldOffsetX;
    let currentDeltaY = offsetY - oldOffsetY;
    let currentMobileScrollDeltaY = mobileScrollOffset - oldMobileScrollOffset;

    if (abs(currentDeltaX) > 0.001 || abs(currentDeltaY) > 0.001) {
        if (window.isGalleryMode) {
            // 💡 집은 house.update()에 매 프레임 살아있는 offsetY(currentOffsetY=offsetY)를 파라미터로
            // 넘겨받아 cy = rawY + offsetY로 계산한다 — 조약돌/박스와 동일한 "라이브 오프셋" 방식이라
            // 스크롤은 이미 그 파라미터만으로 충분히 반영된다. 여기서 rawY에 델타를 또 누적하면
            // (1) 앉아있을 때는 스크롤이 2배로 반영되고 (2) 걸어다닐 때는 마우스 커서를 쫓아가는
            // 추격 로직과 이 델타가 매 프레임 서로 밀고 당겨서 "화면 밖으로 못 나가고 커서 근처에
            // 눌러 붙는" 버그가 생겼다. house.applyDrag2D는 더 이상 호출하지 않는다.
            //
            // 편지(letterChar)는 반대로 이런 라이브 오프셋 파라미터가 아예 없이 worldX/Y를 느린
            // lerp로만 갱신하므로(집을 향해 천천히 쫓아가는 방식), 이 델타 보정이 없으면 스크롤 중
            // 뒤처져 보인다 — 편지는 그대로 유지한다.
            if (typeof letterChar.applyDrag2D === 'function') {
                letterChar.applyDrag2D(currentDeltaX, currentDeltaY);
            }
        } else if (!window.isNarrowViewport) {
            if (abs(currentDeltaX) > 0.001) {
                house.applyDrag(currentDeltaX);
                // 💡 메인 모드일 때 편지도 X축 드래그 적용
                if (typeof letterChar.applyDrag2D === 'function') {
                    letterChar.applyDrag2D(currentDeltaX, 0);
                }
            }
        }
    }

    // 💡 모바일 MAIN 모드: 편지(letterChar)는 house.update()와 달리 라이브 offset 파라미터가 없이
    // worldX/Y를 느린 lerp로만 갱신하므로(집을 향해 천천히 쫓아가는 방식, 위 갤러리 분기 주석
    // 참고), 세로 스크롤(터치 드래그+관성 둘 다 포함)로 생긴 변화량을 applyDrag2D로 직접
    // 누적해줘야 스크롤 중 뒤처져 보이지 않는다. 집(house)은 이제 갤러리와 동일하게 매 프레임
    // 살아있는 offsetY(currentOffsetY, house.update() 호출부 참고)를 그대로 받으므로 여기서
    // applyDrag2D를 부르지 않는다(불렀다면 스크롤이 이중으로 반영됨).
    if (window.isNarrowViewport && !window.isGalleryMode && abs(currentMobileScrollDeltaY) > 0.001) {
        if (typeof letterChar.applyDrag2D === 'function') {
            letterChar.applyDrag2D(0, currentMobileScrollDeltaY);
        }
    }

    let zoomedMouseX = (mouseX - width / 2) / zoomLevel + width / 2;
    let zoomedMouseY = (mouseY - height / 2) / zoomLevel + height / 2;

    let allObstacles = [];
    let renderQueue = [];

    let camWorldX = -offsetX + width / 2;
    // 💡 모바일(좁은 화면)에서는 가로(offsetX) 대신 mobileScrollOffset(세로 휠 스크롤)로 청크를 스트리밍한다
    let mobileCamPos = -mobileScrollOffset + height / 2;
    let currentChunk = window.isNarrowViewport ? floor(mobileCamPos / chunkWidth) : floor(camWorldX / chunkWidth);

    let shiftHouseWorld = 0;
    let shiftPebbleWorld = 0;
    let shiftBoxWorld = 0;
    let shiftPencilWorld = 0;
    let shiftDoodleWorld = new Array(doodles.length).fill(0);
    let shiftBusinessCardWorld = 0;
    let shiftLiquidTextWorld = new Array(liquidTexts.length).fill(0);
    // 💡 모바일 세로 스크롤용 — 위 4개(가로)와 동일한 원통형 위상 보정을 세로축에 대칭 적용
    let shiftHouseWorldVertical = 0;
    let shiftPebbleWorldVertical = 0;
    let shiftBoxWorldVertical = 0;
    let shiftPencilWorldVertical = 0;
    let shiftBusinessCardWorldVertical = 0;
    let shiftDoodleWorldVertical = new Array(doodles.length).fill(0);
    let shiftLiquidTextWorldVertical = new Array(liquidTexts.length).fill(0);

    if (!window.isGalleryMode) {
        boxes = [];
        flipbooks = [];
        typingFlipbooks = [];
        memos = [];

        let activeChunks = {};
        for (let i = currentChunk - 2; i <= currentChunk + 2; i++) {
            generateChunk(i);
            activeChunks[i] = true;

            if (chunkMemory[i]) {
                for(let item of chunkMemory[i]) {
                    if (item.renderKind === 'image') boxes.push(item);
                    else if (item.renderKind === 'flipbook') flipbooks.push(item);
                    else if (item.renderKind === 'typingFlipbook') typingFlipbooks.push(item);
                    else if (item.renderKind === 'memo') memos.push(item);
                }
            }
        }

        for (let chunkKey in chunkMemory) {
            if (!activeChunks[parseInt(chunkKey)]) delete chunkMemory[parseInt(chunkKey)];
        }

        // 💡 메모리 최적화 §1 — 이미지 캐시(globalTextureCache) 축출. 메타데이터(chunkMemory) 창은
        // 위에서 ±2로 좁게 유지하지만, 이미지는 그보다 넓은 창(데스크탑 ±4, 모바일 ±2)까지 남겨둔다
        // — 경계 근처를 오가며 스크롤할 때 방금 지운 이미지를 곧바로 다시 내려받으며 깜빡이는
        // 현상을 막기 위함. 이 넓은 창마저 완전히 벗어난 청크의 이미지 경로만 실제로 지운다.
        // 💡 실측 결과(Chrome 작업관리자 GPU 메모리 — 진입/1분/3분 계속 증가, 청크를 벗어나도
        // 전혀 안 줄어듦) delete만으로는 부족한 것으로 확인되어, disposeCachedImage()로 명시적
        // 해제를 추가했다(위 loadImageCached() 옆 정의 참고).
        let imageCacheWindowRadius = window.isNarrowViewport ? 2 : 4;
        for (let ck in chunkImagePaths) {
            let idx = parseInt(ck);
            if (Math.abs(idx - currentChunk) > imageCacheWindowRadius) {
                for (let p of chunkImagePaths[idx]) {
                    if (globalTextureCache[p]) {
                        if (!isTexturePathStillNeeded(p, idx)) queueDisposeCachedImage(globalTextureCache[p]);
                        delete globalTextureCache[p];
                    }
                }
                delete chunkImagePaths[idx];
            }
        }

        for (let b of boxes) {
            if (window.isNarrowViewport) {
                // 💡 모바일: 가로 위치는 화면 폭 안에 고정, 세로 위치만 스크롤에 따라 이동
                b.x = b.rawX;
                b.y = (height / 2) + (b.scrollAxisPos - mobileCamPos) * b.scrollFactor;
            } else {
                b.x = (width / 2) + (b.rawX - camWorldX) * b.scrollFactor;
            }
            b.cx = b.x + b.w / 2; b.cy = b.y + b.h / 2;
            // 💡 drawing(도면) 타입은 장애물로 등록하지 않는다 — 캐릭터가 위를 밟고 지나갈 수 있도록.
            // 타이핑 플립북과 동일한 처리(getRenderItems/클릭 판정은 boxes 배열을 그대로 쓰므로
            // 시각적 표시나 캡션/클릭 동작에는 영향 없음).
            if (b.type !== 'drawing') allObstacles.push(b);
        }

        // 💡 명함도 사진 박스처럼 캐릭터가 피해 다니는 장애물로 등록한다. cx/cy는 아직 이번 프레임의
        // update()가 돌기 전이라 "직전 프레임" 값이지만(pebbleAsObstacle과 동일한 관례), 위치가
        // 거의 안 움직이는 정적 소품이라 체감상 문제 없다.
        if (businessCard) {
            let cardBox = businessCard.getCollisionBox();
            cardBox.id = 'businessCard';
            allObstacles.push(cardBox);
        }

        // 💡 자동재생 중에는 실제 마우스 위치와 무관하게 화면 중앙을 "커서"로 취급한다 —
        // 콘텐츠가 화면을 가로질러 흐르는 동안 항상 같은 지점(중앙)을 지나며 자연스럽게
        // 진행도가 채워지도록 하기 위함(실제 마우스가 구석에 가만히 있으면 자동재생 중에도
        // 플립북/타이핑 플립북이 전혀 진행되지 않거나 어색하게 멈춰있게 된다).
        let flipbookScrubX = window.isAutoPlaying ? (width / 2) : zoomedMouseX;

        for (let fbItem of flipbooks) {
            let drawX, drawY;
            if (window.isNarrowViewport) {
                // 💡 모바일: 가로는 화면 폭 안에 고정, 세로 스크롤 위치가 화면 1/2선을 지나는 정도로 프레임이 넘어간다
                drawX = fbItem.rawX;
                drawY = (height / 2) + (fbItem.scrollAxisPos - mobileCamPos) * fbItem.scrollFactor;
            } else {
                drawX = (width / 2) + (fbItem.rawX - camWorldX) * fbItem.scrollFactor;
                // 💡 fbItem.fbInstance.y는 생성자에 항상 고정값(100)으로 넘긴 값이라 모든 플립북이
                // 같은 높이에 나오던 원인이었다 — generateChunk()에서 아이템별로 이미 랜덤하게
                // 뽑아둔 fbItem.y(이미지가 b.y를 쓰는 것과 동일한 필드)를 대신 써야 한다.
                drawY = fbItem.y;
            }

            // 💡 플립북 확대(포커스) — 사진 포커스와 동일한 원리를 PC/모바일 공통으로 쓴다. 크기는
            // 별도 필드가 아니라 fbInstance.scale 자체를 lerp로 조작한다. getRenderItems()(실제
            // 그리기)/getCollisionBox()가 전부 이 scale 하나를 참조하므로 시각 크기와 판정 크기가
            // 항상 일치한다.
            let isFocusedFbNow = (fbItem === focusedBox && focusedKind === 'flipbook');
            if (isFocusedFbNow) {
                if (fbItem._focusNaturalScale === undefined) fbItem._focusNaturalScale = fbItem.fbInstance.scale;
                let img0 = fbItem.fbInstance.frames[0];
                let targetScale = fbItem._focusNaturalScale;
                let targetCx = drawX, targetCy = drawY;
                if (!isClosingFocus && img0) {
                    let aspect = img0.width / img0.height;
                    // #모바일 💡 사진 포커스(맥스 W/H 비율)와 동일하게, 화면 자체가 작은 모바일에서는
                    // 더 큰 비율을 차지하도록 한다.
                    let maxW = width * (window.isNarrowViewport ? 0.92 : 0.6);
                    let maxH = height * (window.isNarrowViewport ? 0.78 : 0.6);
                    let targetW = maxW, targetH = maxW / aspect;
                    if (targetH > maxH) { targetH = maxH; targetW = maxH * aspect; }
                    targetScale = targetW / img0.width;
                    targetCx = width / 2; targetCy = height * 0.44;
                }
                fbItem.fbInstance.scale = lerp(fbItem.fbInstance.scale, targetScale, 0.18);
                fbItem._focusCx = lerp(fbItem._focusCx ?? drawX, targetCx, 0.18);
                fbItem._focusCy = lerp(fbItem._focusCy ?? drawY, targetCy, 0.18);

                if (isClosingFocus &&
                    abs(fbItem.fbInstance.scale - fbItem._focusNaturalScale) < 0.01 &&
                    abs(fbItem._focusCx - drawX) < 1 && abs(fbItem._focusCy - drawY) < 1) {
                    fbItem.fbInstance.scale = fbItem._focusNaturalScale;
                    delete fbItem._focusNaturalScale; delete fbItem._focusCx; delete fbItem._focusCy;
                    delete fbItem._focusOriginCx; delete fbItem._focusOriginCy; delete fbItem._focusScrubAnchorX;
                    delete fbItem._focusCloseBtnHit; delete fbItem._focusMoreBtnHit;
                    focusedBox = null;
                    focusedKind = null;
                    isClosingFocus = false;
                    isFocusedFbNow = false;
                }
            }

            // 💡 프레임 넘김 규칙(요청 반영):
            //  - 평소(포커스 아님): 기존대로 커서 X(PC) / 스크롤 통과 위치(모바일)로 넘어간다.
            //  - 포커스 중: 포커스를 연 시점의 커서 X(_focusScrubAnchorX)가 첫 프레임이고, 거기서
            //    오른쪽으로 움직일수록 다음 프레임으로 넘어간다. 모바일도 포커스 중엔 세로 스크롤이
            //    멈춰있으므로 동일하게 가로(터치 X) 기준으로 넘긴다.
            //  - 돋보기로 확대 중: 그 프레임에 고정한다(좌우로 움직여도 안 바뀜) — 확대해서 자세히
            //    들여다보는 중에 프레임이 바뀌면 곤란하므로.
            let isMagnifyingNow = isFocusedFbNow && photoMagnify.level > 1.001;
            if (!isMagnifyingNow) {
                if (isFocusedFbNow) {
                    fbItem.fbInstance.updateFromAnchor(flipbookScrubX, fbItem._focusScrubAnchorX ?? drawX);
                } else if (window.isNarrowViewport) {
                    fbItem.fbInstance.updateByScrollY(drawY);
                } else {
                    fbItem.fbInstance.update(flipbookScrubX, drawX);
                }
            }

            fbItem._lastDrawX = drawX;
            fbItem._lastDrawY = drawY;
            // 💡 장애물 등록은 항상 자연 위치(drawX/drawY) 기준 — 포커스 중 확대된 화면상 위치가
            // 아니라, 월드 속 원래 자리를 기준으로 캐릭터가 피해 다니게 한다(포커스 중엔 배경 조작
            // 자체가 멈춰있어 원래 자리도 화면 근처에 그대로 있다).
            let fbBox = fbItem.fbInstance.getCollisionBox(drawX, drawY);
            if (fbBox) { fbBox.id = fbItem.id; allObstacles.push(fbBox); }
        }

        // 💡 타이핑 플립북 — 위치/진행도 계산은 Flipbook 루프와 동일하지만, 충돌 박스는
        // allObstacles에 등록하지 않는다(캐릭터가 글자 위를 그냥 밟고 지나갈 수 있도록) —
        // 클릭 판정(mouseReleased)은 이 배열과 무관하게 tfInstance.getCollisionBox()를
        // 직접 다시 불러서 처리하므로 여기서 빼도 클릭 자체는 그대로 동작한다.
        for (let tfItem of typingFlipbooks) {
            let drawX, drawY;
            if (window.isNarrowViewport) {
                drawX = tfItem.rawX;
                drawY = (height / 2) + (tfItem.scrollAxisPos - mobileCamPos) * tfItem.scrollFactor;
                tfItem.tfInstance.updateByScrollY(drawY);
            } else {
                drawX = (width / 2) + (tfItem.rawX - camWorldX) * tfItem.scrollFactor;
                // 💡 tfItem.tfInstance.y는 생성자에 항상 고정값(100)으로 넘긴 값이라 모든 항목이
                // 같은 높이에 나오던 원인이었다 — generateChunk()에서 아이템별로 이미 랜덤하게
                // 뽑아둔 tfItem.y(이미지가 b.y를 쓰는 것과 동일한 필드)를 대신 써야 한다.
                drawY = tfItem.y;
                tfItem.tfInstance.update(flipbookScrubX, drawX);
            }
            tfItem._lastDrawX = drawX;
            tfItem._lastDrawY = drawY;
        }

        // 💡 메모장 — 위치 계산은 플립북 루프와 동일한 패턴. 그랩바 드래그/스프링/최대화/호버/
        // 스크롤은 전부 MemoWidget.update() 내부에서 처리하므로 여기서는 drawX/drawY만 넘긴다.
        // 사진 박스처럼 충돌 박스도 등록해서 집 캐릭터가 피해 다니게 한다.
        currentlyHoveredMemo = null; // 매 프레임 다시 판정 — 마우스가 벗어나면 자연히 풀림
        for (let mItem of memos) {
            let drawX, drawY;
            if (window.isNarrowViewport) {
                drawX = mItem.rawX;
                drawY = (height / 2) + (mItem.scrollAxisPos - mobileCamPos) * mItem.scrollFactor;
            } else {
                drawX = (width / 2) + (mItem.rawX - camWorldX) * mItem.scrollFactor;
                drawY = mItem.y;
            }
            mItem._lastDrawX = drawX;
            mItem._lastDrawY = drawY;
            mItem.mwInstance.update(drawX, drawY, zoomedMouseX, zoomedMouseY);

            if (!mItem.mwInstance.isClosed) {
                let mwBox = mItem.mwInstance.getCollisionBox();
                mwBox.id = mItem.id;
                allObstacles.push(mwBox);
            }

            if (!mItem.mwInstance.isDragging && mItem.mwInstance.containsPoint(zoomedMouseX, zoomedMouseY)) {
                currentlyHoveredMemo = mItem.mwInstance;
            }
        }

        // 💡 house/letterChar는 applyDrag(2D)로 rawX를 카메라 델타와 함께 직접 누적하는 스킴이라(조약돌/
        // 박스처럼 rawX가 고정된 채 매 프레임 살아있는 offset을 더하는 게 아님), 원통 위상 보정이
        // 필요 없다 — 세로축(shiftHouseWorldVertical)과 동일한 이유로, 갤러리 모드가 이미 보정 없이
        // (항상 0) 잘 동작하는 것과 같다. 위상 보정을 두면 위상 경계에서 화면 밖으로 나간 뒤 다시 안
        // 돌아오는 등의 부작용이 생길 수 있어 제거한다.
        shiftHouseWorld = 0;
        shiftPebbleWorld = Math.round((camWorldX - pebble.rawX) / loopWidth) * loopWidth;
        shiftBoxWorld = Math.round((camWorldX - boxChar.rawX) / loopWidth) * loopWidth;
        shiftPencilWorld = Math.round((camWorldX - pencilChar.rawX) / loopWidth) * loopWidth;
        shiftDoodleWorld = doodles.map(d => Math.round((camWorldX - d.rawX) / loopWidth) * loopWidth);
        shiftLiquidTextWorld = liquidTexts.map(t => Math.round((camWorldX - t.rawX) / loopWidth) * loopWidth);
        shiftBusinessCardWorld = businessCard ? Math.round((camWorldX - businessCard.rawX) / loopWidth) * loopWidth : 0;

        // 💡 모바일: 위 가로 위상 보정과 동일한 방식을 세로축에 적용.
        // house는 offsetY 파라미터를 항상 0으로 받기 때문에(applyDrag2D로 rawY에 직접 누적하는 방식)
        // house.cy가 이미 house.rawY와 같아서 데스크탑처럼 되돌려 계산할 필요가 없다.
        if (window.isNarrowViewport) {
            // 💡 house/letterChar는 조약돌/박스와 근본적으로 다른 스킴이다 — rawY가 고정된 채 매 프레임
            // "살아있는" offset을 더하는 게 아니라, applyDrag2D로 스크롤 델타를 rawY에 직접 누적한다.
            // 즉 house.rawY는 이미 카메라(mobileScrollOffset)와 함께 움직이므로 원통 위상 보정이 필요
            // 없다 — 갤러리 모드가 애초에 이 보정 없이(항상 0) 문제없이 동작하는 것과 정확히 같은 이유.
            // 위상 보정을 두면 오히려 (a) 히스테리시스 경계에서 화면 밖으로 나간 뒤 다시 안 돌아오고,
            // (b) house.rawY가 카메라와 같은 속도로 움직여서 위상이 조약돌/박스보다 2배 빠르게 드리프트해
            // 예상보다 훨씬 자주 튀는 등 부작용만 생겼다. 갤러리와 동일하게 항상 0으로 둔다.
            shiftHouseWorldVertical = 0;
            shiftPebbleWorldVertical = Math.round((mobileCamPos - pebble.rawY) / loopHeight) * loopHeight;
            shiftBoxWorldVertical = Math.round((mobileCamPos - boxChar.rawY) / loopHeight) * loopHeight;
            shiftPencilWorldVertical = Math.round((mobileCamPos - pencilChar.rawY) / loopHeight) * loopHeight;
            shiftDoodleWorldVertical = doodles.map(d => Math.round((mobileCamPos - d.rawY) / loopHeight) * loopHeight);
            shiftLiquidTextWorldVertical = liquidTexts.map(t => Math.round((mobileCamPos - t.rawY) / loopHeight) * loopHeight);
            shiftBusinessCardWorldVertical = businessCard ? Math.round((mobileCamPos - businessCard.rawY) / loopHeight) * loopHeight : 0;
        }

    } else {
        // 💡 GALLERY 모드도 MAIN 모드와 동일한 클릭-포커스(확대) 경험을 쓴다 — 예전엔 호버 시
        // 사진 자체가 커지고(scale) 클릭하면 별도의 openImageModal() 모달이 떴었는데, 이제
        // 호버는 흰색 반투명 오버레이만으로 가볍게 표시하고, 실제 확대/이동/닫기/다른 사진으로
        // 전환/길게 눌러 돋보기 확대하는 동작은 전부 MAIN 모드의 포커스 시스템을 그대로 재사용한다
        // (openFocusOn/resetCurrentFocusInstantly/isClickInsideFocusedItem/photoMagnify 등 —
        // 전부 어느 배열(boxes/galleryItems)에서 왔는지 신경 쓰지 않는 범용 코드다).
        for (let b of galleryItems) {
            b.x = (width / 2) + b.rawX + offsetX;
            b.y = (height / 2) + b.rawY + offsetY;
            b.cx = b.x + b.w / 2;
            b.cy = b.y + b.h / 2;

            allObstacles.push(b);

            // 💡 갤러리 타일 밀어내기 — 조약돌/박스/연필이 타일 위로 오면 그 타일이 옆으로
            // 밀려난다(포커스 밀림과는 별개로 항상 켜져있는 반발력). 여럿이 겹쳐 있으면 각각의
            // 반발을 합산 — lerp로 부드럽게 따라간다.
            let targetCharPushX = 0, targetCharPushY = 0;
            for (let c of [pebble, boxChar, pencilChar]) {
                let ddx = b.cx - c.cx, ddy = b.cy - c.cy;
                let dd = Math.sqrt(ddx * ddx + ddy * ddy);
                if (dd > 0.001 && dd < GALLERY_CHAR_PUSH_RADIUS) {
                    let amt = map(dd, 0, GALLERY_CHAR_PUSH_RADIUS, GALLERY_CHAR_PUSH_MAX, 0);
                    targetCharPushX += (ddx / dd) * amt;
                    targetCharPushY += (ddy / dd) * amt;
                }
            }
            b._charPushX = lerp(b._charPushX || 0, targetCharPushX, 0.15);
            b._charPushY = lerp(b._charPushY || 0, targetCharPushY, 0.15);

            let isFocused = (b === focusedBox);
            let hoverX = b.x + b._charPushX, hoverY = b.y + b._charPushY;
            let isHovered = !focusedBox && (zoomedMouseX >= hoverX && zoomedMouseX <= hoverX + b.w &&
                             zoomedMouseY >= hoverY && zoomedMouseY <= hoverY + b.h);
            b._hoverAlpha = lerp(b._hoverAlpha || 0, isHovered ? 1 : 0, 0.15);

            renderQueue.push({
                y: isFocused ? 50000000 : b.y + b.h / 2,
                render: () => {
                    push(); noStroke(); rectMode(CORNER);
                    let drawX = b.x, drawY = b.y, drawW = b.w, drawH = b.h;
                    if (isFocused) {
                        // 💡 boxes(MAIN 모드 사진)의 포커스 렌더와 완전히 동일한 방식 — _focusW/H/Cx/Cy는
                        // draw() 상단의 공용 포커스 애니메이션 블록(focusItemsArray 참고)이 채워준다.
                        drawW = b._focusW; drawH = b._focusH;
                        drawX = b._focusCx - drawW / 2;
                        drawY = b._focusCy - drawH / 2;
                    } else {
                        // 💡 이웃 사진 밀림(포커스된 사진이 있을 때만) + 드래그 가능 오브젝트 밀어내기
                        // (항상 켜져있음)를 함께 더한다.
                        drawX = b.x + (b._focusPushX || 0) + b._charPushX;
                        drawY = b.y + (b._focusPushY || 0) + b._charPushY;
                    }

                    let displayImg = isFocused ? getFocusedDisplayImage(b) : getDisplayImage(b);
                    if (displayImg && displayImg.width > 1) {
                        if (isFocused && photoMagnify.level > 1.001) {
                            // 💡 사진 돋보기(길게-누름 확대) — boxes 렌더 루프와 동일한 로직.
                            let lvl = photoMagnify.level;
                            let sw = displayImg.width / lvl;
                            let sh = displayImg.height / lvl;
                            let sx = constrain(photoMagnify.u * displayImg.width - sw / 2, 0, displayImg.width - sw);
                            let sy = constrain(photoMagnify.v * displayImg.height - sh / 2, 0, displayImg.height - sh);
                            image(displayImg, drawX, drawY, drawW, drawH, sx, sy, sw, sh);
                            drawPhotoMagnifyMinimap(displayImg, drawX, drawY);
                        } else {
                            image(displayImg, drawX, drawY, drawW, drawH);
                        }
                    } else {
                        // 💡 texts.json처럼 이미지가 없는 카드는 빈 테두리만 그려 자리를 표시한다.
                        stroke(220); strokeWeight(1); noFill();
                        rect(drawX, drawY, drawW, drawH);
                    }

                    if (!isFocused) {
                        // 💡 호버는 확대(scale) 대신 흰색 반투명 오버레이 하나로만 표현한다 — 실제
                        // 확대는 클릭했을 때(아래 isFocused 분기)만 일어난다.
                        if (b._hoverAlpha > 0.01) {
                            noStroke(); fill(255, 255, 255, b._hoverAlpha * 140);
                            rect(drawX, drawY, drawW, drawH);
                        }
                        let captionText = getLocalizedText(b.caption);
                        if (isHovered && captionText.trim() !== "") {
                            fill(window.isDarkMode ? 235 : 51); noStroke(); textSize(13); textAlign(RIGHT, TOP);
                            text(captionText, drawX + drawW, drawY + drawH + 8);
                        }
                    }
                    pop();

                    // 💡 X버튼/긴 캡션/More버튼 — MAIN 모드와 완전히 동일한 공용 UI.
                    if (isFocused && !isClosingFocus) {
                        drawFocusedPhotoUI(b, drawX, drawY, drawW, drawH);
                    }
                }
            });
        }
    }

    // 💡 사진 포커스(확대) 애니메이션 — 메모장 최대화와 동일한 원리(속도 없는 lerp로 목표
    // 위치/크기에 서서히 수렴, 오버슈트 없음). 클릭한 사진 하나(focusedBox)는 화면 중앙으로
    // 커지고, 나머지 사진들은 그 사진의 "원래 있던 자리"(_focusOriginCx, 클릭 시점에 한 번만
    // 저장)를 기준으로 좌우로 밀려난다 — 가까이 있던 사진일수록 더 많이 밀린다.
    // isClosingFocus는 X버튼을 눌러 닫는 중(자연 위치/크기로 되돌아가는 애니메이션 중)임을
    // 뜻하며, 다 돌아오면 이 블록이 스스로 focusedBox를 null로 정리한다.
    // 💡 MAIN 모드는 boxes(사진), GALLERY 모드는 galleryItems를 대상으로 동일한 포커스
    // 애니메이션을 재사용한다 — 두 모드 다 같은 사용자 경험(클릭 시 중앙으로 확대 + 이웃이
    // 밀려남 + X/More UI + 배경 클릭으로 닫기 + 다른 사진 클릭으로 전환)을 제공한다.
    // 💡 위 if(!isGalleryMode)/else 블록이 이미 끝난 뒤(양쪽 모드 다 이번 프레임 위치 갱신이
    // 끝난 뒤)에 실행되도록 이 블록 전체를 여기로 옮겼다 — 예전엔 if 분기 안쪽에 있어서 GALLERY
    // 모드에서는 이 애니메이션 자체가(그리고 아래 photoMagnify 로직도) 전혀 실행되지 않았다.
    let focusItemsArray = window.isGalleryMode ? galleryItems : boxes;
    if (focusedBox) {
        let originCx = focusedBox._focusOriginCx;
        let originCy = focusedBox._focusOriginCy;
        for (let b of focusItemsArray) {
            if (b === focusedBox) {
                // #모바일 💡 데스크톱과 같은 비율(0.6)을 쓰면 화면 자체가 작은 모바일에서는 확대된
                // 사진이 절대 크기로 너무 작아 보인다 — 모바일에서는 화면 폭/높이에서 더 큰 비율을
                // 차지하도록 키운다(실기기 피드백 반영).
                let maxW = width * (window.isNarrowViewport ? 0.92 : 0.6);
                let maxH = height * (window.isNarrowViewport ? 0.78 : 0.6);
                // 💡 mainDisplayScale이 큰 도면(drawing) 등은 평소(자연 상태) 화면에서 이미 이
                // 기본 비율보다 크게 표시된다 — 그 상태로 "확대(포커스)"하면 오히려 작아져서,
                // 실제로는 더 선명한 원본을 쓰는데도 체감상 "화질이 나빠짐"처럼 보였다. 최소한
                // 자연 크기보다는 커지도록 하한을 두되, 화면을 벗어나지 않게 다시 상한을 씌운다.
                maxW = constrain(max(maxW, b.w), 0, width * 0.96);
                maxH = constrain(max(maxH, b.h), 0, height * 0.92);
                let aspect = b.w / b.h;
                let targetW = maxW, targetH = maxW / aspect;
                if (targetH > maxH) { targetH = maxH; targetW = maxH * aspect; }
                let targetCx = width / 2;
                let targetCy = height * 0.44;
                if (isClosingFocus) {
                    targetW = b.w; targetH = b.h;
                    targetCx = b.x + b.w / 2; targetCy = b.y + b.h / 2;
                }
                b._focusW = lerp(b._focusW, targetW, 0.18);
                b._focusH = lerp(b._focusH, targetH, 0.18);
                b._focusCx = lerp(b._focusCx, targetCx, 0.18);
                b._focusCy = lerp(b._focusCy, targetCy, 0.18);

                if (isClosingFocus &&
                    abs(b._focusW - b.w) < 1 && abs(b._focusH - b.h) < 1 &&
                    abs(b._focusCx - targetCx) < 1 && abs(b._focusCy - targetCy) < 1) {
                    delete b._focusW; delete b._focusH; delete b._focusCx; delete b._focusCy;
                    delete b._focusOriginCx; delete b._focusOriginCy; delete b._focusCloseBtnHit; delete b._focusMoreBtnHit;
                    focusedBox = null;
                    focusedKind = null;
                    isClosingFocus = false;
                }
            } else if (window.isNarrowViewport) {
                // #모바일 💡 세로 스크롤 레이아웃이라 이웃 사진은 가로(PC)가 아니라 세로로 밀려나야
                // 자연스럽다 — originCy(포커스 시작 시점의 세로 중심) 기준으로 위/아래를 판단한다.
                let dy = (b.y + b.h / 2) - originCy;
                let dir = dy < 0 ? -1 : 1;
                let closeness = constrain(map(abs(dy), 0, 700, 1, 0.1), 0.1, 1);
                let targetPush = isClosingFocus ? 0 : dir * FOCUS_PUSH_MAX_DISTANCE * closeness;
                b._focusPushY = lerp(b._focusPushY || 0, targetPush, 0.15);
            } else {
                let dx = (b.x + b.w / 2) - originCx;
                let dir = dx < 0 ? -1 : 1;
                let closeness = constrain(map(abs(dx), 0, 700, 1, 0.1), 0.1, 1);
                let targetPush = isClosingFocus ? 0 : dir * FOCUS_PUSH_MAX_DISTANCE * closeness;
                b._focusPushX = lerp(b._focusPushX || 0, targetPush, 0.15);
            }
        }
    } else {
        // 💡 닫힘 애니메이션이 끝난 뒤에도 밀림 편차가 완전히 0이 아닐 수 있어(위 delete는
        // focusedBox 항목 자체의 필드만 지움), 나머지 사진들의 잔여 편차를 마저 정리한다.
        for (let b of focusItemsArray) {
            if (b._focusPushX) b._focusPushX = lerp(b._focusPushX, 0, 0.15);
            if (b._focusPushY) b._focusPushY = lerp(b._focusPushY, 0, 0.15);
        }
    }

    // 💡 명함(businessCard)은 boxes/galleryItems 배열의 멤버가 아니라서 위 루프의 대상이 아니다
    // — 포커스됐을 때 커지는 애니메이션만 여기서 별도로 처리한다(이웃을 밀어내는 동작은 boxes/
    // galleryItems 루프의 "else(포커스 안 된 항목)" 분기가 이미 담당 — originCx만 명함의
    // _focusOriginCx를 그대로 참조하면 되므로 그쪽엔 손댈 필요가 없다).
    if (businessCard && focusedBox === businessCard) {
        let b = businessCard;
        // #모바일 💡 사진 포커스와 동일한 이유로 모바일에서 더 크게(위 boxes/galleryItems 루프 참고).
        let maxW = width * (window.isNarrowViewport ? 0.92 : 0.6);
        let maxH = height * (window.isNarrowViewport ? 0.78 : 0.6);
        let aspect = b.w / b.h;
        let targetW = maxW, targetH = maxW / aspect;
        if (targetH > maxH) { targetH = maxH; targetW = maxH * aspect; }
        let targetCx = width / 2;
        let targetCy = height * 0.44;
        if (isClosingFocus) {
            targetW = b.w; targetH = b.h;
            targetCx = b.cx; targetCy = b.cy; // 💡 명함은 x/y 코너가 아니라 cx/cy 중심 좌표를 씀
        }
        b._focusW = lerp(b._focusW, targetW, 0.18);
        b._focusH = lerp(b._focusH, targetH, 0.18);
        b._focusCx = lerp(b._focusCx, targetCx, 0.18);
        b._focusCy = lerp(b._focusCy, targetCy, 0.18);

        if (isClosingFocus &&
            abs(b._focusW - b.w) < 1 && abs(b._focusH - b.h) < 1 &&
            abs(b._focusCx - targetCx) < 1 && abs(b._focusCy - targetCy) < 1) {
            delete b._focusW; delete b._focusH; delete b._focusCx; delete b._focusCy;
            delete b._focusOriginCx; delete b._focusOriginCy; delete b._focusCloseBtnHit; delete b._focusMoreBtnHit;
            focusedBox = null;
            focusedKind = null;
            isClosingFocus = false;
        }
    }

    // 💡 플립북은 포커스 중에도 좌우로 움직여 프레임을 넘기는 동작이 있어서, "넘기려고 누른 채
    // 옆으로 끄는 것"이 길게-누름으로 오인되면 안 된다 — 누르기 시작한 지점에서 이만큼 벗어나면
    // 이번 누름의 길게-누름 판정은 취소한다(일반 사진은 넘김 동작이 없으므로 기존 그대로 둔다).
    if (focusedKind === 'flipbook' && !photoMagnify.triggered && photoMagnify.pressStartTime > 0) {
        const FLIPBOOK_MAGNIFY_CANCEL_DIST = 12;
        let curFx = (mouseX - width / 2) / zoomLevel + width / 2;
        let curFy = (mouseY - height / 2) / zoomLevel + height / 2;
        if (dist(curFx, curFy, photoMagnify.pressX, photoMagnify.pressY) > FLIPBOOK_MAGNIFY_CANCEL_DIST) {
            photoMagnify.pressStartTime = 0;
        }
    }

    // 💡 포커스된 사진 위를 길게 누르고 있으면(짧은 클릭이 아니라) 그 지점을 중심으로 사진
    // 자체를 돋보기처럼 확대하고, 누른 채 움직이면 확대된 화면을 드래그(패닝)하며, 손을
    // 떼면 원래 크기로 되돌아온다 — 일반 사진과 플립북 둘 다 지원한다(요청 반영).
    if (focusedBox && isMagnifiableFocusKind() && !isClosingFocus && mouseIsPressed &&
        !photoMagnify.triggered && photoMagnify.pressStartTime > 0 &&
        millis() - photoMagnify.pressStartTime > PHOTO_MAGNIFY_LONG_PRESS_MS) {
        photoMagnify.triggered = true;
        photoMagnify.active = true;
        let box = getFocusedItemVisualBox();
        if (box && box.w > 0 && box.h > 0) {
            photoMagnify.u = constrain((photoMagnify.pressX - box.x) / box.w, 0, 1);
            photoMagnify.v = constrain((photoMagnify.pressY - box.y) / box.h, 0, 1);
        }
        photoMagnify.lastMouseX = mouseX;
        photoMagnify.lastMouseY = mouseY;
    }
    if (photoMagnify.active) {
        if (mouseIsPressed && focusedBox && isMagnifiableFocusKind() && !isClosingFocus) {
            let box = getFocusedItemVisualBox();
            if (box && box.w > 0 && box.h > 0 && photoMagnify.level > 1.001) {
                // 💡 화면 이동량을 canvas 자체 zoomLevel과 확대 배율로 나눠 사진 로컬(0~1)
                // 비율로 환산한다 — 드래그하면 그만큼 확대 중심(u/v)이 반대로 움직여
                // "손 밑의 이미지가 손을 따라온다"는 느낌을 준다.
                let dx = (mouseX - photoMagnify.lastMouseX) * PHOTO_MAGNIFY_PAN_SENSITIVITY;
                let dy = (mouseY - photoMagnify.lastMouseY) * PHOTO_MAGNIFY_PAN_SENSITIVITY;
                photoMagnify.u = constrain(photoMagnify.u - (dx / zoomLevel) / (box.w * photoMagnify.level), 0, 1);
                photoMagnify.v = constrain(photoMagnify.v - (dy / zoomLevel) / (box.h * photoMagnify.level), 0, 1);
            }
            photoMagnify.lastMouseX = mouseX;
            photoMagnify.lastMouseY = mouseY;
        } else {
            // 💡 mouseReleased가 이미 정리하지만, 창 밖으로 마우스가 나가 릴리즈 이벤트를
            // 놓치는 등의 예외 상황을 대비한 안전망.
            photoMagnify.active = false;
            photoMagnify.triggered = false;
            photoMagnify.pressStartTime = 0;
        }
    }
    photoMagnify.level = lerp(photoMagnify.level, photoMagnify.active ? PHOTO_MAGNIFY_LEVEL : 1.0, 0.2);
    if (!photoMagnify.active && photoMagnify.level < 1.001) photoMagnify.level = 1.0;

    // 💡 house.cx/houseY는 원통좌표 위상 보정(shiftHouseWorld/Vertical) 전의 "로컬" 값이라, 실제
    // 화면상 위치와 다를 수 있다(translate()로 렌더링 시점에만 보정됨). 스티커/연필 낙서가 집에
    // 부착됐을 때 getAttachAnchor()가 이 보정값까지 반영한 진짜 화면 위치를 돌려주도록,
    // 매 프레임 이 두 값을 house 인스턴스에 실어준다.
    house.renderShiftX = shiftHouseWorld;
    house.renderShiftY = shiftHouseWorldVertical;

    // 💡 집의 걷기 회피 시스템(calculateFixedDetourPosition)에 조약돌/박스를 장애물로 추가.
    //    사진과 동일한 AABB 포맷으로 변환해서 넣으면 기존 회피 로직을 그대로 재사용 가능.
    //    주의: pebble.cx/boxChar.cx는 이 시점에 "직전 프레임" 값(아직 이번 프레임 update 전) —
    //    1프레임 정도 지연이 있지만 회피 목적으로는 체감상 문제 없음.
    let pebbleShapeForHouse = pebble.getHitboxShape();
    let pebbleAsObstacle = {
        id: 'pebble', // 💡 id 없이 두면 calculateFixedDetourPosition의 activeCollidingBoxId===undefined 잠금이
                      //    엉뚱한 대상(다른 undefined-id 장애물)에 재매칭되며 순간이동처럼 보이는 버그가 생김
        x: pebbleShapeForHouse.cx - pebbleShapeForHouse.rx,
        y: pebbleShapeForHouse.cy - pebbleShapeForHouse.ry,
        w: pebbleShapeForHouse.rx * 2,
        h: pebbleShapeForHouse.ry * 2,
        cx: pebbleShapeForHouse.cx,
        cy: pebbleShapeForHouse.cy
    };
    let boxShapeForHouse = boxChar.getHitboxShape();
    let boxCharAsObstacle = {
        id: 'boxChar', // 💡 위와 동일한 이유로 필요
        x: boxShapeForHouse.cx - boxShapeForHouse.rx,
        y: boxShapeForHouse.cy - boxShapeForHouse.ry,
        w: boxShapeForHouse.rx * 2,
        h: boxShapeForHouse.ry * 2,
        cx: boxShapeForHouse.cx,
        cy: boxShapeForHouse.cy
    };
    // 💡 allObstacles 자체엔 추가하지 않음 — 이 배열은 pebble/boxChar의 isCoveredByBox 판정에도
    //    재사용되므로, 여기 넣으면 둘이 서로를 "사진에 가려짐"으로 오판하는 버그가 생김.
    //    집 전용 회피 목록을 별도로 만들어서 house.update()에만 넘긴다.
    let houseObstacles = allObstacles.concat([pebbleAsObstacle, boxCharAsObstacle]);

    let localMouseXHouse = zoomedMouseX - shiftHouseWorld;
    // 💡 모바일: house/letterChar는 세로도 applyDrag2D로 rawY에 누적하는 방식이라, 데스크탑의
    // localMouseXHouse와 동일하게 shiftHouseWorldVertical만큼 보정된 "로컬" 마우스 Y가 필요하다.
    let localMouseYHouse = window.isNarrowViewport ? (zoomedMouseY - shiftHouseWorldVertical) : zoomedMouseY;
    // 💡 사진이 커지며(또는 촘촘히 배치되며) 집이 지나다닐 통로가 좁아지는 문제 — 집 전용 회피
    // 목록을 만드는 이 시점에서만 "사진"(renderKind:'image') 히트박스를 살짝 안쪽으로 줄인다.
    // 원본 b는 건드리지 않으므로 클릭 판정/캡션 위치/플립북·메모장·명함·조약돌·박스캐릭터의
    // 회피 폭이나 다른 캐릭터의 "사진에 가려짐" 판정 등에는 전혀 영향이 없다.
    const HOUSE_PHOTO_HITBOX_INSET = 20;
    // 💡 상단은 추가로 더 깎아낸다 — 사진 위쪽(캡션 반대편)으로 캐릭터가 지나갈 여유를 더 준다.
    const HOUSE_PHOTO_TOP_EXTRA_INSET = 40;
    let localObstaclesHouse = houseObstacles.map(b => {
        let isPhoto = (b.renderKind === 'image');
        let sideInset = isPhoto ? HOUSE_PHOTO_HITBOX_INSET : 0;
        let topInset = isPhoto ? HOUSE_PHOTO_HITBOX_INSET + HOUSE_PHOTO_TOP_EXTRA_INSET : 0;
        let newX = b.x - shiftHouseWorld + sideInset;
        let newY = b.y - shiftHouseWorldVertical + topInset;
        let newW = b.w - sideInset * 2;
        let newH = b.h - topInset - sideInset;
        return {
            ...b,
            x: newX,
            y: newY,
            w: newW,
            h: newH,
            // 💡 상/하 인셋이 서로 달라 중심이 아래로 살짝 이동하므로, 원본 cx/cy를 그대로 옮기지
            // 않고 줄어든 박스 기준으로 다시 계산한다(가까운 박스 판정 등에 쓰이는 정확도 유지).
            cx: newX + newW / 2,
            cy: newY + newH / 2
        };
    });

    // 💡 사진 찍기 모드: 좌우 드래그(배경 패닝)만 계속 되고, 그 외 마우스 상호작용(캐릭터가
    // 마우스를 따라가는 것 포함)은 전부 멈춘다. update()를 아예 호출하지 않으면 각 캐릭터의
    // renderItems가 버튼을 누르기 직전 프레임 그대로 남아있어서, 화면은 계속 그려지되
    // 정지 사진처럼 고정된다.
    if (!window.isPhotoMode) {
        let isHousePopupOpen = document.getElementById('speech-popup') && !document.getElementById('speech-popup').classList.contains('hidden');
        // 💡 갤러리 모드와 동일하게, 모바일 MAIN 모드도 집에게 "매 프레임 살아있는" offsetY를
        // 그대로 넘긴다(조약돌/박스와 같은 라이브 오프셋 방식) — 예전엔 모바일 MAIN 모드만
        // applyDrag2D로 스크롤 델타를 rawY에 누적했는데, 그러면 매 프레임 터치 위치를 쫓아가려는
        // 추격 로직도 같은 rawY를 건드려서 서로 다퉈 실제 스크롤량과 어긋났다("집이 스크롤을 안
        // 따라가고 떠 있는" 버그의 원인). 갤러리처럼 +offsetY 항이 항상 그 프레임의 정확한
        // 스크롤량을 직접 반영하면, 추격 로직이 살짝 흔들어도 구조적으로 어긋날 수가 없다 —
        // 우회/정지 등 나머지 로직은 전혀 건드리지 않는다.
        let currentOffsetY = window.isGalleryMode ? offsetY : (window.isNarrowViewport ? mobileScrollOffset : 0);
        house.update(localMouseXHouse, localMouseYHouse, isOverUI, isHousePopupOpen, localObstaclesHouse, dt, currentTime, 0, currentOffsetY, !!window.isAutoPlaying, doodles);

        letterChar.update(house.cx, house.cy, localMouseXHouse, localMouseYHouse, isDraggingSpace);

        // 💡 조약돌/박스/연필은 house와 달리 매 프레임 "살아있는" offset 파라미터로 cx/cy를 계산한다
        // (rawX/rawY + offset). 모바일에서는 가로는 고정(패닝 없음→위상 보정도 불필요)이고,
        // 세로만 mobileScrollOffset + 세로 위상 보정을 그 offset 자리에 대신 넣어준다.
        // 💡 GALLERY 모드는 (모바일이어도) 원통좌표 개념이 없는 유한 레이아웃이라 offsetY를 그대로 써야 한다.
        // window.isNarrowViewport를 먼저 보면 모바일 갤러리에서 mobileScrollOffset(갤러리에서는 갱신되지
        // 않는 값)을 쓰게 되어 캐릭터들이 갤러리 스크롤을 전혀 따라가지 못했다 — 갤러리 여부를 먼저 본다.
        let fakeOffsetX = window.isNarrowViewport ? offsetX : (offsetX + shiftPebbleWorld);
        let fakeOffsetY = window.isGalleryMode ? currentOffsetY : (window.isNarrowViewport ? (mobileScrollOffset + shiftPebbleWorldVertical) : currentOffsetY);
        pebble.update(zoomedMouseX, zoomedMouseY, fakeOffsetX, fakeOffsetY, allObstacles, doodles);

        let fakeOffsetXBox = window.isNarrowViewport ? offsetX : (offsetX + shiftBoxWorld);
        let fakeOffsetYBox = window.isGalleryMode ? currentOffsetY : (window.isNarrowViewport ? (mobileScrollOffset + shiftBoxWorldVertical) : currentOffsetY);
        boxChar.update(zoomedMouseX, zoomedMouseY, fakeOffsetXBox, fakeOffsetYBox, allObstacles);

        let fakeOffsetXPencil = window.isNarrowViewport ? offsetX : (offsetX + shiftPencilWorld);
        let fakeOffsetYPencil = window.isGalleryMode ? currentOffsetY : (window.isNarrowViewport ? (mobileScrollOffset + shiftPencilWorldVertical) : currentOffsetY);
        // 💡 조약돌/박스/집 근처에서 그리기 시작하면 그 낙서가 해당 호스트에 부착됨
        let pencilHostCandidates = [
            { ref: pebble, anchor: pebble.getAttachAnchor(), radius: 90 }, // 조약돌: 몸체가 작아 판정 범위 축소 (기존 140 → 90)
            { ref: boxChar, anchor: boxChar.getAttachAnchor() },           // radius 생략 → PencilChar 기본값(140) 사용
            { ref: house, anchor: house.getAttachAnchor() }                // radius 생략 → 기본값(140) 사용
        ];
        pencilChar.update(zoomedMouseX, zoomedMouseY, fakeOffsetXPencil, fakeOffsetYPencil, pencilHostCandidates);

        // 💡 갤러리 모드에서는 드래그 가능 스티커(새싹/안경/모자)를 숨긴다(요청 반영) — 타일
        // 격자 사이를 자유롭게 돌아다니게 설계된 게 아니라서 MAIN 모드 전용으로 한정한다.
        if (!window.isGalleryMode) {
            doodles.forEach((d, i) => {
                // #모바일 조약돌/박스와 동일 — 모바일은 화면 기준 좌표라 위상 보정을 더하지 않는다.
                let fakeOffsetXDoodle = window.isNarrowViewport ? offsetX : (offsetX + shiftDoodleWorld[i]);
                // 💡 모바일 세로 스크롤: 조약돌/박스/연필과 동일한 방식으로 mobileScrollOffset + 세로 위상 보정을 넣어준다
                let fakeOffsetYDoodle = window.isNarrowViewport ? (mobileScrollOffset + shiftDoodleWorldVertical[i]) : currentOffsetY;
                d.update(zoomedMouseX, zoomedMouseY, fakeOffsetXDoodle, fakeOffsetYDoodle);
            });
        }

        if (businessCard) {
            // #모바일 조약돌/박스와 동일 — 모바일은 화면 기준 좌표라 위상 보정을 더하지 않는다.
            let fakeOffsetXCard = window.isNarrowViewport ? offsetX : (offsetX + shiftBusinessCardWorld);
            let fakeOffsetYCard = window.isGalleryMode ? currentOffsetY : (window.isNarrowViewport ? (mobileScrollOffset + shiftBusinessCardWorldVertical) : currentOffsetY);
            businessCard.update(fakeOffsetXCard, fakeOffsetYCard);
            // 💡 화면 밖(위/아래로 멀리 벗어남)이면 매 프레임 dist() 판정을 건너뛴다 — 호버는
            // 어차피 화면에 보일 때만 의미가 있으므로 결과에 영향 없이 계산량만 아낀다.
            if (isVerticallyOnScreen(businessCard.cy)) {
                businessCard.updateHover(zoomedMouseX, zoomedMouseY);
            }
        }

        liquidTexts.forEach((t, i) => {
            // 💡 사진(scrollFactor 랜덤)과 달리 조약돌/박스/스티커와 동일한 "드래그 그대로(1:1)"
            // 오프셋만 받는다 — 여기에 별도 배율을 곱하지 않는 것 자체가 이 실험의 핵심.
            // 💡 모바일 버그 수정 — 다른 캐릭터/스티커들과 달리 이 줄만 모바일 분기가 빠져있어서,
            // 모바일(가로 패닝 없음→위상 보정 shiftLiquidTextWorld가 오히려 화면 밖으로 밀어냄)에서
            // LiquidText 칼럼이 화면 밖에 위치해 아예 안 보이는 버그가 있었다(실기기로 확인됨).
            // 조약돌/박스/연필과 동일하게 모바일에서는 offsetX만 쓴다.
            let fakeOffsetXText = window.isNarrowViewport ? offsetX : (offsetX + shiftLiquidTextWorld[i]);
            let fakeOffsetYText = window.isGalleryMode ? currentOffsetY : (window.isNarrowViewport ? (mobileScrollOffset + shiftLiquidTextWorldVertical[i]) : currentOffsetY);
            t.update(t.rawX + fakeOffsetXText, t.rawY + fakeOffsetYText);
        });

        pencilChar.redrawAllStrokesToLayer(strokeLayer, brushScale);
    }

    push();
    translate(width / 2, height / 2);
    scale(zoomLevel);
    translate(-width / 2, -height / 2);

    if (!window.isGalleryMode) {
        let viewportLeft = -500;
        let viewportRight = width + 500;
        
        for (let b of boxes) {
            if (b.x + b.w > viewportLeft && b.x < viewportRight) {
                let isFocused = (b === focusedBox);
                // 💡 drawing(도면)도 일반 사진과 동일하게 y-정렬로 경쟁한다(요청 반영) — 위쪽에
                // 있는 도면이 아래쪽 사진을 자연스럽게 덮을 수도 있다. 부작용: drawing은 장애물
                // 목록에서 빠져서 캐릭터가 그 위를 밟고 지나갈 수 있는데, 이제 캐릭터가 도면보다
                // 먼저 그려지는 위치에 있으면 도면에 가려 잠깐 안 보일 수 있다(예전엔 이걸 막으려고
                // drawing에 항상 맨 뒤로 가는 정렬키를 강제했었음).
                let sortY = isFocused ? 50000000 : b.y + b.h / 2;
                renderQueue.push({
                    y: sortY,
                    render: () => {
                        push(); noStroke();
                        let drawX = b.x, drawY = b.y, drawW = b.w, drawH = b.h;
                        if (isFocused) {
                            // 💡 포커스 중엔 회전 없이(원본 사진처럼 반듯하게) 확대된 중심 좌표로 그린다.
                            drawW = b._focusW; drawH = b._focusH;
                            drawX = b._focusCx - drawW / 2;
                            drawY = b._focusCy - drawH / 2;
                        } else {
                            // 💡 이웃 사진 밀림 — 포커스된 사진이 있을 때만 값이 붙는다(없으면 0).
                            // #모바일 세로 스크롤 레이아웃이라 밀림도 가로(PC)가 아니라 세로로 일어난다.
                            drawX = b.x + (b._focusPushX || 0);
                            drawY = b.y + (b._focusPushY || 0);
                            // 💡 이미지 중심을 기준으로 살짝 회전 — 캡션도 함께 돌아가도록
                            // image()/text() 호출 전에 미리 중심으로 옮겼다 돌리고 되돌린다.
                            if (b.rotationAngle) {
                                translate(drawX + drawW / 2, drawY + drawH / 2);
                                rotate(b.rotationAngle);
                                translate(-(drawX + drawW / 2), -(drawY + drawH / 2));
                            }
                        }
                        let displayImg = isFocused ? getFocusedDisplayImage(b) : getDisplayImage(b);
                        if (displayImg && displayImg.width > 1) {
                            if (isFocused && photoMagnify.level > 1.001) {
                                // 💡 돋보기(길게-누름 확대) — 사진 프레임(drawX/Y/W/H) 자체는 그대로 두고,
                                // 원본 이미지에서 확대 중심(u/v) 주변의 작은 영역만 잘라 그 프레임에
                                // 꽉 채워 그린다(p5 image()의 소스 사각형 인자 활용) — 프레임이 커지는
                                // 게 아니라 그 안의 사진만 확대/이동해 보이는 "돋보기" 느낌을 만든다.
                                let lvl = photoMagnify.level;
                                let sw = displayImg.width / lvl;
                                let sh = displayImg.height / lvl;
                                let sx = constrain(photoMagnify.u * displayImg.width - sw / 2, 0, displayImg.width - sw);
                                let sy = constrain(photoMagnify.v * displayImg.height - sh / 2, 0, displayImg.height - sh);
                                image(displayImg, drawX, drawY, drawW, drawH, sx, sy, sw, sh);
                                drawPhotoMagnifyMinimap(displayImg, drawX, drawY);
                            } else {
                                image(displayImg, drawX, drawY, drawW, drawH);
                            }
                        }
                        if (!isFocused) {
                            let captionText = getLocalizedText(b.caption);
                            if (captionText.trim() !== "") {
                                fill(window.isDarkMode ? 235 : 51); noStroke(); textSize(13); textAlign(RIGHT, TOP);
                                text(captionText, drawX + drawW, drawY + drawH + 8);
                            }
                        }
                        pop();

                        // 💡 X버튼/캡션/More버튼은 확대 애니메이션이 완료 방향(열림)일 때만 —
                        // 닫히는 중엔 사진이 줄어드는 동안 UI가 같이 따라다니면 어수선해서 바로 숨긴다.
                        if (isFocused && !isClosingFocus) {
                            drawFocusedPhotoUI(b, drawX, drawY, drawW, drawH);
                        }
                    }
                });
            }
        }
        for (let fb of flipbooks) {
            // 💡 컬링 판정은 항상 자연 위치 기준 — 포커스 중엔 배경 스크롤이 멈춰있어(isOverUI)
            // 자연 위치도 화면 근처에 그대로 있으므로 문제없다.
            let naturalDrawX = fb._lastDrawX;
            let naturalDrawY = fb._lastDrawY;
            if (window.isNarrowViewport || (naturalDrawX + 350 > viewportLeft && naturalDrawX < viewportRight)) {
                let isFocused = (fb === focusedBox && focusedKind === 'flipbook');
                let drawX = isFocused ? fb._focusCx : naturalDrawX;
                let drawY = isFocused ? fb._focusCy : naturalDrawY;
                // 💡 플립북도 일반 이미지(boxes)와 동일하게 우하단 캡션을 표시한다 — 단 포커스
                // 중엔 drawFocusedPhotoUI()가 아래쪽에 훨씬 긴 캡션을 따로 그려주므로 생략.
                let captionText = isFocused ? "" : getLocalizedText(fb.caption);
                // 💡 포커스 중 길게-누름 돋보기(photoMagnify)는 일반 사진과 동일하게 플립북에도
                // 적용한다 — 현재 프레임 이미지의 일부만 잘라 그리도록 상태를 그대로 넘긴다.
                let fbMagnify = (isFocused && photoMagnify.level > 1.001) ? photoMagnify : null;
                let fbRenderItems = fb.fbInstance.getRenderItems(drawX, drawY, captionText, fbMagnify);
                if (isFocused) {
                    // 💡 사진 포커스와 동일하게 항상 맨 위에 그리고, 그 직후에 X/캡션/More UI를 이어서 그린다.
                    fbRenderItems.forEach(item => {
                        item.y = 50000000;
                        let originalRender = item.render;
                        item.render = () => {
                            originalRender();
                            if (fbMagnify) {
                                let mbox = fb.fbInstance.getCollisionBox(drawX, drawY);
                                if (mbox) drawPhotoMagnifyMinimap(fb.fbInstance.frames[fb.fbInstance.currentFrame], mbox.x, mbox.y);
                            }
                            if (!isClosingFocus) {
                                let box = fb.fbInstance.getCollisionBox(drawX, drawY);
                                if (box) drawFocusedPhotoUI(fb, box.x, box.y, box.w, box.h);
                            }
                        };
                    });
                } else {
                    // 💡 플립북은 일반 사진보다 "약간 뒤"로 밀어서 정렬키를 낮춘다 — 캐릭터와의 자연스러운
                    // 앞/뒤 가림(원래의 y-정렬 깊이감)은 그대로 유지하면서, 사진과 나란히 있을 때는
                    // 대체로 사진 뒤에 깔리는 쪽으로 편향만 준다(절대 규칙은 아님 — 순수 정렬키 트릭).
                    fbRenderItems.forEach(item => { item.y -= FLIPBOOK_DEPTH_BIAS; });
                }
                renderQueue = renderQueue.concat(fbRenderItems);
            }
        }
        for (let tf of typingFlipbooks) {
            let drawX = tf._lastDrawX;
            let drawY = tf._lastDrawY;
            // 💡 여기 350은 Flipbook 루프에서 그대로 복사해온 값이었는데, 그건 이미지 프레임의
            // 대략적인 최대 폭을 가정한 값이라 타이핑 플립북에는 맞지 않는다 — 자동 줄바꿈이
            // 없어서 문장이 길면 실제 폭(tf.tfInstance.w)이 그보다 훨씬 커질 수 있고, 그 경우
            // 화면 왼쪽으로 살짝만 스크롤되어도 아직 다 안 나온 텍스트가 이 조건에 걸려
            // 통째로 렌더링에서 빠지며(=끊겨 보임) 사라지는 버그가 있었다. 실제 폭을 쓴다.
            let tfWidth = tf.tfInstance.w;
            if (window.isNarrowViewport || (drawX + tfWidth > viewportLeft && drawX < viewportRight)) {
                renderQueue = renderQueue.concat(tf.tfInstance.getRenderItems(drawX, drawY));
            }
        }
        for (let mItem of memos) {
            // 💡 드래그/최대화 중엔 실제 표시 위치(renderX)가 원래 자리(_lastDrawX)에서 크게
            // 벗어날 수 있으므로, 컬링 판정은 실제 렌더 위치 기준의 카드 폭으로 넉넉하게 본다.
            let mw = mItem.mwInstance;
            if (window.isNarrowViewport || (mw.renderX + mw.w / 2 > viewportLeft && mw.renderX - mw.w / 2 < viewportRight)) {
                renderQueue = renderQueue.concat(mw.getRenderItems());
            }
        }
    }

   // 💡 모바일: 집(+편지)은 항상 사진들보다 위에 그려져야 해서, 실제 화면 y 대신
    // 항상 다른 어떤 사진보다도 큰 정렬키(9백만대)를 쓴다. item.y를 아주 작은 배수로 더해서
    // 집 자신의 부품들(다리/지붕/라벨 등) 사이의 상대적인 앞뒤 순서는 그대로 유지한다.
    //
    // 💡 데스크탑도 동일한 트릭을 "집이 실제로 사진 영역 안에 들어가 있는 동안"만 쓴다 — 평소
    // y-정렬(사진과의 자연스러운 앞뒤 가림)은 그대로 두되, 사진 위를 밟고 지나가는 순간만큼은
    // 사진에 가려 안 보이는 일이 없도록 항상 앞에 그린다.
    let houseScreenX = house.cx + shiftHouseWorld;
    let houseScreenY = house.cy + shiftHouseWorldVertical;
    let houseInsidePhoto = boxes.some(b =>
        b.renderKind === 'image' &&
        houseScreenX > b.x && houseScreenX < b.x + b.w &&
        houseScreenY > b.y && houseScreenY < b.y + b.h
    );
    // 💡 모바일도 이제 사진을 다시 장애물로 피해다니므로(HouseChar.js 참고, PC와 동일한 회피
    // 경로) "항상 사진 위" 강제를 없애고 PC와 동일하게 실제로 사진과 겹칠 때만 앞으로 끌어올린다
    // — 그래야 회피 동작과 그려지는 순서가 서로 어긋나 보이지 않는다(안 겹치는데 굳이 피해가는
    // 것처럼 보이는 어색함 방지).
    let houseItems = house.getRenderItems().map(item => ({
        y: houseInsidePhoto ? 9000000 + item.y * 0.0001 : item.y + shiftHouseWorldVertical,
        render: () => { push(); translate(shiftHouseWorld, shiftHouseWorldVertical); item.render(); pop(); }
    }));

    let letterItems = letterChar.getRenderItems().map(item => ({
        y: item.y + shiftHouseWorldVertical,
        render: () => { push(); translate(shiftHouseWorld, shiftHouseWorldVertical); item.render(); pop(); }
    }));

    renderQueue = renderQueue.concat(houseItems);
    renderQueue = renderQueue.concat(boxChar.getShadowRenderItems()); // 💡 박스 그림자 — 조약돌보다 먼저
    renderQueue = renderQueue.concat(pebble.getRenderItems());
    renderQueue = renderQueue.concat(boxChar.getRenderItems());        // 박스 몸체 — 조약돌보다 나중
    // 💡 화면(세로) 밖이면 getRenderItems() 자체(이미지 합성 + 그림자 계산)를 건너뛴다.
    // 갤러리 모드에서는 스티커 자체를 숨긴다(위 update() 스킵과 동일한 이유).
    if (!window.isGalleryMode) {
        doodles.forEach(d => { if (isVerticallyOnScreen(d.cy)) { renderQueue = renderQueue.concat(d.getRenderItems()); } });
    }
    if (businessCard) {
        let isCardFocused = (businessCard === focusedBox && focusedKind === 'businessCard');
        if (isCardFocused) {
            // 💡 다른 사진과 동일한 포커스 렌더 — 작을 때 쓰는 preview 대신 원본 해상도(full)를 쓴다.
            renderQueue.push({
                y: 50000000,
                render: () => {
                    let drawW = businessCard._focusW, drawH = businessCard._focusH;
                    let drawX = businessCard._focusCx - drawW / 2, drawY = businessCard._focusCy - drawH / 2;
                    push(); noStroke();
                    let img = businessCard.getFullImage();
                    if (img && img.width > 1) {
                        image(img, drawX, drawY, drawW, drawH);
                    }
                    pop();
                    if (!isClosingFocus) {
                        drawFocusedPhotoUI(businessCard, drawX, drawY, drawW, drawH);
                    }
                }
            });
        } else if (isVerticallyOnScreen(businessCard.cy)) {
            renderQueue = renderQueue.concat(businessCard.getRenderItems());
        }
    }
    if (!window.isGalleryMode && liquidTexts.length > 0) {
        // 💡 갤러리 모드에서는 boxes/flipbooks가 갱신을 멈춰 이전(MAIN) 상태로 남아있어서 —
        // 그 값으로 겹침을 계산하면 엉뚱한 자리를 "막힘"으로 오판할 수 있어 MAIN 모드로 한정한다.
        // 장애물 목록은 모든 LiquidText 인스턴스가 공유하므로 한 프레임에 한 번만 계산한다.
        let obstacleRects = computeObstacleRects();
        liquidTexts.forEach(t => {
            // 💡 화면(세로) 밖 칼럼은 _draw()의 줄 루프 자체를 건너뛴다 — 모바일 칼럼 수를
            // 2→3으로 늘린 만큼의 비용을 상쇄한다(doodle/명함과 동일한 컬링 패턴).
            if (t.renderY > height + RENDER_CULL_MARGIN || t.renderY + t.columnHeight < -RENDER_CULL_MARGIN) return;
            renderQueue = renderQueue.concat(t.getRenderItems(obstacleRects));
        });
    }
    renderQueue = renderQueue.concat(letterItems);
    renderQueue = renderQueue.concat(pencilChar.getRenderItems());

    renderQueue = renderQueue.filter(item => !isNaN(item.y) && isFinite(item.y));
    renderQueue.sort((a, b) => a.y - b.y);
    for (let item of renderQueue) { item.render(); }

    // 💡 말풍선(집 "About"/조약돌·박스 방명록 코멘트)과 "사진에 가려짐" 피크 표시(느낌표 등)는
    // 항상 맨 위에 그려지는 별도 레이어라, 사진이 포커스(확대)된 동안에도 그 위에 그대로
    // 남아있어 어수선했다 — 다른 UI가 떠 있을 때(모달/포커스 중)와 동일하게 이때도 숨긴다.
    if (!isOverUI) {
        push(); translate(shiftHouseWorld, shiftHouseWorldVertical); house.drawTopLayer(localMouseXHouse, localMouseYHouse); pop();
        pebble.drawTopLayer(zoomedMouseX, zoomedMouseY);
        boxChar.drawTopLayer(zoomedMouseX, zoomedMouseY);
        pencilChar.drawTopLayer(zoomedMouseX, zoomedMouseY);
    }

    // 💡 메모장이 최대화된 상태라면 위 drawTopLayer들(말풍선/방명록 배지/"사진에 가려짐" 느낌표
    // 등)보다도 위에 있어야 하는데, 그것들은 renderQueue 전체(메모장 포함)보다 나중에 그려지는
    // 별도 패스라 최대화된 메모장이 그 밑에 깔려버렸다 — 최대화된 메모장을 이 프레임 맨 마지막에
    // 한 번 더 그려서 확실히 맨 위로 올린다(draw()는 상태를 바꾸지 않는 순수 렌더링이라 두 번
    // 불러도 안전함).
    let maximizedMemoForRedraw = memos.find(m => m.mwInstance.isMaximized);
    if (maximizedMemoForRedraw) maximizedMemoForRedraw.mwInstance.draw();

    if (window.DEBUG_HITBOXES) {
        push();
        noFill();
        stroke(255, 0, 150, 200);
        strokeWeight(1.5);
        let houseHitShape = house.getHitboxShape();
        let pebbleHitShape = pebble.getHitboxShape();
        let boxHitShape = boxChar.getHitboxShape();
        ellipse(houseHitShape.cx, houseHitShape.cy, houseHitShape.rx * 2, houseHitShape.ry * 2);
        ellipse(pebbleHitShape.cx, pebbleHitShape.cy, pebbleHitShape.rx * 2, pebbleHitShape.ry * 2);
        ellipse(boxHitShape.cx, boxHitShape.cy, boxHitShape.rx * 2, boxHitShape.ry * 2);
        pop();
    }

    noSmooth();
    image(strokeLayer, 0, 0, width, height);
    smooth();

    pop();

    if (!isOverUI) {
        let isHoveringSomething = false;
        
        if (house.checkBubbleClick(localMouseXHouse, localMouseYHouse)) isHoveringSomething = true;
        
        if (dist(zoomedMouseX, zoomedMouseY, pebble.cx, pebble.cy) < 45) isHoveringSomething = true;
        
        if (boxChar.isCoveredByBox) {
            if (dist(zoomedMouseX, zoomedMouseY, boxChar.cx, boxChar.cy - 40) < 30 || dist(zoomedMouseX, zoomedMouseY, boxChar.cx, boxChar.cy) < 45) isHoveringSomething = true;
        } else {
            let boxBubbleHit = dist(zoomedMouseX, zoomedMouseY, boxChar.hitX, boxChar.hitY) < (boxChar.bw * 0.6 * boxChar.bubbleScale);
            if (dist(zoomedMouseX, zoomedMouseY, boxChar.cx, boxChar.cy) < 45 || boxBubbleHit) isHoveringSomething = true;
        }

        // 💡 연필 호버 체크 
        let pencilBubbleHit = dist(zoomedMouseX, zoomedMouseY, pencilChar.hitX, pencilChar.hitY) < (pencilChar.bw * 0.6 * pencilChar.bubbleScale);
        if (pencilBubbleHit) isHoveringSomething = true;

        for (let item of allObstacles) {
            if (zoomedMouseX >= item.x && zoomedMouseX <= item.x + item.w &&
                zoomedMouseY >= item.y && zoomedMouseY <= item.y + item.h) {
                isHoveringSomething = true; break;
            }
        }
        
        if (typeof window.setCursorHover === 'function') window.setCursorHover(isHoveringSomething);
    }
    // 💡 커스텀 커서는 이제 js/CursorOverlay.js가 별도의 오버레이 캔버스에서 독립적으로
    // 그린다(항상 최상단, 모달/버튼 위에서도 보임) — 여기서는 더 이상 호출할 필요가 없다.
}

// 💡 p5.js의 네이티브 마우스 이벤트로 우클릭을 완벽 제어
// 💡 사진 포커스(확대)를 실제로 시작하는 공용 함수 — 처음 클릭해서 열 때와, 이미 다른 사진이
// 포커스된 상태에서 X버튼 없이 곧바로 다른 사진/플립북을 클릭해 전환할 때 모두 이 함수를 쓴다.
function openFocusOn(kind, ref) {
    focusedBox = ref;
    focusedKind = kind;
    isClosingFocus = false;
    if (kind === 'photo') {
        // 💡 현재 자연 위치/크기를 시작값으로 삼아 lerp가 매끄럽게 커지도록 시딩하고, 이웃
        // 사진들이 밀려날 때 기준으로 쓸 "원래 있던 자리"도 이 시점에 한 번만 저장해둔다.
        let b = ref;
        b._focusW = b.w; b._focusH = b.h;
        b._focusCx = b.x + b.w / 2; b._focusCy = b.y + b.h / 2;
        b._focusOriginCx = b.x + b.w / 2;
        // #모바일 💡 모바일은 세로 스크롤이 기본이라, 이웃 사진이 밀려나는 방향도 가로(desktop)가
        // 아니라 세로여야 자연스럽다 — _focusOriginCy는 이 세로 밀림 계산의 기준점.
        b._focusOriginCy = b.y + b.h / 2;
        // 💡 확대되는 순간 원본 해상도(또는 모바일에서는 모바일 전용 축소본)를 지연 로드한다
        // (평소엔 썸네일만 씀 — 메모리 최적화 유지). 로드가 끝나기 전까진 기존 썸네일을 늘려서
        // 그대로 보여주다가, 로드가 끝나는 순간 getFocusedDisplayImage()가 자동으로 갈아 끼운다
        // (별도 처리 불필요). globalTextureCache에 올라간 이 이미지도 청크가 캐시 창을 벗어나면
        // 함께 정리된다(collectChunkImagePaths가 이 경로들을 이미 추적하고 있었음).
        // 💡 원본(srcPath)을 직접 불러오면 초대형 원본은 디코딩 자체가 버벅임/메모리 문제를
        // 일으킨다(실측 확인) — 있으면 2000px 상한 축소본을 대신 쓴다. force_original 항목은
        // srcPathThumb 자체가 이미 그 상한이고(srcPathMobileThumb 존재 여부로 판별), 그 외
        // 항목은 srcPathFocusThumb(원본이 2000px보다 클 때만 만들어짐)를 쓴다 — 둘 다 없으면
        // 원본이 애초에 2000px 이하로 작다는 뜻이라 원본을 그대로 써도 무겁지 않다.
        // 💡 여기서는 pickMobileAwarePath()(모바일이면 srcPathMobileThumb 최우선)를 쓰지 않는다
        // — srcPathMobileThumb는 mobile_needed_max_side()가 "평소(포커스 안 된) 모바일 크기"
        // 기준으로만 만든 훨씬 작은 축소본이라, 포커스(확대) 중엔 화면을 꽉 채우며 흐려 보였다
        // (실측 확인 — "큰 드로잉 화질 저하" 원인). focusThumb(2000px 상한)는 모바일 포커스
        // 크기에도 충분하고 메모리도 안전(8MB 안팎)하므로 플랫폼 구분 없이 그대로 쓴다.
        let focusThumb = b.srcPathFocusThumb || (b.srcPathMobileThumb ? b.srcPathThumb : null);
        let focusImgPath = focusThumb || b.srcPath;
        if (focusImgPath && !b._fullImg) {
            loadImageCached(focusImgPath, img => { b._fullImg = img; });
        }
        let focusDarkThumb = b.srcPathDarkFocusThumb || (b.srcPathDarkMobileThumb ? b.srcPathDarkThumb : null);
        let focusDarkImgPath = focusDarkThumb || b.srcPathDark;
        if (window.isDarkMode && focusDarkImgPath && !b._fullImgDark) {
            loadImageCached(focusDarkImgPath, img => { b._fullImgDark = img; });
        }
    } else if (kind === 'flipbook') {
        // 💡 확대 중에도 프레임 스크러빙이 계속 동작해야 하므로, 크기 자체는 별도 필드가 아니라
        // fbInstance.scale을 lerp로 직접 조작한다(draw()의 flipbooks 위치 계산 루프 참고).
        let fb = ref;
        fb._focusNaturalScale = fb.fbInstance.scale;
        fb._focusCx = fb._lastDrawX; fb._focusCy = fb._lastDrawY;
        // 💡 포커스를 열면 항상 첫 프레임부터 보여주고(요청 반영), 지금 커서 위치를 "첫 프레임"의
        // 기준점으로 잡아둔다 — 여기서 오른쪽으로 움직일수록 다음 프레임으로 넘어간다
        // (Flipbook.updateFromAnchor 참고).
        fb.fbInstance.currentFrame = 0;
        fb.fbInstance._ensureFramesLoaded(0);
        fb._focusScrubAnchorX = (mouseX - width / 2) / zoomLevel + width / 2;
        // 💡 [버그 수정] _focusOriginCy가 빠져 있으면(모바일 세로 밀림 분기가 참조하는 값) 다른
        // 사진들의 이웃 밀림 계산이 undefined - originCy로 NaN이 되어(map()에 NaN 전달 경고 발생,
        // 실측으로 확인) 화면의 다른 사진들이 전부 NaN 위치로 튀는 문제가 있었다 — photo/businessCard
        // 포커스는 이미 origin X/Y를 둘 다 채우고 있었는데 flipbook만 X만 채우고 있었다.
        fb._focusOriginCx = fb._lastDrawX;
        fb._focusOriginCy = fb._lastDrawY;
    } else if (kind === 'businessCard') {
        // 💡 명함은 boxes 배열의 photo와 필드 구조는 같되(x/y 코너 대신) cx/cy 중심 좌표로
        // 위치를 갖는 소품이라 시딩 방식만 다르다 — 이후 애니메이션/렌더는 photo와 동일 취급.
        let b = ref;
        b._focusW = b.w; b._focusH = b.h;
        b._focusCx = b.cx; b._focusCy = b.cy;
        b._focusOriginCx = b.cx;
        // #모바일 💡 _focusOriginCy가 빠져 있으면 boxes/galleryItems 루프의 모바일(세로) 밀림
        // 분기가 undefined - originCy로 NaN을 계산해 명함을 포커스했을 때 사진이 전혀 안 밀리는
        // 버그가 있었다 — 사진(photo) 분기와 동일하게 채워준다.
        b._focusOriginCy = b.cy;
        // 💡 full(2000px 상한 축소본)은 평소엔 안 불러오다가 실제로 포커스했을 때만 지연 로드한다
        // (BusinessCardChar.js 참고 — setup()에서 미리 불러두면 클릭 안 해도 항상 메모리를 먹음).
        b.ensureFullImagesLoaded();
    }
}

// 💡 현재 포커스(확대)된 대상을 애니메이션 없이 즉시 자연 상태로 되돌린다 — 다른 사진으로
// 포커스를 전환할 때, 이전 대상이 확대된 채로(플립북이면 확대된 fbInstance.scale까지) 얼어붙지
// 않도록 정리해둔다. 닫는 애니메이션(X버튼)과 달리 전환은 즉시 이뤄져야 하므로 스냅으로 처리.
function resetCurrentFocusInstantly() {
    if (!focusedBox) return;
    if (focusedKind === 'photo' || focusedKind === 'businessCard') {
        let b = focusedBox;
        delete b._focusW; delete b._focusH; delete b._focusCx; delete b._focusCy;
        delete b._focusOriginCx; delete b._focusOriginCy; delete b._focusCloseBtnHit; delete b._focusMoreBtnHit;
    } else if (focusedKind === 'flipbook') {
        let fb = focusedBox;
        if (fb._focusNaturalScale !== undefined) fb.fbInstance.scale = fb._focusNaturalScale;
        delete fb._focusNaturalScale; delete fb._focusCx; delete fb._focusCy;
        delete fb._focusOriginCx; delete fb._focusOriginCy; delete fb._focusScrubAnchorX;
        delete fb._focusCloseBtnHit; delete fb._focusMoreBtnHit;
    }
}

// 💡 지금 포커스(확대)된 사진/플립북 "자기 자신"의 확대된 영역 안을 클릭한 것인지 판정한다 —
// X버튼이 아니라 그 바깥(배경)을 클릭했을 때만 X버튼과 동일하게 닫히도록 구분하는 데 쓴다.
// 💡 지금 포커스(확대)된 사진/플립북의 현재 화면상 사각형(x,y,w,h)을 반환한다 — 없으면 null.
// isClickInsideFocusedItem()과 사진 돋보기(photoMagnify) 기능이 공용으로 쓴다.
function getFocusedItemVisualBox() {
    if (!focusedBox) return null;
    if (focusedKind === 'photo' || focusedKind === 'businessCard') {
        return {
            x: focusedBox._focusCx - focusedBox._focusW / 2,
            y: focusedBox._focusCy - focusedBox._focusH / 2,
            w: focusedBox._focusW, h: focusedBox._focusH
        };
    } else if (focusedKind === 'flipbook') {
        return focusedBox.fbInstance.getCollisionBox(focusedBox._focusCx, focusedBox._focusCy);
    }
    return null;
}

function isClickInsideFocusedItem(mx, my) {
    let box = getFocusedItemVisualBox();
    if (!box) return false;
    return mx >= box.x && mx <= box.x + box.w && my >= box.y && my <= box.y + box.h;
}

// 💡 사진이 포커스된 상태에서, X버튼을 누르지 않고 곧바로 클릭한 다른 사진/플립북을 찾는다 —
// 현재 포커스된 항목 자신은 후보에서 제외한다. mouseReleased의 포커스-전환 로직 전용.
function findFocusSwitchTarget(mx, my) {
    let candidates = [];
    // 💡 MAIN 모드는 boxes, GALLERY 모드는 galleryItems가 "사진" 후보 목록 — 히트박스 계산
    // 방식(밀림 오프셋 포함)은 두 모드가 동일하다.
    let photoArray = window.isGalleryMode ? galleryItems : boxes;
    for (let b of photoArray) {
        if (b === focusedBox) continue;
        // 💡 다른 사진이 포커스된 동안 이웃 사진들은 화면상 b._focusPushX/Y만큼 밀려서 그려진다
        // (render 루프의 drawX/drawY 계산 참고, 모바일은 세로·PC는 가로) — 갤러리 타일은 조약돌/
        // 박스/연필 밀어내기(_charPushX/Y)도 항상 함께 적용된다. 히트박스도 그 밀린 위치를
        // 기준으로 계산해야, 실제로 보이는 자리를 클릭했을 때 정확히 인식된다.
        let pushX = (b._focusPushX || 0) + (b._charPushX || 0);
        let pushY = (b._focusPushY || 0) + (b._charPushY || 0);
        // 💡 히트박스 우선순위(요청 반영) — 렌더 순서(y-정렬)는 도면도 사진과 동등하게 경쟁하지만,
        // 클릭/전환 판정은 겹쳤을 때 항상 도면이 아닌 쪽이 먼저 잡히도록 도면만 낮춘다(도면 위에
        // 사진이 시각적으로 가려져도 클릭은 그 사진으로 통과시키기 위함). 갤러리 타일은 type이
        // 없어 이 조건이 항상 false라 영향 없음.
        let hitDepthY = b.type === 'drawing' ? (-999999 + b.cy) : b.cy;
        candidates.push({ kind: 'photo', x: b.x + pushX, y: b.y + pushY, w: b.w, h: b.h, depthY: hitDepthY, ref: b });
    }
    // 💡 플립북(별도 인스턴스 기반 확대)은 GALLERY 모드엔 없다 — 갤러리 항목은 renderKind가
    // 'flipbook'이어도 galleryItems 안의 평범한 사진 카드 하나일 뿐(대표 프레임 한 장만 표시).
    if (!window.isGalleryMode) {
        for (let fb of flipbooks) {
            if (fb === focusedBox) continue;
            let fbBox = fb.fbInstance.getCollisionBox(fb._lastDrawX, fb._lastDrawY);
            if (fbBox) candidates.push({ kind: 'flipbook', x: fbBox.x, y: fbBox.y, w: fbBox.w, h: fbBox.h, depthY: fbBox.cy, ref: fb });
        }
    }
    // 💡 명함도 다른 사진과 동일하게 전환 대상 — MAIN/GALLERY 어디서든 존재.
    if (businessCard && businessCard !== focusedBox) {
        let cardBox = businessCard.getCollisionBox();
        candidates.push({ kind: 'businessCard', x: cardBox.x, y: cardBox.y, w: cardBox.w, h: cardBox.h, depthY: cardBox.cy, ref: businessCard });
    }
    candidates.sort((a, b) => b.depthY - a.depthY);
    for (let item of candidates) {
        if (mx >= item.x && mx <= item.x + item.w && my >= item.y && my <= item.y + item.h) return item;
    }
    return null;
}

function mousePressed(event) {
    if (isAnyModalOpen()) return;
    // 💡 이번 눌림이 실제로 "클릭"인지(드래그가 아닌지) 판정할 시작 좌표 — 아래에서 어떤 조건으로
    // 함수가 일찍 return하더라도(사진이 포커스된 동안 등) 항상 갱신되어야 mouseReleased의
    // dist() 판정이 정확하다(예전엔 이 대입이 포커스 중 early-return 다음에 있어서, 포커스된
    // 동안 클릭해도 갱신이 안 되고 훨씬 이전 값이 남아있는 문제가 있었다).
    clickStartX = mouseX; clickStartY = mouseY;
    // 💡 이번 눌림을 스티커/메모장/캐릭터 등 "위에 있는" 다른 요소가 이미 처리했다면, mouseReleased가
    // 그 아래 깔린 사진까지 겹쳐서 열지 않도록 알려주는 신호 — 매 눌림마다 새로 초기화한다.
    suppressClickThisRelease = false;

    // 💡 사진이 포커스(확대)된 동안은 X/More 버튼 클릭, 그리고 다른 사진/플립북을 새로 여는 클릭만
    // mouseReleased에서 처리한다 — 캐릭터/스티커 드래그 시작 등 다른 상호작용을 전부 막는다
    // (닫히는 애니메이션 중엔 다시 허용).
    if (focusedBox && !isClosingFocus) {
        let fx = (mouseX - width / 2) / zoomLevel + width / 2;
        let fy = (mouseY - height / 2) / zoomLevel + height / 2;
        let hitClose = focusedBox._focusCloseBtnHit;
        let hitMore = focusedBox._focusMoreBtnHit;
        let onCloseBtn = hitClose && dist(fx, fy, hitClose.x, hitClose.y) < hitClose.r + 4;
        let onMoreBtn = hitMore && fx >= hitMore.x && fx <= hitMore.x + hitMore.w &&
                        fy >= hitMore.y && fy <= hitMore.y + hitMore.h;
        // 💡 X/More 버튼이 아니라 확대된 사진/플립북 위를 누르기 시작한 것이면, 길게-누름 판정을
        // 위한 타이머를 시작한다(실제 발동은 draw()의 매 프레임 체크에서 처리 — mousePressed는
        // 한 번만 호출되고 누르고 있는 동안 반복 호출되지 않는다).
        if (!onCloseBtn && !onMoreBtn && isMagnifiableFocusKind() && isClickInsideFocusedItem(fx, fy)) {
            photoMagnify.pressStartTime = millis();
            photoMagnify.triggered = false;
            photoMagnify.pressX = fx; photoMagnify.pressY = fy;
        }
        return false;
    }
    // 💡 사진 찍기 모드에서는 좌우 드래그 외의 모든 마우스 상호작용(캐릭터 클릭, 팝업 열기 등)을 막는다
    if (window.isPhotoMode) return false;
    // 💡 모드 토글/카메라 버튼 등 DOM UI를 클릭한 것이면 캔버스 클릭 로직(캐릭터 드래그 시작 등)을 시작하지 않는다
    if (isClickOnUIElement(event)) return;

    let zoomedMouseX = (mouseX - width / 2) / zoomLevel + width / 2;
    let zoomedMouseY = (mouseY - height / 2) / zoomLevel + height / 2;

    // 💡 1. 우클릭 시 연필 모드 토글 (다른 좌클릭 드래그 로직 무시)
    if (mouseButton === RIGHT) {
        if (pencilChar && typeof pencilChar.handleRightClick === 'function') {
            pencilChar.handleRightClick(zoomedMouseX, zoomedMouseY);
        }
        return false; // p5.js에서 기본 동작 차단
    }

    // 💡 doodle(스티커)은 항상 시각적으로 최상단이므로, 다른 캐릭터 클릭 판정보다 먼저 확인한다
    // (갤러리 모드에서는 애초에 숨겨져 있으므로 클릭 판정도 건너뛴다).
    if (!window.isGalleryMode) {
        for (let i = doodles.length - 1; i >= 0; i--) {
            if (doodles[i].pressed(zoomedMouseX, zoomedMouseY)) { suppressClickThisRelease = true; return false; }
        }
    }

    // 💡 메모장은 카드 몸통 어디를 클릭해도(그랩바/신호등 버튼 포함) 즉시 맨 앞으로 올라오고,
    // 그 상태는 다른 메모장을 클릭하기 전까지 유지된다 — 현재 "보이는" 위아래 순서(frontOrder로
    // 올려진 상태 포함) 기준으로 히트테스트해야, 방금 앞으로 올라온 메모장이 자기보다 원래
    // 뒤에 있던 다른 메모장 위에서도 정확히 클릭을 받는다.
    let memoHitOrder = memos.slice().sort((a, b) => {
        let ka = a.mwInstance.frontOrder > 0 ? (9000000 + a.mwInstance.frontOrder) : a.mwInstance.renderY;
        let kb = b.mwInstance.frontOrder > 0 ? (9000000 + b.mwInstance.frontOrder) : b.mwInstance.renderY;
        return kb - ka; // 내림차순 — 화면상 가장 위(나중에 그려지는 것)부터 먼저 히트테스트
    });
    for (let mItem of memoHitOrder) {
        let mw = mItem.mwInstance;
        if (mw.containsPoint(zoomedMouseX, zoomedMouseY)) {
            mw.bringToFront(++memoFrontCounter);
            // 💡 조약돌/박스는 항상 맨 뒤 레이어(y:-99999)에 그려져서(PebbleChar.js/BoxChar.js)
            // 메모장과 겹치면 시각적으로 항상 메모장 뒤에 깔린다 — 그래서 grab바/신호등처럼
            // "메모장 자신의" 진짜 인터랙션 영역을 누른 경우에만 클릭을 완전히 가로챈다(pressed()가
            // true). 카드 몸통의 나머지 빈 공간을 눌렀을 뿐이면 여기서 끝내지 않고 그대로 아래로
            // 흘려보내서, 메모장 밑에 깔린 조약돌/박스를 여전히 클릭해서 꺼낼 수 있게 한다 —
            // 이전엔 몸통 클릭도 무조건 가로채서 밑에 깔린 캐릭터를 못 꺼내는 버그가 있었다.
            if (mw.pressed(zoomedMouseX, zoomedMouseY)) {
                draggingMemoItem = mw.isDragging ? mw : null;
                suppressClickThisRelease = true;
                return false;
            }
            break; // 몸통 클릭 — 맨 앞으로는 올렸으니 다른(뒤에 깔린) 메모장은 더 검사하지 않는다
        }
    }

    let camWorldX = -offsetX + width / 2;
    let houseWorldX = house.cx - offsetX;
    let shiftHouseWorld = Math.round((camWorldX - houseWorldX) / loopWidth) * loopWidth;
    let localMouseXHouse = zoomedMouseX - shiftHouseWorld;

    // 💡 모바일 MAIN 모드: house는 세로 원통 위상 보정이 필요 없다(draw()와 동일한 이유 — applyDrag2D가
    // rawY를 카메라와 함께 직접 누적하므로 보정 없이도 항상 카메라 근처에 있음). 그대로 사용.
    let localMouseYHouse = zoomedMouseY;

    if (boxChar.checkPress(zoomedMouseX, zoomedMouseY)) { suppressClickThisRelease = true; return false; }
    if (pebble.checkPress(zoomedMouseX, zoomedMouseY)) { suppressClickThisRelease = true; return false; }
    if (letterChar.checkPress(localMouseXHouse, localMouseYHouse)) { suppressClickThisRelease = true; return false; }
    if (pencilChar.checkPress(zoomedMouseX, zoomedMouseY)) { suppressClickThisRelease = true; return false; }
    if (pencilChar.checkDoubleClickNavigate()) { suppressClickThisRelease = true; return false; }

    if (house.checkBubbleClick(localMouseXHouse, localMouseYHouse)) {
        let popup = document.getElementById('speech-popup');
        if (popup) popup.classList.remove('hidden');
        suppressClickThisRelease = true;
        return false;
    }

    // 💡 집 몸통(About) 클릭에 의한 페이지 이동(wip.html)은 여기서 즉시 하지 않는다 — 배경
    // 드래그(월드 패닝)를 시작하려는 프레스가 우연히 집 몸통 위에서 눌리면 드래그하기도 전에
    // 바로 페이지가 넘어가버렸다. mouseReleased()가 다른 모든 클릭 판정과 동일하게 "누른 자리와
    // 뗀 자리가 거의 같은지"(dist<5, 드래그가 아닌 진짜 클릭인지)까지 확인한 뒤에 이동한다.
}

function mouseReleased(event) {
    if (isAnyModalOpen()) return;
    // 💡 사진 찍기 모드에서는 좌우 드래그 외의 모든 마우스 상호작용(클릭으로 상세 모달 열기 등)을 막는다
    if (window.isPhotoMode) return false;

    // 💡 우클릭 릴리즈 시에는 갤러리 이미지 모달이 뜨는 현상 방지
    if (mouseButton === RIGHT) return false;

    let zoomedMouseX = (mouseX - width / 2) / zoomLevel + width / 2;
    let zoomedMouseY = (mouseY - height / 2) / zoomLevel + height / 2;

    // 💡 사진이 포커스(확대)된 동안은 X버튼/More버튼 클릭, 그리고 다른 사진/플립북을 새로 여는
    // 클릭만 반응하고 그 외 클릭(캐릭터 등)은 전부 무시한다.
    if (focusedBox && !isClosingFocus) {
        // 💡 손을 떼는 순간 돋보기(길게-누름 확대) 모드는 항상 종료 — 아래 어떤 클릭 동작이
        // 일어나든 관계없이 매 mouseUp마다 정리한다(실제 레벨 1.0 복귀 애니메이션은 draw()의
        // 매 프레임 lerp가 이어서 처리).
        let wasMagnifying = photoMagnify.triggered;
        photoMagnify.active = false;
        photoMagnify.triggered = false;
        photoMagnify.pressStartTime = 0;

        let hitClose = focusedBox._focusCloseBtnHit;
        let hitMore = focusedBox._focusMoreBtnHit;
        if (hitClose && dist(zoomedMouseX, zoomedMouseY, hitClose.x, hitClose.y) < hitClose.r + 4) {
            isClosingFocus = true;
        } else if (hitMore && zoomedMouseX >= hitMore.x && zoomedMouseX <= hitMore.x + hitMore.w &&
                   zoomedMouseY >= hitMore.y && zoomedMouseY <= hitMore.y + hitMore.h) {
            window.location.href = 'wip.html';
        } else if (!wasMagnifying && dist(clickStartX, clickStartY, mouseX, mouseY) < 5) {
            // 💡 X버튼을 누르지 않고 곧바로 다른 사진/플립북을 클릭한 경우 — 그 대상으로 포커스를
            // 즉시 전환한다. 지금 확대돼 있던 사진은 애니메이션 없이 바로 자연 상태로 정리하고,
            // 새 대상은 처음 클릭했을 때와 동일하게 화면 중앙으로 커지는 애니메이션을 새로 시작한다.
            // (방금 돋보기 확대를 하고 있었다면 "클릭"으로 취급하지 않는다.)
            let target = findFocusSwitchTarget(zoomedMouseX, zoomedMouseY);
            if (target) {
                resetCurrentFocusInstantly();
                openFocusOn(target.kind, target.ref);
            } else if (!isClickInsideFocusedItem(zoomedMouseX, zoomedMouseY)) {
                // 💡 다른 사진도 아니고 확대된 사진 자기 자신도 아닌 바깥(배경)을 클릭했으면,
                // X버튼을 누른 것과 동일하게 닫는다(흔한 라이트박스 UX).
                isClosingFocus = true;
            }
        }
        return false;
    }

    // 💡 드래그해서 놓는 순간에만 다른 캐릭터 히트박스(타원)와 겹치는지 확인해서 밀어냄
    let pebbleObstacles = [boxChar.getHitboxShape(), house.getHitboxShape()];
    let boxObstacles = [pebble.getHitboxShape(), house.getHitboxShape()];

    if (pebble.isDragging) pebble.checkRelease(pebbleObstacles);
    if (boxChar.isDragging) boxChar.checkRelease(zoomedMouseX, zoomedMouseY, boxObstacles);
    if (draggingMemoItem) { draggingMemoItem.released(); draggingMemoItem = null; }

    let hostCandidates = [
        { ref: pebble, anchor: pebble.getAttachAnchor() },
        { ref: boxChar, anchor: boxChar.getAttachAnchor() },
        // 💡 집: zBias:'top'을 줘서 붙었을 때 스티커가 집 몸체보다 위에 그려지도록 함(모자를 "씌우는" 느낌)
        { ref: house, anchor: house.getAttachAnchor(), radius: 110, zBias: 'top' }
    ];
    doodles.forEach(d => d.released(hostCandidates));

    // 💡 드래그 종료 처리는 위에서 이미 끝났으니, 여기서부터는 "클릭"으로 취급되는 로직이다.
    // DOM 버튼(모드 토글, 카메라 버튼 등) 위에서 발생한 mouseup이면 캔버스의 사진 클릭 판정으로 이어지지 않도록 막는다.
    if (isClickOnUIElement(event)) return;

    // 💡 스티커/메모장/캐릭터 등 위에 있는 요소가 이번 눌림을 이미 처리했다면(위 드래그 종료
    // 처리는 그대로 다 거친 뒤), 그 아래 깔린 사진/플립북까지 겹쳐서 함께 열리지 않도록 클릭
    // 판정만 건너뛴다(예: 메모장 최대화 버튼이 사진 위에 겹쳐 있을 때, 버튼을 눌렀는데 그 아래
    // 사진까지 같이 열리던 버그).
    if (suppressClickThisRelease) return false;

    if (dist(clickStartX, clickStartY, mouseX, mouseY) < 5) {

        boxChar.checkRelease(zoomedMouseX, zoomedMouseY, boxObstacles);
        pencilChar.checkRelease(zoomedMouseX, zoomedMouseY);

        // 💡 집 몸통(About) 클릭 — 누른 자리와 뗀 자리가 거의 같을 때만(이 if 블록 자체의 조건)
        // 유효한 클릭으로 본다. 뗀 시점에도 여전히 집 위에 있는지까지 다시 확인해서, 누른 뒤
        // 드래그로 다른 곳까지 갔다가 우연히 다시 집 위에서 손을 뗀 경우까지 걸러낸다.
        let camWorldXForHouse = -offsetX + width / 2;
        let houseWorldXForRelease = house.cx - offsetX;
        let shiftHouseWorldForRelease = Math.round((camWorldXForHouse - houseWorldXForRelease) / loopWidth) * loopWidth;
        let localMouseXHouseRelease = zoomedMouseX - shiftHouseWorldForRelease;
        // 💡 모바일 MAIN 모드는 house.rawY가 applyDrag2D 누적이 아니라(이번 세션에 갤러리와 동일한
        // 라이브 오프셋 방식으로 바꿈) 세로 위상 보정이 필요 없다 — mousePressed()와 동일하게 그대로 사용.
        let localMouseYHouseRelease = zoomedMouseY;
        if (house.checkBodyClick(localMouseXHouseRelease, localMouseYHouseRelease)) {
            window.location.href = 'wip.html';
            return false;
        }

        let clickableItems = [];
        
        if (!window.isGalleryMode) {
            for (let b of boxes) {
                // 💡 일반 사진(renderKind:'image')과 이미지 플립북은 포커스(확대) 애니메이션 대상 —
                // 명함/갤러리는 기존처럼 모달로 연다(kind:'media', 아래 참고).
                // 💡 히트박스 우선순위(요청 반영) — findFocusSwitchTarget()의 candidates와 동일한
                // 이유로, 도면과 다른 오브젝트가 겹칠 때 도면이 아닌 쪽의 히트박스를 먼저 잡는다.
                let hitDepthY = b.type === 'drawing' ? (-999999 + b.cy) : b.cy;
                clickableItems.push({
                    kind: 'photo',
                    x: b.x, y: b.y, w: b.w, h: b.h, depthY: hitDepthY,
                    ref: b
                });
            }
            for (let fb of flipbooks) {
                let fbBox = fb.fbInstance.getCollisionBox(fb._lastDrawX, fb._lastDrawY);
                if (fbBox) {
                    clickableItems.push({
                        kind: 'flipbookPhoto',
                        x: fbBox.x, y: fbBox.y, w: fbBox.w, h: fbBox.h, depthY: fbBox.cy,
                        ref: fb
                    });
                }
            }
            // 💡 타이핑 플립북은 사진 상세 모달이 아니라 link로 이동한다 — 완료 전 클릭은 무시되므로
            // (checkClick이 isComplete를 직접 확인) 여기서는 항목 자체와 draw 좌표만 넘겨둔다.
            for (let tf of typingFlipbooks) {
                let tfBox = tf.tfInstance.getCollisionBox(tf._lastDrawX, tf._lastDrawY);
                if (tfBox) {
                    clickableItems.push({
                        kind: 'typingFlipbook',
                        x: tfBox.x, y: tfBox.y, w: tfBox.w, h: tfBox.h, depthY: tfBox.cy,
                        tfInstance: tf.tfInstance, drawX: tf._lastDrawX, drawY: tf._lastDrawY
                    });
                }
            }
        } else {
            // 💡 GALLERY 모드도 MAIN 모드와 동일한 포커스(확대) 애니메이션을 쓴다 — 예전엔
            // openImageModal()로 여는 별도의(kind:'media') 모달이었다.
            for (let b of galleryItems) {
                // 💡 타일이 조약돌/박스/연필을 피해 밀려난 상태라면, 실제로 보이는(밀린)
                // 자리를 기준으로 클릭 판정해야 한다 — 안 그러면 화면에 안 보이는 원래 자리를
                // 클릭해야 열리는 어긋남이 생긴다.
                clickableItems.push({
                    kind: 'photo',
                    x: b.x + (b._charPushX || 0), y: b.y + (b._charPushY || 0), w: b.w, h: b.h, depthY: b.cy,
                    ref: b
                });
            }
        }

        // 💡 명함은 MAIN/GALLERY 모드 어디서든 항상 클릭 가능 — 다른 사진과 동일한 포커스
        // 시스템으로 연다(예전엔 별도 모달을 썼음).
        if (businessCard) {
            let cardBox = businessCard.getCollisionBox();
            clickableItems.push({
                kind: 'businessCard',
                x: cardBox.x, y: cardBox.y, w: cardBox.w, h: cardBox.h, depthY: cardBox.cy,
                ref: businessCard
            });
        }

        clickableItems.sort((a, b) => b.depthY - a.depthY);

        let clickedOnItem = false;
        let openedFocusView = false; // 💡 photo/flipbookPhoto/businessCard처럼 openFocusOn()으로 실제 포커스 화면을 연 경우만 true
        for (let item of clickableItems) {
            if (zoomedMouseX >= item.x && zoomedMouseX <= item.x + item.w &&
                zoomedMouseY >= item.y && zoomedMouseY <= item.y + item.h) {
                clickedOnItem = true;
                if (item.kind === 'typingFlipbook') {
                    if (item.tfInstance.checkClick(zoomedMouseX, zoomedMouseY, item.drawX, item.drawY) && item.tfInstance.link) {
                        window.open(item.tfInstance.link, '_blank', 'noopener');
                    }
                } else if (item.kind === 'photo') {
                    // 💡 모달 대신 포커스(확대) 애니메이션 시작 — openFocusOn()이 현재 자연 위치/크기를
                    // 시작값으로 시딩하고 "원래 있던 자리"도 저장해둔다.
                    openFocusOn('photo', item.ref);
                    openedFocusView = true;
                } else if (item.kind === 'flipbookPhoto') {
                    // 💡 일반 사진과 동일한 포커스 메커니즘 공유(openFocusOn 내부에서 fbInstance.scale을
                    // lerp로 직접 조작 — update()/getRenderItems()/getCollisionBox()가 전부 같은 scale을
                    // 참조해서 확대 중에도 시각 크기와 스크럽 범위가 항상 일치).
                    openFocusOn('flipbook', item.ref);
                    openedFocusView = true;
                } else if (item.kind === 'businessCard') {
                    openFocusOn('businessCard', item.ref);
                    openedFocusView = true;
                } else if (typeof openImageModal === 'function') {
                    openImageModal(item.srcPath, item.detailCaption);
                }
                break;
            }
        }

        // 💡 메모장이 최대화된 상태에서: (1) 빈 곳(메모장 몸통의 여백 포함 — 그랩바/버튼은
        // mousePressed 단계에서 이미 suppressClickThisRelease로 여기까지 오지도 않음)을 클릭/탭하면
        // 최대화를 원래 크기로 되돌린다(라이트박스를 바깥 클릭으로 닫는 것과 같은 흔한 UX).
        // (2) 다른 사진/플립북/명함을 클릭해 그 포커스 화면으로 전환한 경우에도, 그 메모장이
        // 화면을 계속 가리고 있지 않도록 함께 최소화한다 — typingFlipbook(링크 이동만 함, 포커스
        // 화면을 열지 않음)은 여기 해당 안 됨. 이제 모바일도 동일하게 적용(터치는 touchEnded()가
        // mouseReleased()를 직접 호출해 여기까지 그대로 들어옴).
        if (!clickedOnItem || openedFocusView) {
            let maximizedMemo = memos.find(m => m.mwInstance.isMaximized);
            if (maximizedMemo) maximizedMemo.mwInstance.toggleMaximize();
        }
    }
}

function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
    setupStrokeLayer();
    // 갤러리 모드의 5열 배치는 캔버스 폭 기준으로 계산되므로 창 크기가 바뀌면 다시 배치한다
    if (window.isGalleryMode) { buildFiniteGallery(); }
}