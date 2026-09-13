// js/Flipbook.js

// 💡 플립북 프레임의 세로 크기가 화면 세로 길이의 이 비율을 넘지 않도록 제한한다 — 프레임
// 원본 이미지가 고해상도면 scale(기존엔 baseDim과 무관한 고정 보너스값)만으로 크기를 정할 때
// 화면을 거의 다 채울 만큼 과도하게 커질 수 있었다. 가로/세로 비율은 그대로 유지한 채
// 세로만 이 상한에 맞춰 축소한다.
const FLIPBOOK_MAX_HEIGHT_RATIO = 0.8;
// 💡 세로만 제한하면 가로로 넓은(와이드) 프레임은 세로가 상한 안에 들어와도 가로 폭이 화면을
// 넘어설 수 있다(모바일 실기기에서 확인) — 가로도 동일한 방식으로 상한을 둔다.
const FLIPBOOK_MAX_WIDTH_RATIO = 0.85;
// 💡 프레임을 "센터 인덱스 바로 옆(±1)"만 미리 불러두면, 사용자가 그보다 빠르게 스크러빙할 때
// 아직 도착 안 한 프레임 자리가 순간 검게 비어 보이는 깜빡임이 있었다(요청으로 확인) — 앞뒤로
// 더 넉넉하게 미리 요청해서 그 여유를 늘린다. 첫 로드 시점(_ensureFramesLoaded(0), 이 파라미터
// 없이 기본값을 쓰는 호출)에도 그대로 적용돼, 청크가 생성되는 순간 프레임 0 하나만이 아니라
// 처음 몇 장을 한꺼번에 미리 받아두는 효과도 같이 얻는다.
const FLIPBOOK_PRELOAD_RADIUS = 3;
// 💡 PC 감도(요청 반영, 모바일 updateByScrollY와 동일한 방식) — 1보다 크면 프레임이 넘어가는 데
// 필요한 실제 마우스 이동 거리가 그만큼 늘어난다(=덜 민감해짐). 기준 구간(item 자신의 폭) 자체를
// 이 배율만큼 넓혀서 구현 — 화면 폭을 벗어난 마우스 위치는 constrain()이 양 끝 프레임으로 눌러준다.
const FLIPBOOK_SCRUB_SENSITIVITY = 1.8;

class Flipbook {
    constructor(x, y, scale = 1.0) {
        this.rawX = x;
        this.y = y;
        this.scale = scale;
        this.frames = [];
        this.currentFrame = 0;
        // 💡 지연 로딩용 — 실제 경로 목록(frames와 인덱스가 대응)과, 이미 요청(로드 시작)한
        // 인덱스 표시. sketch.js의 generateChunk()가 채워준다. 청크가 생성되는 즉시 처음 몇 장
        // (FLIPBOOK_PRELOAD_RADIUS만큼)을 미리 요청해두고, 나머지는 실제로 그 프레임 근처를
        // 스크러빙할 때 그때그때 _ensureFramesLoaded()로 요청한다.
        this.framePaths = [];
        this._framesRequested = [];

        // 데이터 속성들
        this.srcPath = "";
        this.caption = "";
        this.detailCaption = "";
        this.scrollFactor = 1.0;
    }

    // 💡 centerIndex 근처(앞뒤 radius개)의 프레임 중, 아직 로드도 요청도 안 된 것만 그때
    // loadImageCached()로 요청한다 — 이미 요청됐거나(로딩 중/완료) 로드가 끝난 프레임은 건너뛴다.
    // loadImageCached() 자체도 pendingImageLoads로 중복 로드를 막지만, 매 프레임 호출되는
    // update()/updateByScrollY()에서 매번 다시 부르면 콜백 배열만 불필요하게 계속 쌓이므로
    // 인스턴스 쪽에서도 한 번 요청한 인덱스는 다시 요청하지 않도록 막아둔다.
    _ensureFramesLoaded(centerIndex, radius = FLIPBOOK_PRELOAD_RADIUS) {
        if (!this.framePaths || this.framePaths.length === 0) return;
        for (let idx = centerIndex - radius; idx <= centerIndex + radius; idx++) {
            if (idx < 0 || idx >= this.framePaths.length) continue;
            if (this.frames[idx] || this._framesRequested[idx]) continue;
            this._framesRequested[idx] = true;
            let path = this.framePaths[idx];
            loadImageCached(path, img => { this.frames[idx] = img; });
        }
    }

