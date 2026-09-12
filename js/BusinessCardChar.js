// js/BusinessCardChar.js
// 💡 '땅바닥'에 고정으로 놓인 작은 소품 — 실제 명함 미리보기 사진을 보여주고, 클릭하면 다른
// 사진들과 완전히 동일한 포커스(확대) 시스템으로 화면 중앙에 원본 해상도 사진이 떠오른다
// (주변 사진/텍스트가 밀려남, X/캡션/More 버튼도 동일). 조약돌/박스와 동일하게 rawX/rawY +
// offset로 위치를 잡고, sketch.js가 넘겨주는 loopWidth 위상 보정을 그대로 받는다. 드래그는 없음.

class BusinessCardChar {
    // paths: { previewWhite, previewDark, fullWhite, fullDark } — 명함 자체의 색(흰색/어두운색)
    // 기준 파일 두 벌. "작게 보일 때"(preview) 이미지와 "포커스로 확대됐을 때"(full, 원본 해상도)
    // 이미지 경로. 어느 색을 어느 모드에 쓸지는 getPreviewImage()/getFullImage()가 결정한다.
    // label: content.json 캡션과 동일한 {ko, en} 객체 — window.getLocalizedText()로 그때그때
    // 현재 언어에 맞게 읽는다(캔버스 라벨/캡션/상세캡션 셋 다 이 하나의 객체를 공유).
    constructor(x, y, w, h, paths, label) {
        this.rawX = x;
        this.rawY = y;
        this.cx = x;
        this.cy = y;
        this.w = w;
        this.h = h;
        this.label = label;
        this.hoverT = 0; // 0=평소, 1=호버 — 밝기 오버레이 진행도(다크모드=흰색, 라이트모드=검은색)

        this.paths = paths;
        this.previewImgWhite = null;
        this.previewImgDark = null;
        this.fullImgWhite = null;
        this.fullImgDark = null;
        this._fullImagesRequested = false; // 💡 ensureFullImagesLoaded() 중복 호출 방지

        // 💡 포커스(확대) UI(drawFocusedPhotoUI)가 다른 사진과 동일하게 b.detailCaption/b.caption을
        // 참조하므로, 명함엔 별도 설명이 없어 라벨을 그대로 캡션으로 노출한다.
        this.caption = label;
        this.detailCaption = label;
    }

    // 💡 sketch.js의 setup()에서 호출 — p5 인스턴스가 이미 생성된 뒤라야 loadImage()가 정상
    // 동작한다(전역 top-level에서 바로 부르면 "loadImage is not defined"로 조용히 실패한다 —
    // DraggableDoodle.js에서 겪은 것과 동일한 함정).
    // 💡 평소(idle) 화면엔 이 미리보기(45x27px로 아주 작게 그려짐)만 필요하다 — paths.preview*는
    // 실제로 작은 축소본 파일을 가리켜야 한다(원본을 그대로 쓰면 아래 ensureFullImagesLoaded 주석
    // 참고와 같은 문제가 생김). full(원본/2000px 상한)은 여기서 같이 불러오지 않고, 실제로 포커스로
    // 클릭했을 때만(ensureFullImagesLoaded) 지연 로드한다.
    loadPreviewImages() {
        loadImage(this.paths.previewWhite, img => { this.previewImgWhite = img; });
        loadImage(this.paths.previewDark, img => { this.previewImgDark = img; });
    }

    // 💡 예전엔 loadImages()가 setup() 시점에 preview와 함께 full(원본, 명함 한 장당 약 50메가픽셀
    // ×2장)도 무조건 같이 불러왔다 — 명함을 한 번도 클릭하지 않아도 항상 수백MB가 상주했고,
    // getRenderItems()가 처음 image()를 호출하는 순간(=화면에 스크롤해서 들어오는 순간) 브라우저가
    // 그 거대한 원본을 처음 디코드/리샘플하느라 그 프레임이 튀었다("명함이 뜰 때 버벅거림"의
    // 실제 원인). 다른 사진들의 openFocusOn() 지연 로드와 동일한 패턴으로, 실제로 포커스했을
    // 때만 한 번 불러오도록 바꿨다.
    ensureFullImagesLoaded() {
        if (this._fullImagesRequested) return;
        this._fullImagesRequested = true;
        loadImage(this.paths.fullWhite, img => { this.fullImgWhite = img; });
        loadImage(this.paths.fullDark, img => { this.fullImgDark = img; });
    }

