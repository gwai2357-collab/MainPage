// js/CameraCapture.js
// 촬영 모드 상태(16:9 박스 좌우 드래그) + 캔버스 크롭 캡처를 담당하는 모듈

const CameraCapture = (() => {
    let guideEl = null;
    let boxEl = null;

    let boxX = 0, boxY = 0, boxW = 0, boxH = 0;
    let isDragging = false;
    let dragStartClientX = 0, dragStartBoxX = 0;
    let active = false;

    // 💡 크롭 박스의 가로:세로 비율. 기본값은 9:16(세로)이며, 촬영 모드의 비율 버튼으로 16:9(가로)로 전환 가능
    let ratioW = 9, ratioH = 16;

    const HEIGHT_RATIO = 0.72; // 뷰포트 높이의 72%를 박스 높이로 사용(기준)

    function computeBoxSize() {
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        let h = vh * HEIGHT_RATIO;
        let w = h * ratioW / ratioH;

        // 가로로 드래그할 여지가 남도록, 박스 폭이 뷰포트 폭을 거의 채우면 줄인다
        if (w > vw * 0.94) {
            w = vw * 0.94;
            h = w * ratioH / ratioW;
        }

        boxW = w;
        boxH = h;
        boxY = (vh - boxH) / 2; // 세로 위치는 고정
    }

    function clampBoxX() {
        const vw = window.innerWidth;
        boxX = Math.max(0, Math.min(boxX, vw - boxW));
    }

    function applyBoxStyle() {
        boxEl.style.width = boxW + 'px';
        boxEl.style.height = boxH + 'px';
        boxEl.style.left = boxX + 'px';
        boxEl.style.top = boxY + 'px';
    }

    function beginDrag(clientX) {
        isDragging = true;
        dragStartClientX = clientX;
        dragStartBoxX = boxX;
    }

    function moveDrag(clientX) {
        if (!isDragging) return;
        boxX = dragStartBoxX + (clientX - dragStartClientX);
        clampBoxX();
        boxEl.style.left = boxX + 'px';
    }

    function endDrag() {
        isDragging = false;
    }

    function onMouseDown(e) {
        if (e.button !== 0) return; // 좌클릭만
        beginDrag(e.clientX);
    }
    function onMouseMove(e) { moveDrag(e.clientX); }
    function onMouseUp() { endDrag(); }

    function onTouchStart(e) {
        if (e.touches.length === 0) return;
        beginDrag(e.touches[0].clientX);
    }
    function onTouchMove(e) {
        if (e.touches.length === 0) return;
        moveDrag(e.touches[0].clientX);
    }
    function onTouchEnd() { endDrag(); }

    function onResize() {
        if (!active) return;
        computeBoxSize();
        clampBoxX();
        applyBoxStyle();
    }

    function init(guideElement, boxElement) {
        guideEl = guideElement;
        boxEl = boxElement;

        boxEl.addEventListener('mousedown', onMouseDown);
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);

        boxEl.addEventListener('touchstart', onTouchStart, { passive: true });
        document.addEventListener('touchmove', onTouchMove, { passive: true });
        document.addEventListener('touchend', onTouchEnd);
    }

    function open() {
        active = true;
        ratioW = 9; ratioH = 16; // 💡 촬영 모드에 들어올 때마다 기본 비율(9:16)로 초기화
        computeBoxSize();
        boxX = (window.innerWidth - boxW) / 2; // 처음엔 화면 중앙에서 시작
        applyBoxStyle();
        window.addEventListener('resize', onResize);
    }

    function close() {
        active = false;
        isDragging = false;
        window.removeEventListener('resize', onResize);
    }

    function isActive() { return active; }

    // 💡 9:16 / 16:9 비율 버튼에서 호출. 박스를 새 비율로 다시 계산하고 화면 중앙에 재배치한다.
    function setRatio(w, h) {
        ratioW = w;
        ratioH = h;
        if (!active) return;
        computeBoxSize();
        boxX = (window.innerWidth - boxW) / 2;
        clampBoxX();
        applyBoxStyle();
    }

    function getRatio() { return { w: ratioW, h: ratioH }; }

    // 원본 <canvas> 중 현재 박스가 가리키는 영역만 크롭해서 새 캔버스로 반환한다.
    // 원본 캔버스의 실제 픽셀 크기(width/height)가 화면 표시 크기(clientWidth/Height)와
    // 다를 수 있어서(고해상도 디스플레이 등) 그 비율만큼 좌표를 보정해야 정확히 크롭된다.
    function capture(sourceCanvasEl, callback) {
        const scaleX = sourceCanvasEl.width / sourceCanvasEl.clientWidth;
        const scaleY = sourceCanvasEl.height / sourceCanvasEl.clientHeight;

        const outCanvas = document.createElement('canvas');
        outCanvas.width = Math.round(boxW * scaleX);
        outCanvas.height = Math.round(boxH * scaleY);

        const ctx = outCanvas.getContext('2d');
        ctx.drawImage(
            sourceCanvasEl,
            boxX * scaleX, boxY * scaleY, boxW * scaleX, boxH * scaleY,
            0, 0, outCanvas.width, outCanvas.height
        );

        outCanvas.toBlob((blob) => callback(blob, outCanvas), 'image/png');
    }

    return { init, open, close, isActive, capture, setRatio, getRatio };
})();

window.CameraCapture = CameraCapture;
