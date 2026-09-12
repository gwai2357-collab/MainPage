// js/CustomCursor.js
// 💡 hand_cursor_lines.js의 손 커서 데이터를 매 프레임 그린다. 정적 실루엣(PNG)을
// 고정 위치에 먼저 깔고, 그 위에 윤곽선(lines)의 각 점을 독립적으로 살짝 흔들어(boil 효과) 겹쳐
// 그린다 — 채움이 형태를 잡아주는 위에서 윤곽선만 꿈틀거려야 흔들림이 도드라져 보인다.
// 상태(어떤 손 모양) 선택은 main.js의 window.isCursorActive/isCursorHoveringUI/
// isCursorHoveringCanvas 전역 플래그를 읽는다. 반면 "지금 손 커서를 그려도 되는가"(글자
// 입력창 위인지)는 이벤트 플래그에 기대지 않고 매 프레임 document.elementFromPoint()로 직접
// 확인한다(draw() 참고) — mouseenter/mouseleave 부기 방식은 특정 상황에서 어긋날 수 있어
// 이쪽이 더 정확하다.
//
// 💡 인스턴스 모드로 동작한다(js/CursorOverlay.js가 `new CustomCursor(p)` 형태로 생성) — 메인
// 캔버스(sketch.js/wip.js, 전역 모드)와 z-index가 겹치지 않는 완전히 별도의 오버레이 캔버스에
// 그려야 모달/버튼 위에서도 항상 최상단에 보이기 때문. 그래서 createGraphics/image/mouseX 등
// 모든 p5 호출은 전역 함수가 아니라 생성자에서 받은 p5 인스턴스(this.p)를 통해 이뤄진다.

const HAND_BOIL_MIN_FRAMES = 6;
const HAND_BOIL_MAX_FRAMES = 8;
const HAND_BOIL_JITTER = 2.0; // 로컬좌표(rawWidth/Height 기준) 흔들림 폭

// 💡 화면에 표시할 손의 최대 높이(px). "openhand"(세 상태 중 rawHeight가 가장 큼, 160.61)를
// 기준으로 이 값 하나만으로 displayScale을 계산해서 세 상태 전부에 동일하게 적용한다.
// 상태별로 따로 계산하면 원본에서 작았던 손(주먹)이 화면에서 오히려 커지는 크기 역전이 생긴다.
const HAND_CURSOR_MAX_HEIGHT_PX = 30;

// 💡 윤곽선 두께(화면 표시 px 기준, displayScale과 무관하게 항상 이 굵기로 보이도록 역산해서 씀)
const HAND_STROKE_SCREEN_PX = 1.3;

// 💡 픽셀아트 느낌 — sketch.js가 색연필 낙서에 쓰는 strokeLayer/brushScale과 완전히 같은 원리다:
// 실제 표시 크기보다 훨씬 작은 저해상도 버퍼에 그린 뒤 noSmooth()(nearest-neighbor)로 확대해서
// 그리면, 확대된 결과물에 진짜 각진 "픽셀" 덩어리가 생긴다. 클수록 픽셀이 더 굵고 두드러진다.
const CURSOR_PIXEL_SCALE = 3.7;
// 저해상도 버퍼 한 변의 여유(표시 px 기준) — 두꺼운 stroke가 bbox 밖으로 삐져나오는 정도를 감안.
const CURSOR_BUFFER_MARGIN_PX = 50;

