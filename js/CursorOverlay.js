// js/CursorOverlay.js
// 💡 커스텀 손 커서를 메인 p5 스케치(sketch.js/wip.js, 전역 모드)와는 완전히 분리된 별도의
// 인스턴스 모드 p5 캔버스에 그린다. 이유: 메인 캔버스는 z-index가 낮아서 모달/버튼 같은 DOM UI
// 아래 깔리는데, "글자 입력창만 빼고 모든 곳"에서 커스텀 커서를 보여주려면 모달/버튼 위에서도
// 항상 최상단에 보이는 별도 레이어가 필요하다. 이 캔버스는 배경을 그리지 않고 매 프레임
// clear()만 하는 완전 투명 레이어이고, pointer-events:none이라 클릭/호버를 가로채지 않는다
// (실제 클릭·호버는 그대로 아래 있는 캔버스/버튼/모달에 전달된다).
new p5((p) => {
    let cursor;

    p.setup = () => {
        let canvas = p.createCanvas(window.innerWidth, window.innerHeight);
        canvas.id('cursor-overlay-canvas');
        canvas.style('position', 'fixed');
        canvas.style('top', '0');
        canvas.style('left', '0');
        canvas.style('pointer-events', 'none');
        canvas.style('z-index', '999999');
        p.clear();
        cursor = new CustomCursor(p);
    };

    p.draw = () => {
        p.clear();
        if (cursor) {
            cursor.update();
            cursor.draw();
        }
    };

    p.windowResized = () => {
        p.resizeCanvas(window.innerWidth, window.innerHeight);
    };
});
