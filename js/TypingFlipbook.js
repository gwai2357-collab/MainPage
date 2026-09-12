// js/TypingFlipbook.js
// 💡 Flipbook.js와 동일한 "마우스 좌우 위치 → 진행도" 인터랙션을, 이미지 프레임 대신 텍스트
// 글자 수 공개로 구현한 것 — update()/getRenderItems()/getCollisionBox() 인터페이스를 그대로
// 따라서, 기존 청크 시스템(장애물 회피, 스크롤 등)에 Flipbook과 동일하게 꽂힌다.
//
// 완성된 글자 단위가 아니라, 한글 초성/중성/종성이 실제 입력하듯 순차적으로 조합되는 과정을
// 보여준다(예: "각" → ㄱ → 가 → 각). 유니코드 한글 완성형(가~힣, U+AC00~U+D7A3)은 초성(L)·
// 중성(V)·종성(T) 인덱스로 분해/재조합할 수 있다 — 폰트와 무관하게 코드포인트 연산만으로 동작.

// 💡 초성(L) 인덱스(0~18)를 "독립 자음" 형태로 표시하기 위한 호환 자모(U+3131~U+314E) 테이블.
// 완성형 코드로 초성만 표시할 방법이 없어서(음절 블록은 항상 초성+중성이 최소 단위) 이 테이블이
// 필요하다 — 조합용 자모(U+1100대)를 그대로 쓰면 폰트가 다음 글자를 기다리는 형태로 그려 부자연스럽다.
const HANGUL_CHOSEONG_COMPAT = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

const HANGUL_SBASE = 0xAC00;
const HANGUL_LCOUNT = 19;
const HANGUL_VCOUNT = 21;
const HANGUL_TCOUNT = 28;
const HANGUL_NCOUNT = HANGUL_VCOUNT * HANGUL_TCOUNT; // 588
const HANGUL_SCOUNT = HANGUL_LCOUNT * HANGUL_NCOUNT; // 11172

// 한글 완성형 한 글자를 초성(l)/중성(v)/종성(t) 인덱스로 분해. 완성형이 아니면 null.
function decomposeHangul(char) {
    let code = char.codePointAt(0);
    if (code < HANGUL_SBASE || code > HANGUL_SBASE + HANGUL_SCOUNT - 1) return null;
    let sIndex = code - HANGUL_SBASE;
    let l = Math.floor(sIndex / HANGUL_NCOUNT);
    let v = Math.floor((sIndex % HANGUL_NCOUNT) / HANGUL_TCOUNT);
    let t = sIndex % HANGUL_TCOUNT;
    return { l, v, t };
}

// 초성/중성/종성 인덱스를 다시 완성형 한 글자로 조합 (t=0이면 받침 없는 글자)
function composeHangul(l, v, t) {
    let sIndex = (l * HANGUL_VCOUNT + v) * HANGUL_TCOUNT + t;
    return String.fromCodePoint(HANGUL_SBASE + sIndex);
}

// 💡 반응 속도 조절 — 마우스(또는 스크롤)가 실제 박스 폭(this.w/this.h)의 이 배수만큼 움직여야
// 100% 드러난다(1이면 원래 속도, 2면 1/2 속도). 1/2은 너무 느리다는 피드백을 받아 1.5로 조정 —
// 원래보다는 느리지만 1/2보다는 빠르게. 박스 자체의 크기(충돌/클릭 판정)는 그대로, 진행도
// 계산에 쓰는 "가상 거리"만 늘린다.
const REVEAL_DISTANCE_MULTIPLIER = 1.2;

// 💡 한 글자를 "표시 단계" 배열로 변환. 한글 완성형이면 최대 3단계
// [초성만(호환 자모), 초성+중성, (받침 있으면) 초성+중성+종성] — 그 외 문자는 1단계로 그대로.
function getCharStages(char) {
    let d = decomposeHangul(char);
    if (!d) return [char];
    let stages = [HANGUL_CHOSEONG_COMPAT[d.l], composeHangul(d.l, d.v, 0)];
    if (d.t !== 0) stages.push(composeHangul(d.l, d.v, d.t));
    return stages;
}