class CustomCursor {
    constructor(p) {
        this.p = p;
        this.displayScale = HAND_CURSOR_MAX_HEIGHT_PX / HAND_CURSOR_DATA['openhand'].rawHeight;

        // 💡 저해상도 버퍼: 세 상태 중 가장 큰(openhand) 높이 기준 정사각형이면 폭이 항상 더
        // 작은 나머지 상태·다른 상태들도 전부 여유 있게 담긴다. 버퍼의 "중심"을 손의 핫스팟으로
        // 삼아서, 나중에 이 버퍼를 화면에 (mouseX, mouseY) 중심으로 그리기만 하면 핫스팟이
        // 정확히 마우스 위치에 오도록 맞춘다.
        let displaySizeWithMargin = HAND_CURSOR_MAX_HEIGHT_PX + CURSOR_BUFFER_MARGIN_PX;
        this.bufferPx = Math.ceil(displaySizeWithMargin / CURSOR_PIXEL_SCALE);
        this.pixelBuffer = p.createGraphics(this.bufferPx, this.bufferPx);
        this.pixelBuffer.noSmooth();
        // 버퍼 안에서 쓰는 배율 — 전체적으로 raw좌표 → 화면px 배율(displayScale)과 동일한 결과가
        // 나오도록, 버퍼 해상도가 줄어든 만큼(CURSOR_PIXEL_SCALE로 나눔)만 미리 보정해둔다.
        this.bufferScale = this.displayScale / CURSOR_PIXEL_SCALE;

        // 💡 sketch.js의 loadImageCached()에 기대지 않고 자체적으로 로드한다 — 이 오버레이는
        // 메인 스케치가 아예 없는 페이지에서도 혼자 동작해야 하기 때문.
        this.pngCache = {}; // path -> p5.Image | null(로딩 중이거나 실패)

        this.boilData = {};
        for (let stateKey in HAND_CURSOR_DATA) {
            let state = HAND_CURSOR_DATA[stateKey];
            this._loadPng(state.lightPng);
            this._loadPng(state.darkPng);

            // 상태마다(pointer/openhand/fist) 완전히 독립된 boil 애니메이션 — 점 개수가 서로
            // 달라도 매칭시키지 않고 각자 자기 좌표셋 안에서만 흔들린다.
            this.boilData[stateKey] = state.lines.map(line => {
                return line.map(([x, y]) => ({
                    baseX: x, baseY: y,
                    curX: x, curY: y,
                    fromX: x, fromY: y,
                    toX: x, toY: y,
                    // 시작 타이머를 무작위로 흩어놔야 모든 점이 같은 박자로 "일제히 꿈틀"거리지 않고
                    // 점마다 제각각 흔들리는 것처럼 보인다.
                    timer: Math.floor(p.random(0, HAND_BOIL_MAX_FRAMES)),
                    duration: Math.floor(p.random(HAND_BOIL_MIN_FRAMES, HAND_BOIL_MAX_FRAMES + 1))
                }));
            });
        }
    }

    _loadPng(path) {
        if (!path || Object.prototype.hasOwnProperty.call(this.pngCache, path)) return;
        this.pngCache[path] = null;
        this.p.loadImage(
            path,
            img => { this.pngCache[path] = img; },
            () => { console.error('커스텀 커서 이미지 로드 실패:', path); }
        );
    }

    // 💡 화면에 그려지지 않는 상태도 매 프레임 계속 흔들어 둔다 — 상태 전환 순간 흔들림이
    // 처음부터(정적 좌표) 다시 시작하는 끊김 없이, 항상 자연스럽게 이어지도록.
    update() {
        for (let stateKey in this.boilData) {
            for (let line of this.boilData[stateKey]) {
                for (let pt of line) {
                    pt.timer++;
                    if (pt.timer >= pt.duration) {
                        pt.timer = 0;
                        pt.duration = Math.floor(this.p.random(HAND_BOIL_MIN_FRAMES, HAND_BOIL_MAX_FRAMES + 1));
                        pt.fromX = pt.curX; pt.fromY = pt.curY;
                        pt.toX = pt.baseX + this.p.random(-HAND_BOIL_JITTER, HAND_BOIL_JITTER);
                        pt.toY = pt.baseY + this.p.random(-HAND_BOIL_JITTER, HAND_BOIL_JITTER);
                    }
                    let t = pt.timer / pt.duration;
                    pt.curX = this.p.lerp(pt.fromX, pt.toX, t);
                    pt.curY = this.p.lerp(pt.fromY, pt.toY, t);
                }
            }
        }
    }

    getCurrentStateKey() {
        if (window.isCursorActive) return 'fist';
        if (window.isCursorHoveringUI || window.isCursorHoveringCanvas) return 'pointer';
        return 'openhand';
    }