    // 💡 img.width/height * this.scale이 화면 세로의 FLIPBOOK_MAX_HEIGHT_RATIO를 넘으면, 그 비율만큼
    // 가로/세로를 동시에 눌러서(종횡비 유지) 세로가 상한 안에 들어오게 한다 — update()/updateByScrollY()
    // (스크러빙 범위), getRenderItems()(실제 렌더 크기), getCollisionBox()(장애물/클릭 판정)가 전부
    // 이 함수를 통해 동일한 크기를 쓰므로 시각적 크기와 판정 크기가 항상 일치한다.
    _getDisplaySize(img) {
        let w = img.width * this.scale;
        let h = img.height * this.scale;
        let maxH = (typeof height === "number") ? height * FLIPBOOK_MAX_HEIGHT_RATIO : Infinity;
        let maxW = (typeof width === "number") ? width * FLIPBOOK_MAX_WIDTH_RATIO : Infinity;
        // 💡 세로/가로 중 더 강하게 줄여야 하는(비율이 더 작은) 쪽 기준으로 종횡비를 유지한 채 함께 축소.
        let capRatio = Math.min(1, maxH / h, maxW / w);
        if (capRatio < 1) {
            w *= capRatio;
            h *= capRatio;
        }
        return { w, h };
    }

    // mx: 마우스 X 좌표, drawX: 스크롤과 시차가 모두 적용된 최종 화면상의 X 좌표
    update(mx, drawX) {
        if (this.frames.length > 0 && this.frames[0]) {
            let img = this.frames[0];
            let currentWidth = this._getDisplaySize(img).w * FLIPBOOK_SCRUB_SENSITIVITY;

            let startX = drawX - currentWidth / 2;
            let endX = drawX + currentWidth / 2;

            let constrainedMx = constrain(mx, startX, endX);
            let index = floor(map(constrainedMx, startX, endX, 0, this.frames.length));

            this.currentFrame = constrain(index, 0, this.frames.length - 1);
            this._ensureFramesLoaded(this.currentFrame);
        }
    }

    // 💡 포커스(확대) 중 전용 넘김 — 평소처럼 "항목의 좌우 끝"에 프레임을 매핑하면, 포커스를 여는
    // 순간 커서가 이미 항목 한가운데에 있어서 첫 프레임이 아니라 중간 프레임부터 보이게 된다.
    // 그래서 포커스를 연 시점의 커서 X(anchorX)를 첫 프레임(0)의 기준점으로 삼고, 거기서 오른쪽으로
    // 갈수록 다음 프레임으로 넘어가게 한다(왼쪽으로 가면 다시 첫 프레임으로 돌아온다).
    // travel(전 프레임을 다 훑는 데 필요한 이동 거리)은 평소 감도와 같게 두되, 화면 오른쪽 끝까지의
    // 남은 거리보다 길면 그만큼 좁혀서 — 오른쪽 가장자리에서 열어도 끝 프레임까지 닿을 수 있게 한다.
    updateFromAnchor(mx, anchorX) {
        if (this.frames.length > 0 && this.frames[0]) {
            let img = this.frames[0];
            let ideal = this._getDisplaySize(img).w * FLIPBOOK_SCRUB_SENSITIVITY;
            let room = (typeof width === "number") ? Math.max(width - 20 - anchorX, 0) : ideal;
            let travel = Math.max(Math.min(ideal, room), 120);

            let constrainedMx = constrain(mx, anchorX, anchorX + travel);
            let index = floor(map(constrainedMx, anchorX, anchorX + travel, 0, this.frames.length));

            this.currentFrame = constrain(index, 0, this.frames.length - 1);
            this._ensureFramesLoaded(this.currentFrame);
        }
    }

