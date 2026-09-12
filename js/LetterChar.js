// js/LetterChar.js

class LetterChar {
    // baseOffsetX/Y: "몸 중앙" 기준 상대 위치
    // scale: 편지 캐릭터 전체 크기
    constructor(baseOffsetX = 150, baseOffsetY = 0, scale = 0.6) {
        this.charScale = scale;
        this.baseOffsetX = baseOffsetX;
        this.baseOffsetY = baseOffsetY; 

        // 💡 절대 좌표 (카메라의 영향을 받지 않는 월드 좌표)
        this.worldX = null;
        this.worldY = null;
        
        // 💡 화면 렌더링 좌표
        this.drawCx = 0;
        this.drawCy = 0;

        this.prevHouseCx = null;
        this.facingDir = 1;

        // 드래그 중이 아닐 때 부드럽게 쫓아가는 속도
        this.followSpeedNormal = 0.05;

        // 🧲 자석 효과: 커서가 일정 범위 안으로 들어오면 붙고, 범위를 벗어나면 떨어짐
        this.isMagnetized = false;
        this.magnetAttachRadius = 90 * this.charScale;   // 이 안으로 들어오면 붙음
        this.magnetReleaseRadius = 160 * this.charScale; // 이 밖으로 나가면 떨어짐 (붙는 범위보다 넉넉하게)
        this.magnetFollowSpeed = 0.35;                   // 자석처럼 붙어있을 때 따라가는 속도
        this.magnetMaxHouseDist = 420 * this.charScale;  // 커서에 붙어있어도 집으로부터 이 거리 이상 멀어지면 강제로 떨어짐

        this.floatTime = random(1000);
        this.floatSpeed = 0.03;
        this.floatAmplitude = 8 * this.charScale;

        this.w = 90 * this.charScale;
        this.h = 60 * this.charScale;

        this.isHovered = false;
        this.hoverAmount = 0;

        this.renderItems = [];
    }

    // 💡 맵이 스크롤될 때 편지도 같은 픽셀만큼 밀려나도록 보정
    applyDrag2D(deltaX, deltaY) {
        if (this.worldX !== null) {
            this.worldX += deltaX;
            this.worldY += deltaY;
        }
    }

    update(houseCx, houseCy, mx, my, isDraggingSpace = false) {
        this.renderItems = [];

        if (this.prevHouseCx === null) this.prevHouseCx = houseCx;
        let houseDeltaX = houseCx - this.prevHouseCx;
        if (abs(houseDeltaX) > 0.05) {
            this.facingDir = houseDeltaX > 0 ? 1 : -1;
        }
        this.prevHouseCx = houseCx;

        let scaledOffsetX = -this.facingDir * abs(this.baseOffsetX) * this.charScale;
        let scaledOffsetY = this.baseOffsetY * this.charScale;

        let targetX = houseCx + scaledOffsetX;
        let targetY = houseCy + scaledOffsetY;

        if (this.worldX === null) {
            this.worldX = targetX;
            this.worldY = targetY;
        } else {
            // 🧲 자석 붙음/떨어짐 판정
            let distToCursor = dist(mx, my, this.drawCx, this.drawCy);
            let distToHouse = dist(this.worldX, this.worldY, houseCx, houseCy);
            if (!this.isMagnetized && distToCursor < this.magnetAttachRadius) {
                this.isMagnetized = true;
            } else if (this.isMagnetized && (distToCursor > this.magnetReleaseRadius || distToHouse > this.magnetMaxHouseDist)) {
                // 💡 커서에 붙어있는 상태라도 집에서 너무 멀어지면(마우스를 멀리 이동) 자동으로 떨어져 집 쪽으로 되돌아간다
                this.isMagnetized = false;
            }

            if (this.isMagnetized) {
                // 커서에 자석처럼 붙어서 따라감
                this.worldX = lerp(this.worldX, mx, this.magnetFollowSpeed);
                this.worldY = lerp(this.worldY, my, this.magnetFollowSpeed);
            } else if (!isDraggingSpace) {
                // 💡 드래그 중(isDraggingSpace)일 때는 집을 추적하지 않고 멈춰 있도록 하여 스프링처럼 튀어나가는 것을 방지
                this.worldX = lerp(this.worldX, targetX, this.followSpeedNormal);
                this.worldY = lerp(this.worldY, targetY, this.followSpeedNormal);
            }
        }

        this.floatTime += this.floatSpeed;
        let floatY = sin(this.floatTime) * this.floatAmplitude;

        this.drawCx = this.worldX;
        this.drawCy = this.worldY + floatY;

        this.isHovered = dist(mx, my, this.drawCx, this.drawCy) < max(this.w, this.h) * 0.6;
        this.hoverAmount = lerp(this.hoverAmount, this.isHovered ? 1 : 0, 0.15);

        this.renderItems.push({
            y: -999999, // 💡 항상 다른 오브젝트 아래에 그려지도록 
            render: () => this.drawLetter()
        });
    }

    drawLetter() {
        push();
        translate(this.drawCx, this.drawCy);
        let s = this.charScale;

        rectMode(CENTER);

        let bgColor = lerpColor(color(255), color(30), this.hoverAmount);
        let lineColor = lerpColor(color(0), color(255), this.hoverAmount);

        stroke(lineColor);
        strokeWeight(2.5 * s);
        fill(bgColor);
        rect(0, 0, this.w, this.h, 3 * s);

        stroke(lineColor);
        strokeWeight(2 * s);
        line(-this.w / 2 + 3 * s, -this.h / 2 + 3 * s, 0, 6 * s);
        line(this.w / 2 - 3 * s, -this.h / 2 + 3 * s, 0, 6 * s);

        noStroke();
        fill(210, 30, 30);
        ellipse(0, 0, 20 * s, 20 * s);
        pop();

        push();
        noStroke();
        if (window.isDarkMode) { fill(230, 230, 235, 220); } else { fill(60, 70, 80, 220); }

        // 💡 1. 텍스트 크기를 스케일(s)과 무관하게 고정 크기(11.5)로 설정
        textSize(11.5); 
        textStyle(BOLD);
        textAlign(CENTER, TOP);
        
        // 💡 2. 텍스트 위치도 편지 상자(this.h) 아래로부터 고정된 간격(+ 8)만 떨어지도록 수정
        text(window.t("따라오는 생각들", "Trailing Thoughts"), this.drawCx, this.drawCy + this.h / 2 + 8);
        pop();
    }
    getRenderItems() {
        return this.renderItems;
    }

    checkPress(mx, my) {
        let touchPad = window.isTouchDevice ? 1.5 : 1.0; // 💡 터치는 손가락이 커서보다 부정확해서 판정 반경을 넉넉하게 키움
        if (dist(mx, my, this.drawCx, this.drawCy) < max(this.w, this.h) * 0.6 * touchPad) {
            if (typeof openFeedbackPopup === 'function') {
                openFeedbackPopup();
            }
            return true;
        }
        return false;
    }
}