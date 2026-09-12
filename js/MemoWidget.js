// js/MemoWidget.js
// 💡 '메모장' 카드 — 사진/플립북과 동일하게 mainDisplayPool에서 일정 확률로 뽑혀 청크에 배치되는
// MAIN 전용 콘텐츠(sketch.js의 generateChunk() 'memo' 분기 참고). 매 프레임 "원래 있어야 할"
// 위치(월드 좌표 기준, 스크롤에 따라 계속 갱신됨)는 sketch.js가 drawX/drawY로 계산해서 넘겨준다.
//
// 상단 바 전체가 그랩 가능한 영역(드래그해서 옮길 수 있음) — 닫기(X)/최대화(□) 아이콘은 원
// 배경 없이 선으로만 그려진다. 평소엔 흰색 아이콘 위에 어두운 바 배경, 그랩바를 호버하면 바
// 배경이 흰색으로 반전되고 그때 아이콘 획도 대비를 위해 검은색으로 바뀐다. 그랩바를 드래그하면
// 자유롭게 움직이다 놓는 순간 원래 자리로 부드럽게 되돌아온다(오버슈트/진동 없는 단순 감쇠 —
// lerp로 편차를 0으로 수렴). 최대화 버튼은 화면 중앙을 향해 커지도록 토글한다. 평소엔 제자리에
// 완전히 고정되어 있고(뜨는 애니메이션 없음), 그랩바를 놓쳤을 때만 위 감쇠로 복귀한다. 카드/상단
// 바 모두 모서리를 둥글리지 않은 순수 직사각형이다.
//
// 카드 내용이 카드 높이를 넘치면, 카드 위에서 마우스 휠로 내용만 스크롤할 수 있다(sketch.js가
// currentlyHoveredMemo를 통해 mouseWheel() 이벤트를 이 위젯의 handleWheel()로 넘겨주고, 그동안
// 사이트 전체 스크롤/줌은 가로채여 멈춘다). 호버 중에는 우측 안쪽에 스크롤 진행도를 보여주는
// 얇은 세로 막대(스크롤바)가 나타난다 — 막대 길이는 "보이는 비율", 위치는 "읽은 위치"에 비례.

const MEMO_TEXT_SIZE = 13;
const MEMO_LINE_HEIGHT = MEMO_TEXT_SIZE * 1.5;
const MEMO_PADDING = 12;
const MEMO_GRAB_BAR_HEIGHT = 28;
const MEMO_BUTTON_RADIUS = 11; // 💡 원 배경은 안 그리지만, 클릭 판정 반경 기준으로는 계속 쓴다
const MEMO_BUTTON_GAP = 25; // 💡 중심 간 간격
const MEMO_SCROLLBAR_WIDTH = 4;

class MemoWidget {
    constructor(x, y, w, h, text) {
        this.text = text;

        // 💡 "평소" 크기 — 최대화 애니메이션의 복귀 목표값. this.w/this.h는 애니메이션 중 실제로
        // 변하는 값이라 원본을 따로 보관해둔다.
        this.baseW = w;
        this.baseH = h;
        this.w = w;
        this.h = h;

        this.grabBarHeight = MEMO_GRAB_BAR_HEIGHT;

        this.isClosed = false;
        this.isMaximized = false;
        this._isGrabBarHovered = false; // 💡 그랩바 호버 시 상단 바 반전 상태 — update()가 매 프레임 갱신

        // 💡 클릭하면 즉시 맨 앞으로 오고, 다른 메모장을 클릭하기 전까지 그 상태가 유지된다 —
        // 0이면 "특별히 앞으로 올려진 적 없음"(평소 y-정렬을 그대로 씀). sketch.js가 클릭 시
        // bringToFront()로 전역 증가 카운터 값을 넣어준다 — 값이 클수록 더 최근에 클릭된 것이라
        // 여러 메모장을 번갈아 클릭해도 항상 "가장 최근에 클릭한 것"이 제일 위에 남는다.
        this.frontOrder = 0;

        // 💡 카드 내용 스크롤(텍스트가 카드 높이를 넘칠 때만 의미 있음)
        this.contentScrollY = 0;
        this._maxScrollY = 0;
        this.scrollbarAlpha = 0; // 호버 시에만 서서히 나타남
        this.isHoveringSelf = false;

        this.isDragging = false;
        this.dragOffsetX = 0; this.dragOffsetY = 0;
        this.dragCurrentX = 0; this.dragCurrentY = 0; // 드래그 중 실제 표시 위치
        this.springOffsetX = 0; this.springOffsetY = 0; // 제자리로부터 남은 편차 (드래그 종료/최대화 해제 시점의 시작값) — 매 프레임 0으로 감쇠

        // 매 프레임 update()가 채워주는 최종 렌더 위치("현재 화면 위치") — 그랩바/버튼 판정,
        // 드래그 시작점 계산이 전부 이 값을 기준으로 한다.
        this.renderX = x;
        this.renderY = y;
        this.baseX = x;
        this.baseY = y;
    }