class TypingFlipbook {
    // style: 'plain'(기본, 배경 없음) | 'box'(글자 윤곽만큼 배경 박스 — 라이트: 검정 박스+흰 글씨,
    // 다크: 흰 박스+검은 글씨. data/typingFlipbook.json에 "style": "box"만 추가하면 켜짐)
    constructor(x, y, scale, text, link, style) {
        this.rawX = x;
        this.y = y;
        this.scale = scale;
        this.text = text || "";
        this.link = link || null;
        this.style = style || 'plain';
        this.revealedCount = 0; // 💡 이제 "글자 수"가 아니라 "자모 조합 단계(step) 수"
        this.isComplete = false;

        this.textSizeVal = 15 * this.scale;
        this.lineHeight = this.textSizeVal * 1.4;

        // 💡 전체 텍스트를 순회하며 글자 하나하나를 표시 단계 배열로 미리 변환해서 고정 저장한다
        // (1회 계산, revealedCount가 바뀔 때마다 재계산하지 않음).
        this.charStages = [];
        for (let ch of this.text) {
            this.charStages.push(getCharStages(ch));
        }
        this.totalSteps = this.charStages.reduce((sum, stages) => sum + stages.length, 0);

        // 💡 줄바꿈은 명시적 '\n'만 존중한다 — 자동 줄바꿈 없이 한 지점(왼쪽)에서 시작해
        // 오른쪽으로 쭉 이어지는 한 줄글 형태. 폭/높이는 완성된 전체 텍스트 기준으로 한 번만
        // 계산해서 고정 — 조합 중간 단계의 미세한 폭 차이(한글 음절 블록은 폰트상 대부분 폭이
        // 비슷함)로 장애물 박스 크기가 흔들리지 않도록 한다.
        // 실제 렌더링에 쓰는 전용 폰트(typingFlipbookFont)로 측정해야 이 박스 크기가 실제
        // 그려지는 글자 폭과 어긋나지 않는다(다른 폰트로 재면 실제보다 좁거나 넓게 잘못 굳어버림).
        // textFont()/textSize()는 이후 그려지는 모든 텍스트에 영향을 주는 전역 상태 변경이라,
        // 생성자가 chunk 생성 도중(draw() 프레임 중간)에 호출돼도 다른 요소로 새어나가지
        // 않도록 push()/pop()으로 감싼다.
        push();
        if (typeof typingFlipbookFont !== 'undefined' && typingFlipbookFont) {
            textFont(typingFlipbookFont);
        }
        textSize(this.textSizeVal);
        this.lines = this.text.split('\n');
        let widest = 0;
        for (let ln of this.lines) widest = max(widest, textWidth(ln));
        this.w = widest + 24;
        this.h = this.lines.length * this.lineHeight + 20;
        pop();
    }

    // mx: 마우스 X 좌표, drawX: 스크롤과 시차가 모두 적용된 이 항목의 "시작점"(왼쪽 끝) 화면 X 좌표.
    // 텍스트가 이 지점에서 오른쪽으로 나열되므로, startX~endX도 그에 맞춰 drawX~drawX+w로 잡는다.
    update(mx, drawX) {
        if (this.totalSteps <= 0) { this.revealedCount = 0; this.isComplete = true; return; }
        let startX = drawX;
        let endX = drawX + this.w * REVEAL_DISTANCE_MULTIPLIER;
        let constrainedMx = constrain(mx, startX, endX);
        let index = floor(map(constrainedMx, startX, endX, 0, this.totalSteps));
        this.revealedCount = constrain(index, 0, this.totalSteps);
        this.isComplete = (this.revealedCount >= this.totalSteps);
    }

    // 💡 모바일 전용: Flipbook.updateByScrollY()와 동일하게, 화면 세로 중앙선을 지나가는
    // 정도로 진행도를 정한다. drawY: 스크롤이 적용된 이 항목의 현재 화면상 Y 좌표(세로 중심).
    updateByScrollY(drawY) {
        if (this.totalSteps <= 0) { this.revealedCount = 0; this.isComplete = true; return; }
        let mid = height / 2;
        let revealRange = this.h * REVEAL_DISTANCE_MULTIPLIER;
        let startY = mid + revealRange / 2;
        let endY = mid - revealRange / 2;
        let constrainedY = constrain(drawY, endY, startY);
        let index = floor(map(constrainedY, startY, endY, 0, this.totalSteps));
        this.revealedCount = constrain(index, 0, this.totalSteps);
        this.isComplete = (this.revealedCount >= this.totalSteps);
    }

    // drawY를 생략하면(데스크탑) 기존처럼 고정된 this.y를 그대로 쓴다.
    // drawX는 텍스트가 시작하는 왼쪽 끝 지점 — 박스는 거기서 오른쪽으로 this.w만큼 뻗는다.
    getCollisionBox(drawX, drawY = this.y) {
        return {
            x: drawX,
            y: drawY - this.h / 2,
            w: this.w,
            h: this.h,
            cx: drawX + this.w / 2,
            cy: drawY
        };
    }