    // 💡 명함은 사이트 전역의 "_dark=다크모드용" 관례와 반대로 간다 — 다크모드(검은 배경)엔
    // 대비가 되는 흰색 명함을, 라이트모드(흰 배경)엔 어두운 색 명함을 보여준다.
    getPreviewImage() {
        return window.isDarkMode ? (this.previewImgWhite || this.previewImgDark) : (this.previewImgDark || this.previewImgWhite);
    }

    getFullImage() {
        return window.isDarkMode ? (this.fullImgWhite || this.fullImgDark) : (this.fullImgDark || this.fullImgWhite);
    }

    // offsetXParam/offsetYParam: 조약돌/박스와 동일한 스크롤 휩쓸림용 오프셋(원통좌표 보정 포함)
    update(offsetXParam = 0, offsetYParam = 0) {
        this.cx = this.rawX + offsetXParam;
        this.cy = this.rawY + offsetYParam;
    }

    contains(mx, my) {
        let touchPad = (typeof window !== 'undefined' && window.isTouchDevice) ? 1.3 : 1.0; // 💡 손가락은 커서보다 부정확해서 판정 영역을 넉넉하게 키움
        let hw = (this.w * touchPad) / 2;
        let hh = (this.h * touchPad) / 2;
        return mx > this.cx - hw && mx < this.cx + hw && my > this.cy - hh && my < this.cy + hh;
    }

    // mx,my: 줌 보정된 화면 좌표. 호버 밝기 오버레이 진행도에만 쓰이고, 실제 클릭 판정은
    // sketch.js가 getCollisionBox()로 직접 처리한다(사진 오브젝트와 동일한 clickableItems 경로 재사용).
    updateHover(mx, my) {
        let isHovering = this.contains(mx, my);
        this.hoverT = lerp(this.hoverT, isHovering ? 1 : 0, 0.25);
    }

    getCollisionBox() {
        return { x: this.cx - this.w / 2, y: this.cy - this.h / 2, w: this.w, h: this.h, cx: this.cx, cy: this.cy };
    }

    getRenderItems() {
        return [{
            y: this.cy,
            render: () => {
                push();
                imageMode(CENTER);
                let img = this.getPreviewImage();
                if (img && img.width > 1) {
                    image(img, this.cx, this.cy, this.w, this.h);
                } else {
                    // 💡 로드 완료 전 잠깐 보이는 폴백 — 예전의 단색 사각형과 동일한 톤
                    noStroke(); fill(186, 230, 165); rectMode(CENTER); rect(this.cx, this.cy, this.w, this.h, 2);
                }
                // 💡 호버 시 밝기 변화만으로 표현 — 다크모드는 흰색(밝게), 라이트모드는 검은색
                // (어둡게), 각각 배경/사진 톤과 반대 방향이라 항상 또렷하게 보인다.
                if (this.hoverT > 0.01) {
                    noStroke();
                    fill(window.isDarkMode ? 255 : 0, this.hoverT * 110);
                    rectMode(CENTER);
                    rect(this.cx, this.cy, this.w, this.h, 2);
                }
                pop();

                // 💡 라벨은 호버 여부와 무관하게 항상 보인다 — 다른 캐릭터들의 "따라오는 생각들"과
                // 동일한 고정 크기(11.5px, 스케일 영향 안 받음) 스타일로 톤을 맞춘다.
                push();
                noStroke();
                if (window.isDarkMode) { fill(230, 230, 235, 220); } else { fill(60, 70, 80, 220); }
                textSize(11.5);
                textAlign(CENTER, TOP);
                text(window.getLocalizedText(this.label), this.cx, this.cy + this.h / 2 + 4);
                pop();
            }
        }];
    }
}