    containsPoint(mx, my) {
        if (this.isClosed) return false;
        let hw = this.w / 2, hh = this.h / 2;
        return mx > this.renderX - hw && mx < this.renderX + hw && my > this.renderY - hh && my < this.renderY + hh;
    }

    // 💡 모바일 스크롤 제스처 전용 — 손가락으로 메모장 내용을 스와이프하는 동안, 스와이프 특성상
    // 손가락이 메모장 상하 경계를 살짝 벗어나는 일이 흔하다. 스크롤이 "이미 이 메모 위에서
    // 시작"된 뒤에는(sketch.js의 memoScrollLockTarget) 상하로 vertFactor배 넓힌 구간까지는 계속
    // 이 메모의 스크롤로 붙잡아둔다 — 가로는 원래 폭 그대로(상하만 넓힘).
    containsPointVerticalBuffer(mx, my, vertFactor) {
        if (this.isClosed) return false;
        let hw = this.w / 2, hh = (this.h / 2) * vertFactor;
        return mx > this.renderX - hw && mx < this.renderX + hw && my > this.renderY - hh && my < this.renderY + hh;
    }

    // 카드 전체가 아니라 상단 그랩바 영역(신호등 버튼 포함)만 판정 — 드래그/복귀 감쇠/최대화가
    // 전부 반영된 "현재 실제로 그려지는 위치"(this.renderX/renderY) 기준.
    containsGrabBar(mx, my) {
        if (this.isClosed) return false;
        let hw = this.w / 2;
        let top = this.renderY - this.h / 2;
        return mx > this.renderX - hw && mx < this.renderX + hw && my > top && my < top + this.grabBarHeight;
    }

    // 닫기(X)/최대화(□) 버튼 2개의 현재 화면 좌표 — 항상 그랩바 왼쪽에서 시작
    getTitleBarButtons() {
        let hw = this.w / 2;
        let barCenterY = this.renderY - this.h / 2 + this.grabBarHeight / 2;
        let startX = this.renderX - hw + 16;
        return [
            { type: 'close', x: startX, y: barCenterY },
            { type: 'maximize', x: startX + MEMO_BUTTON_GAP, y: barCenterY }
        ];
    }

    checkTitleBarButtonClick(mx, my) {
        if (this.isClosed) return false;
        for (let btn of this.getTitleBarButtons()) {
            if (dist(mx, my, btn.x, btn.y) < MEMO_BUTTON_RADIUS + 3) { // +3: 정확히 원 안이 아니어도 눌리도록 여유
                if (btn.type === 'close') this.close();
                else if (btn.type === 'maximize') this.toggleMaximize();
                return true;
            }
        }
        return false;
    }

    pressed(mx, my) {
        if (this.isClosed) return false;
        // 💡 버튼이 그랩바 안에 있으므로, 드래그 판정보다 버튼 판정을 먼저 해야 버튼을
        // 눌렀을 때 드래그가 같이 시작되지 않는다.
        if (this.checkTitleBarButtonClick(mx, my)) return true;
        if (!this.containsGrabBar(mx, my)) return false;
        // 💡 최대화된 상태에서는 화면 중앙에 고정돼야 하는데 드래그로 옮겨지면 어색하다 —
        // 그랩바를 눌러 드래그를 시도하면(최대화 버튼을 직접 누른 게 아니어도) 드래그를
        // 시작하는 대신 최대화를 바로 해제한다. 해제된 다음 프레임부터는 원래 크기 상태라
        // 이 분기를 안 타므로, 그 이후엔 평소처럼 다시 드래그할 수 있다.
        if (this.isMaximized) {
            this.toggleMaximize();
            return true;
        }
        this.isDragging = true;
        this.dragOffsetX = mx - this.renderX;
        this.dragOffsetY = my - this.renderY;
        this.springOffsetX = 0; this.springOffsetY = 0;
        return true;
    }

    released() {
        if (!this.isDragging) return;
        this.isDragging = false;
        // 💡 지금 드래그된 위치 - 원래 있어야 할 제자리 위치 = 스프링이 회복해야 할 편차
        this.springOffsetX = this.renderX - this.baseX;
        this.springOffsetY = this.renderY - this.baseY;
    }

    close() {
        this.isClosed = true;
    }

