// js/LiquidText.js
// 💡 실험: 사진처럼 사이드마다 다른 스크롤 배율(scrollFactor)을 갖지 않고, 드래그량 그대로(1:1)
// 움직이는 긴 글 블록. 사진/플립북/명함/캐릭터/메모장은 각자 다른 속도로 움직이니 스크롤을
// 계속하면 필연적으로 이 글의 칼럼과 그것들의 위치가 겹치는 순간이 생긴다.
//
// 2차 버전: "줄 전체를 통째로 막힘 처리"하는 대신, 한 줄(행) 높이만큼의 가로 밴드마다 그 밴드와
// 실제로 겹치는 장애물의 가로 구간만 피해서 그 줄의 시작 X와 사용 가능한 폭을 다시 계산한다
// (CSS shape-outside/float처럼 사진 옆으로 글이 파고드는 그림) — 장애물 히트박스는 그대로
// 직사각형(정방형이어도 무방)이고, 텍스트 쪽에서 "겹치는 시점에" 매 줄마다 계산하는 방식이라
// 장애물 쪽 로직은 전혀 안 건드려도 된다.
//
// 3차 버전: 한 줄에서 "가장 넓은 빈 구간 하나"만 쓰지 않고, 그 줄에 남는 빈 구간 전부(폭이
// 최소치 이상인 것)를 왼쪽부터 순서대로 채운다 — 장애물이 줄 중간에 있으면 그 좌우 양쪽에
// 동시에 글이 흐르게 되어, 장애물을 도넛처럼 완전히 둘러싸는 모양이 나온다. 장애물 종류를
// 가리지 않고 동일하게 적용되므로 사진뿐 아니라 캐릭터(집/조약돌/박스) 주변도 똑같이 감싼다.

const LIQUID_TEXT_FONT_SIZE = 15;
const LIQUID_TEXT_LINE_HEIGHT = LIQUID_TEXT_FONT_SIZE * 1.6;
const LIQUID_TEXT_OBSTACLE_PADDING = 20; // 장애물 가장자리와 텍스트 사이 여백
const LIQUID_TEXT_MIN_SEGMENT_WIDTH = 90; // 이보다 좁은 빈 구간은 "글자 놓을 자리 없음"으로 취급해 그 줄을 건너뜀

class LiquidText {
    // fontSize: 생략하면 LIQUID_TEXT_FONT_SIZE(데스크톱 기본값) — 모바일 경량판이 살짝 더 작은
    // 글자 크기를 쓰고 싶을 때만 개별 인스턴스에 값을 넘긴다(줄 높이도 그 글자 크기에 맞춰 같이 줄어든다).
    constructor(x, y, w, columnHeight, text, fontSize) {
        this.rawX = x; // 칼럼 중심의 world X — sketch.js가 loopWidth 위상 보정을 적용해 매 프레임 renderX로 변환
        this.rawY = y; // 칼럼 상단의 world Y
        this.w = w;    // 칼럼 전체 폭 — 장애물이 없으면 이 폭 전체를 쓰고, 겹치면 그만큼 줄어든다
        this.columnHeight = columnHeight;
        this.text = text;
        this.fontSize = fontSize || LIQUID_TEXT_FONT_SIZE;
        this.lineHeight = this.fontSize * 1.6;
        this.words = null; // 지연 초기화 — '\n'을 문단 구분 토큰으로 포함한 평평한 단어 배열

        // 매 프레임 sketch.js가 채워주는 실제 화면 위치("현재 화면 위치")
        this.renderX = x;
        this.renderY = y;
    }

    // drawX/drawY: 이번 프레임 월드 스크롤이 반영된 칼럼의 중심X/상단Y. 사진과 달리 별도의
    // scrollFactor 곱셈 없이 그대로(1:1) 받는다 — 그게 이 실험의 핵심(속도차 유발).
    update(drawX, drawY) {
        this.renderX = drawX;
        this.renderY = drawY;
    }

    getCollisionBox() {
        return {
            x: this.renderX - this.w / 2, y: this.renderY, w: this.w, h: this.columnHeight,
            cx: this.renderX, cy: this.renderY + this.columnHeight / 2
        };
    }

    _ensureWords() {
        if (this.words) return;
        let tokens = [];
        (this.text || '').split('\n').forEach((paragraph, i) => {
            if (i > 0) tokens.push('\n'); // 문단 구분을 강제 줄바꿈 토큰으로 흐름 속에 끼워 넣는다
            paragraph.split(' ').forEach(w => { if (w.length > 0) tokens.push(w); });
        });
        this.words = tokens;
    }

    // obstacles: [{yTop, yBottom, getXRangeAtY(y)}, ...] 화면 절대좌표. 이 칼럼 근처뿐 아니라
    // 화면에 있는 모든 장애물을 통째로 넘겨도 된다 — 아래에서 줄(행) 단위로 알아서 걸러 쓴다.
    // getXRangeAtY(y)는 회전된 장애물(사진)이면 그 y에서 실제로 걸리는 가로 범위를 그때그때
    // 다시 계산해 돌려준다 — 그래서 줄마다 값이 달라지며 대각선 경계가 생긴다.
    getRenderItems(obstacles) {
        this._ensureWords();
        return [{
            y: 40000000, // 사진/플립북(자연 상태)보다는 위, 포커스 확대 UI(50000000)보다는 아래
            render: () => this._draw(obstacles)
        }];
    }