    // 💡 지금 마우스 바로 아래(mouseX, mouseY)에 있는 DOM 요소가 글자 입력창(input/textarea/
    // contenteditable)인지 직접 물어본다 — 이 경우에만 손 커서를 건너뛰어 진짜 텍스트 커서
    // (I-beam)가 보이게 한다. 그 외에는(캔버스/버튼/모달 등 어디든) 항상 손 커서를 그린다.
    // mouseenter/mouseleave 이벤트 부기 방식은 특정 상황에서 어긋날 수 있어, 매 프레임 이렇게
    // 직접 확인하는 쪽이 훨씬 안정적이다.
    isOverTextInput() {
        if (typeof document.elementFromPoint !== 'function') return false; // 지원 안 하면 기존처럼 항상 그림
        let topEl = document.elementFromPoint(this.p.mouseX, this.p.mouseY);
        if (!topEl) return false;
        return topEl.tagName === 'INPUT' || topEl.tagName === 'TEXTAREA' || !!topEl.isContentEditable;
    }

    // 💡 CursorOverlay.js가 만든, 메인 캔버스와 완전히 분리된 전용 오버레이 캔버스에 매 프레임
    // 그린다 — 화면 고정 크기·항상 최상단이 이미 그 캔버스 자체의 속성(fixed + 최상단 z-index)이라
    // 여기서는 신경 쓸 필요가 없다. 글자 입력창 위일 때만 스스로 판단해서 손 커서를 건너뛴다
    // (input/textarea는 CSS가 이미 진짜 텍스트 커서를 보여준다) — 호출부는 그냥 매 프레임
    // update()/draw()만 불러주면 된다.
    draw() {
        if (window.isTouchDevice) return; // 터치 기기는 지속되는 커서 개념이 없음
        if (this.isOverTextInput()) return;

        let stateKey = this.getCurrentStateKey();
        let state = HAND_CURSOR_DATA[stateKey];
        let lineTrackers = this.boilData[stateKey];
        let pad = state.pngPad;
        let pngPath = window.isDarkMode ? state.darkPng : state.lightPng;
        let img = this.pngCache[pngPath];
        let strokeColor = window.isDarkMode ? 255 : 0;
        // 💡 stroke는 버퍼 변환(bufferScale) 아래에서 그려지므로, "화면에서 몇 px로 보일지"를
        // 역산해서 raw좌표 단위로 넘긴다 — bufferScale * CURSOR_PIXEL_SCALE === displayScale이라
        // 버퍼 해상도를 얼마로 잡든 최종 화면 두께는 항상 HAND_STROKE_SCREEN_PX로 일정하다.
        let strokeWeightRaw = HAND_STROKE_SCREEN_PX / this.displayScale;

        // 1단계: 저해상도 버퍼에 그린다 (버퍼 중심 = 손의 핫스팟)
        let buf = this.pixelBuffer;
        let half = this.bufferPx / 2;
        buf.clear();
        buf.push();
        buf.translate(half, half);
        buf.scale(this.bufferScale);
        buf.translate(-state.hotspotLocal[0], -state.hotspotLocal[1]);

        // 정적 채움(PNG) — 흔들리지 않는 고정 실루엣. PNG는 raw bbox 주위로 pngPad만큼 여백을
        // 두고 내보내졌으므로, (-pad,-pad) 위치에 (rawWidth+2pad, rawHeight+2pad) 크기로 그려야
        // lines 좌표계(원점 = raw bbox 좌상단)와 정확히 겹친다.
        if (img && img.width > 1) {
            buf.imageMode(this.p.CORNER);
            buf.image(img, -pad, -pad, state.rawWidth + pad * 2, state.rawHeight + pad * 2);
        }

        // 그 위에 흔들리는 윤곽선(lines)
        buf.noFill();
        buf.stroke(strokeColor);
        buf.strokeWeight(strokeWeightRaw);
        buf.strokeJoin(this.p.ROUND);
        buf.strokeCap(this.p.ROUND);
        for (let line of lineTrackers) {
            buf.beginShape();
            for (let pt of line) {
                buf.vertex(pt.curX, pt.curY);
            }
            buf.endShape();
        }
        buf.pop();

        // 2단계: 저해상도 버퍼를 noSmooth()로 확대해서 오버레이 캔버스에 그린다 — 이 nearest-neighbor
        // 확대가 실제 "픽셀화"를 만드는 지점이다(sketch.js의 strokeLayer 합성과 동일한 패턴).
        let p = this.p;
        p.push();
        p.noSmooth();
        p.imageMode(p.CENTER);
        p.image(buf, p.mouseX, p.mouseY, this.bufferPx * CURSOR_PIXEL_SCALE, this.bufferPx * CURSOR_PIXEL_SCALE);
        p.smooth();
        p.pop();
    }
}