    toggleMaximize() {
        if (this.isMaximized) {
            // 💡 최대화를 해제하는 순간 "지금 화면 중앙 근처 위치" - "원래 제자리" 편차를 스프링
            // 시작값으로 넘겨서, 스냅되지 않고 자연스럽게 원래 자리로 미끄러져 돌아가게 한다.
            this.springOffsetX = this.renderX - this.baseX;
            this.springOffsetY = this.renderY - this.baseY;
        }
        this.isMaximized = !this.isMaximized;
    }

    // sketch.js의 mouseWheel()이 currentlyHoveredMemo를 통해 넘겨준다.
    handleWheel(delta) {
        this.contentScrollY = constrain(this.contentScrollY + delta, 0, this._maxScrollY);
    }

    getCollisionBox() {
        return { x: this.renderX - this.w / 2, y: this.renderY - this.h / 2, w: this.w, h: this.h, cx: this.renderX, cy: this.renderY };
    }

    update(drawX, drawY, mx, my) {
        this.baseX = drawX;
        this.baseY = drawY;

        // 💡 최대화 여부에 따라 목표 크기로 서서히 보간 — 화면 크기에 비례한 큰 사이즈(반응형).
        let targetW = this.isMaximized ? min(700, width * 0.72) : this.baseW;
        let targetH = this.isMaximized ? min(560, height * 0.72) : this.baseH;
        this.w = lerp(this.w, targetW, 0.18);
        this.h = lerp(this.h, targetH, 0.18);

        if (this.isDragging) {
            this.dragCurrentX = mx - this.dragOffsetX;
            this.dragCurrentY = my - this.dragOffsetY;
            this.renderX = this.dragCurrentX;
            this.renderY = this.dragCurrentY;
            // #모바일 💡 화면이 좁아 드래그로 완전히 밀어내면 다시 찾기 어려우므로, 중심 좌표가
            // 화면 밖으로 안 나가게 붙잡아둔다(데스크톱은 넓은 세계를 자유롭게 드래그하는 게
            // 기존 의도라 그대로 둠).
            if (window.isNarrowViewport) {
                this.renderX = constrain(this.renderX, this.w / 2, width - this.w / 2);
                this.renderY = constrain(this.renderY, this.h / 2, height - this.h / 2);
            }
        } else if (this.isMaximized) {
            // 💡 "웹 중앙을 향해 커진다" — 위치도 화면 중앙으로 서서히 이동
            this.renderX = lerp(this.renderX, width / 2, 0.18);
            this.renderY = lerp(this.renderY, height / 2, 0.18);
        } else {
            // 💡 편차(springOffset)를 매 프레임 0을 향해 lerp로 감쇠 — 속도/가속도가 없어 오버슈트나
            // 진동 없이 한 방향으로만 부드럽게 줄어들며 제자리로 돌아온다.
            this.springOffsetX = lerp(this.springOffsetX, 0, 0.2);
            this.springOffsetY = lerp(this.springOffsetY, 0, 0.2);
            if (abs(this.springOffsetX) < 0.05) this.springOffsetX = 0;
            if (abs(this.springOffsetY) < 0.05) this.springOffsetY = 0;

            this.renderX = drawX + this.springOffsetX;
            this.renderY = drawY + this.springOffsetY;
        }

        this.isHoveringSelf = this.containsPoint(mx, my);
        this.scrollbarAlpha = lerp(this.scrollbarAlpha, this.isHoveringSelf ? 1 : 0, 0.2);

        // 💡 그랩바(드래그 가능 범위)를 호버 중인지 — draw()가 이 값으로 상단 바 배경을
        // 흰색으로 반전시키고, 그때 닫기/최대화 아이콘 획도 검은색으로 맞바꾼다.
        this._isGrabBarHovered = this.containsGrabBar(mx, my);
    }