    // 💡 모바일 전용: 마우스 위치가 아니라, 이 항목이 화면 세로 1/2선(가운데)을 지나가는 정도로
    // 넘김 인덱스를 정한다 — 스크롤해서 항목이 화면 중앙을 통과하는 동안 gif가 넘어간다.
    // drawY: 스크롤이 적용된 이 항목의 현재 화면상 Y 좌표(세로 이동축).
    // 💡 감도(요청 반영) — 1보다 크면 프레임이 넘어가는 데 필요한 실제 스크롤 거리가 그만큼
    // 늘어난다(=덜 민감해짐). 기준 구간(item 자신의 높이) 자체를 이 배율만큼 넓혀서 구현.
    updateByScrollY(drawY) {
        if (this.frames.length > 0 && this.frames[0]) {
            const MOBILE_FLIPBOOK_SCRUB_SENSITIVITY = 1.4;
            let img = this.frames[0];
            let currentHeight = this._getDisplaySize(img).h * MOBILE_FLIPBOOK_SCRUB_SENSITIVITY;
            let mid = height / 2;

            // 항목이 화면 아래쪽에서 중앙선으로 올라오기 시작하는 지점(startY, index=0)부터
            // 중앙선을 지나 위로 완전히 빠져나가는 지점(endY, index=마지막)까지를 기준으로 삼는다.
            let startY = mid + currentHeight / 2;
            let endY = mid - currentHeight / 2;

            let constrainedY = constrain(drawY, endY, startY);
            let index = floor(map(constrainedY, startY, endY, 0, this.frames.length));

            this.currentFrame = constrain(index, 0, this.frames.length - 1);
            this._ensureFramesLoaded(this.currentFrame);
        }
    }

    // drawY를 생략하면(데스크탑) 기존처럼 고정된 this.y를 그대로 쓴다.
    // captionText: 일반 이미지(boxes)와 동일하게 우하단에 캡션을 표시하기 위한 값(없으면 생략).
    // magnify: 포커스 중 길게-누름 돋보기 상태({level, u, v}) — level이 1보다 크면 그 지점(u,v를
    // 0~1 비율로 받음)을 중심으로 원본의 일부만 잘라서 같은 자리에 채워 그린다(일반 사진의
    // photoMagnify와 동일한 방식). 없으면 기존처럼 프레임 전체를 그린다.
    getRenderItems(drawX, drawY = this.y, captionText = "", magnify = null) {
        return [{
            y: drawY,
            render: () => {
                if (this.frames.length > 0 && this.frames[this.currentFrame]) {
                    let img = this.frames[this.currentFrame];
                    let { w, h } = this._getDisplaySize(img);
                    push();
                    imageMode(CENTER);
                    if (magnify && magnify.level > 1.001) {
                        let lvl = magnify.level;
                        let sw = img.width / lvl;
                        let sh = img.height / lvl;
                        let sx = constrain(magnify.u * img.width - sw / 2, 0, img.width - sw);
                        let sy = constrain(magnify.v * img.height - sh / 2, 0, img.height - sh);
                        image(img, drawX, drawY, w, h, sx, sy, sw, sh);
                    } else {
                        image(img, drawX, drawY, w, h);
                    }
                    if (captionText && captionText.trim() !== "") {
                        fill(window.isDarkMode ? 235 : 51); noStroke(); textSize(13); textAlign(RIGHT, TOP);
                        text(captionText, drawX + w / 2, drawY + h / 2 + 8);
                    }
                    pop();
                }
            }
        }];
    }

    getCollisionBox(drawX, drawY = this.y) {
        if (this.frames.length > 0 && this.frames[0]) {
            let img = this.frames[0];
            let { w, h } = this._getDisplaySize(img);

            return {
                x: drawX - w / 2,
                y: drawY - h / 2,
                w: w,
                h: h,
                cx: drawX,
                cy: drawY
            };
        }
        return null;
    }
}