    _draw(obstacles) {
        let colLeft = this.renderX - this.w / 2;
        let colRight = this.renderX + this.w / 2;
        let colTop = this.renderY;
        let colBottom = this.renderY + this.columnHeight;
        let pad = LIQUID_TEXT_OBSTACLE_PADDING;

        push();
        noStroke();
        fill(window.isDarkMode ? 225 : 45, 235);
        textSize(this.fontSize);
        textAlign(LEFT, TOP);
        // 💡 화이트(라이트) 모드에서 살짝 두껍게(요청 반영) — 흰 배경 위 가는 글자는 대비가
        // 약해 보이는 느낌이 있어서, 다크모드는 기존 그대로 두고 라이트모드만 BOLD로 그린다.
        textStyle(window.isDarkMode ? NORMAL : BOLD);

        let wordIdx = 0;
        let y = colTop;
        while (y + this.lineHeight <= colBottom && wordIdx < this.words.length) {
            if (this.words[wordIdx] === '\n') { wordIdx++; continue; } // 문단 구분자는 줄을 소비하지 않고 그냥 건너뜀

            // 1. 이 줄(행)의 세로 밴드와 실제로 겹치는 장애물만 골라, 패딩을 더한 가로 구간을 모은다.
            let rowTop = y, rowBottom = y + this.lineHeight;
            let rowCenterY = (rowTop + rowBottom) / 2;
            let blocks = [];
            for (let o of obstacles) {
                if (o.yTop - pad < rowBottom && o.yBottom + pad > rowTop) {
                    // 💡 축 정렬 장애물은 항상 같은 값, 회전된 사진은 "이 줄의 세로 중앙"에서 실제로
                    // 걸리는 가로 범위를 다시 계산해서 돌려준다 — 줄마다 다른 값이 나오면서 여러 줄에
                    // 걸쳐 계단식 대각선 경계가 만들어진다.
                    let xr0 = o.getXRangeAtY(rowCenterY);
                    if (!xr0) continue; // 회전 때문에 이 줄의 정중앙에서는 실제로 안 걸치는 경우
                    let xl = max(colLeft, xr0[0] - pad);
                    let xr = min(colRight, xr0[1] + pad);
                    if (xr > xl) blocks.push([xl, xr]);
                }
            }

            // 2. [colLeft, colRight]에서 blocks를 빼고 남는 빈 구간 "전부"(너무 좁은 건 제외)를
            // 왼쪽부터 순서대로 이번 줄의 실제 가로 영역들로 쓴다 — 장애물이 줄 한가운데 있으면
            // 그 좌우 양쪽 구간에 전부 글이 채워지며 장애물을 도넛처럼 둘러싸는 모양이 된다.
            let segments = this._freeSegments(colLeft, colRight, blocks);

            if (segments.length === 0) {
                y += this.lineHeight; // 이 줄엔 글자 놓을 자리가 없음 — 건너뛰고 다음 줄로
                continue;
            }

            // 3. 왼쪽 구간부터 차례로, 이번 줄에 실제로 쓸 수 있는 폭(seg)에 맞춰 단어를 그리디하게
            // 채운다 — 한 구간이 다 차면(또는 단어가 더 안 들어가면) 다음 구간으로 이어서 계속
            // 같은 단어 흐름을 채워나간다.
            for (let seg of segments) {
                if (wordIdx >= this.words.length || this.words[wordIdx] === '\n') break; // 이번 줄에 더 채울 텍스트가 없음

                let segWidth = seg[1] - seg[0];
                let lineWords = [];
                let lineText = '';
                while (wordIdx < this.words.length) {
                    let word = this.words[wordIdx];
                    if (word === '\n') { if (lineText.length > 0) break; wordIdx++; continue; }
                    let candidate = lineText.length === 0 ? word : lineText + ' ' + word;
                    if (textWidth(candidate) > segWidth && lineText.length > 0) break;
                    lineText = candidate;
                    lineWords.push(word);
                    wordIdx++;
                }
                // 💡 우측 끝을 깔끔한 세로선으로 맞추기 위한 양쪽 정렬 — 이 구간 다음에도 텍스트가
                // 더 남아있는(문단이 안 끝난) 경우에만 적용한다. 전체 텍스트의 진짜 마지막 구간은
                // 일반 인쇄물처럼 그냥 왼쪽 정렬로 자연스럽게 짧게 끝낸다.
                let hasMoreText = wordIdx < this.words.length && this.words[wordIdx] !== '\n';
                if (lineWords.length > 1 && hasMoreText) {
                    let wordsWidth = lineWords.reduce((sum, w) => sum + textWidth(w), 0);
                    let gapCount = lineWords.length - 1;
                    let gap = (segWidth - wordsWidth) / gapCount;
                    let x = seg[0];
                    for (let w of lineWords) {
                        text(w, x, y);
                        x += textWidth(w) + gap;
                    }
                } else if (lineText.length > 0) {
                    text(lineText, seg[0], y);
                }
            }
            y += this.lineHeight;
        }
        pop();
    }

    // [left,right] 구간에서 blocks(겹치거나 붙어있으면 병합)를 뺀 나머지 조각들을 왼쪽→오른쪽
    // 순서로 전부 반환한다(최소 폭보다 좁은 조각은 제외) — 장애물 양옆 모두에 글을 채우기 위함.
    _freeSegments(left, right, blocks) {
        if (blocks.length === 0) return [[left, right]];
        blocks.sort((a, b) => a[0] - b[0]);
        let merged = [];
        for (let b of blocks) {
            let last = merged[merged.length - 1];
            if (last && b[0] <= last[1]) last[1] = max(last[1], b[1]);
            else merged.push([b[0], b[1]]);
        }
        let segments = [];
        let cursor = left;
        for (let m of merged) {
            if (m[0] > cursor) segments.push([cursor, m[0]]);
            cursor = max(cursor, m[1]);
        }
        if (cursor < right) segments.push([cursor, right]);
        return segments.filter(s => s[1] - s[0] >= LIQUID_TEXT_MIN_SEGMENT_WIDTH);
    }
}