    // 💡 사이트 전역의 wrapTextLines()(BoxChar.js/PebbleChar.js)와 동일한 원리 — 카드 폭이
    // 최대화 애니메이션 중 계속 바뀌므로 매 프레임 다시 계산한다.
    _wrapLines(maxWidth) {
        let lines = [];
        for (let paragraph of (this.text || '').split('\n')) {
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

    // 💡 클릭으로 맨 앞에 올려진 상태를 표시(sketch.js의 mousePressed가 호출) — 다른 메모장이
    // 새로 올려지기 전까지 이 값은 그대로 유지된다.
    bringToFront(counter) {
        this.frontOrder = counter;
    }

    getRenderItems() {
        if (this.isClosed) return [];
        return [{
            // 💡 맨 앞으로 올려진 적이 있으면(frontOrder>0) 평소의 화면 y좌표 정렬 대신 항상
            // 다른 모든 사진/캐릭터보다 위에 그려지는 고정 대역(9,000,000+)을 쓴다 — 그 안에서도
            // frontOrder가 클수록(더 최근에 클릭됨) 더 나중에 그려져 맨 위에 남는다.
            y: this.frontOrder > 0 ? (9000000 + this.frontOrder) : this.renderY,
            render: () => this.draw()
        }];
    }

    draw() {
        let x = this.renderX, y = this.renderY;
        let hw = this.w / 2, hh = this.h / 2;

        push();
        rectMode(CORNER);

        // 카드 몸통 — 모서리를 둥글리지 않은 순수 직사각형
        stroke(window.isDarkMode ? 235 : 30);
        strokeWeight(1.5);
        fill(window.isDarkMode ? 40 : 255, 250);
        rect(x - hw, y - hh, this.w, this.h);

        // 상단 바 — 그랩바(드래그 가능 범위)를 호버 중이면 흰색으로 반전해서 "여기를 잡을 수
        // 있다"는 걸 드러내고, 평소엔 몸통과 톤을 다르게(각진 사각형은 동일).
        noStroke();
        fill(this._isGrabBarHovered ? 255 : (window.isDarkMode ? 55 : 238));
        rect(x - hw, y - hh, this.w, this.grabBarHeight);

        // 닫기(X)/최대화(□) 아이콘 — 원 배경 없이 선으로만 그린다. 평소엔 흰색, 상단 바가
        // 호버되어 흰 배경으로 바뀌면 대비를 위해 검은색으로 반전된다.
        let iconColor = this._isGrabBarHovered ? 0 : 255;
        for (let btn of this.getTitleBarButtons()) {
            push();
            stroke(iconColor); strokeWeight(2); strokeCap(ROUND); noFill();
            let r = MEMO_BUTTON_RADIUS * 0.5;
            if (btn.type === 'close') {
                line(btn.x - r, btn.y - r, btn.x + r, btn.y + r);
                line(btn.x - r, btn.y + r, btn.x + r, btn.y - r);
            } else if (btn.type === 'maximize') {
                rectMode(CENTER);
                rect(btn.x, btn.y, r * 1.7, r * 1.7);
            }
            pop();
        }

        // 내용 — 카드 폭에 맞춰 단어 단위 줄바꿈, 카드 높이를 넘치면 그 아래는 잘려 보이도록 클립
        let contentTop = y - hh + this.grabBarHeight;
        let contentHeight = this.h - this.grabBarHeight;
        drawingContext.save();
        drawingContext.beginPath();
        drawingContext.rect(x - hw, contentTop, this.w, contentHeight);
        drawingContext.clip();

        noStroke();
        fill(window.isDarkMode ? 230 : 40);
        textSize(MEMO_TEXT_SIZE);
        textAlign(LEFT, TOP);
        let lines = this._wrapLines(this.w - MEMO_PADDING * 2);
        this._maxScrollY = max(0, lines.length * MEMO_LINE_HEIGHT - (contentHeight - MEMO_PADDING * 2));
        let textTop = contentTop + MEMO_PADDING - this.contentScrollY;
        for (let i = 0; i < lines.length; i++) {
            text(lines[i], x - hw + MEMO_PADDING, textTop + i * MEMO_LINE_HEIGHT);
        }
        drawingContext.restore();

        // 💡 스크롤 가능 표식 — 호버 중일 때만(scrollbarAlpha), 내용이 실제로 넘칠 때만(_maxScrollY>0)
        // 우측 안쪽 끝에 얇은 세로 막대. 막대 길이는 "보이는 비율", 위치는 "읽은 위치"에 비례한다.
        if (this._maxScrollY > 0.5 && this.scrollbarAlpha > 0.01) {
            let trackTop = contentTop + 4;
            let trackHeight = contentHeight - 8;
            let totalContentHeight = trackHeight + this._maxScrollY;
            let thumbHeight = constrain(trackHeight * (trackHeight / totalContentHeight), 18, trackHeight);
            let scrollRatio = this.contentScrollY / this._maxScrollY;
            let thumbTop = trackTop + (trackHeight - thumbHeight) * scrollRatio;

            noStroke();
            fill(window.isDarkMode ? 255 : 0, 60 * this.scrollbarAlpha);
            rect(x + hw - MEMO_PADDING / 2 - MEMO_SCROLLBAR_WIDTH, trackTop, MEMO_SCROLLBAR_WIDTH, trackHeight, 2);

            fill(window.isDarkMode ? 255 : 0, 150 * this.scrollbarAlpha);
            rect(x + hw - MEMO_PADDING / 2 - MEMO_SCROLLBAR_WIDTH, thumbTop, MEMO_SCROLLBAR_WIDTH, thumbHeight, 2);
        }

        pop();
    }
}