    // 💡 말풍선 배경(사각형/꼬리) 없이 순수 텍스트만, 왼쪽 정렬로 drawX 지점에서부터 그린다.
    // 이 컴포넌트만 전용 폰트(sketch.js의 typingFlipbookFont, preload()에서 로드)를 쓴다 —
    // textFont() 호출은 이후 그려지는 모든 텍스트에 영향을 주는 전역 상태 변경이라, 반드시
    // 아래 push()/pop() 블록 안에서만 적용해서 다른 캐릭터 라벨/말풍선(사이트 전역 폰트인
    // Pretendard를 쓰는)로 새어나가지 않도록 격리한다.
    getRenderItems(drawX, drawY = this.y) {
        return [{
            // 💡 충돌 박스를 없애서 캐릭터가 밟고 지나갈 수 있게 한 대신(sketch.js 참고), 렌더
            // 순서(정렬 키)는 항상 맨 위로 강제한다 — 모바일 집이 사진 위에 항상 그려지도록 쓰는
            // 9,000,000대 정렬키(sketch.js)보다도 확실히 큰 값이라 어떤 캐릭터/사진보다도 위에
            // 그려진다(캔버스 안에서 맨 위 — 그 위에 화면 고정 커스텀 커서만 더 얹힌다).
            y: 99000000,
            render: () => {
                push();
                if (typeof typingFlipbookFont !== 'undefined' && typingFlipbookFont) {
                    textFont(typingFlipbookFont);
                }
                textSize(this.textSizeVal);
                textStyle(BOLD);
                textAlign(LEFT, CENTER);

                // 💡 charStages를 순서대로 걸으며 지금까지 소비된 step만큼만 이어붙인다.
                // 아직 첫 단계에도 도달하지 못한 뒤쪽 글자는 건너뛴다(표시 안 함).
                let remaining = this.revealedCount;
                let revealedChars = [];
                for (let stages of this.charStages) {
                    if (remaining <= 0) break;
                    let stageIndex = min(stages.length, remaining) - 1;
                    revealedChars.push(stages[stageIndex]);
                    remaining -= stages.length;
                }
                // '\n'도 그 자체가 1단계짜리 문자로 포함되어 있어, 이어붙인 뒤 다시 나누면
                // 지금까지 드러난 만큼만 줄 단위로 자연스럽게 갈린다.
                let revealedLines = revealedChars.join('').split('\n');

                // 💡 'box' 스타일: 라이트 모드=검정 박스+흰 글씨, 다크 모드=흰 박스+검은 글씨
                // (plain 스타일의 기존 글자색과 정반대로 뒤집힌 조합). 박스는 그 줄에서 지금까지
                // 드러난 글자의 실제 폭(textWidth)만큼만 — 즉 "텍스트 윤곽"만큼만 매 프레임 새로 그린다.
                let isBoxStyle = (this.style === 'box');
                let boxColor = window.isDarkMode ? 255 : 0;
                let textColor = isBoxStyle ? (window.isDarkMode ? 0 : 255) : (window.isDarkMode ? 255 : 0);
                let boxPadX = 5, boxPadY = 3;

                let startY = drawY - ((this.lines.length - 1) * this.lineHeight) / 2;
                for (let i = 0; i < revealedLines.length; i++) {
                    let lineText = revealedLines[i];
                    if (lineText.length === 0) continue;
                    let lineY = startY + i * this.lineHeight;

                    if (isBoxStyle) {
                        let lineW = textWidth(lineText);
                        noStroke();
                        fill(boxColor);
                        rectMode(CORNER);
                        rect(drawX - boxPadX, lineY - this.textSizeVal / 2 - boxPadY, lineW + boxPadX * 2, this.textSizeVal + boxPadY * 2);
                    }

                    noStroke();
                    fill(textColor);
                    text(lineText, drawX, lineY);
                }
                pop();
            }
        }];
    }

    // 💡 getCollisionBox 범위 안 + 타이핑이 끝까지 완료됐을 때만 true. 완료 전 클릭은 무시된다.
    checkClick(mx, my, drawX, drawY = this.y) {
        if (!this.isComplete) return false;
        let box = this.getCollisionBox(drawX, drawY);
        return mx >= box.x && mx <= box.x + box.w && my >= box.y && my <= box.y + box.h;
    }
}
