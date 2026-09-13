// js/HouseChar.js

class HouseChar {
    constructor(x, y, scale) {
        this.charScale = scale;
        this.rawX = x;
        this.rawY = y;
        this.cx = x;
        this.cy = y;
        this.lookX = x; this.lookY = y;
        this.baseEasing = 0.005;
        this.currentShear = 0; this.currentAlign = 0;
        this.facingBlend = 0.5; // 0 = 오른쪽 보는 상태(isLeft=false), 1 = 왼쪽 보는 상태(isLeft=true)
        this.frozenIsLeft = false; // 💡 팝업이 열려 앉아있는 동안은 이 값으로 고정, 마우스가 좌우로 움직여도 갱신하지 않음
        this.sitRatio = 0; this.lastMoveTime = millis(); this.sitDelay = 3000;
        this.t = 0;

        this.globalBubbleX = 0; this.globalBubbleY = 0;
        this.bubbleScale = 1.0; this.dotScale = 1.0;
        this.smokeParticles = [];
        this.activeCollidingBoxId = null;
        this.currentDetourDir = 0;
        this.blockedAxisIsX = false;
        this.pinnedNormalDirX = 0; // 💡 X축이 막혔을 때 어느 모서리(min/max)에 붙었는지 잠금
        this.pinnedNormalDirY = 0; // 💡 Y축이 막혔을 때 동일 (상하 모서리용, 예방적으로 함께 수정)
        this.detourFlipCooldown = 0;
        this.isDetouring = false; // 💡 우회 주행(벽 타기) 중인지 — 걸음/이동 속도를 늦추는 데 씀
        this.freezeVelX = 0; this.freezeVelY = 0; // 💡 커서가 가리키는 박스 앞에서 정지할 때, 감쇠시킬 직전 이동 속도
        this.offScreenElapsed = 0; // 💡 화면 밖에 연속으로 머문 시간(ms) — 사진 회피 무시 발동 지연에 씀
        this.ignoredBoxId = null; // 💡 지금 안에 들어와 있어(또는 막 빠져나와 여백 밴드 안이라) 회피를 무시 중인 박스 id

        this.prevMouseX = x; this.prevMouseY = y;
        this.stableLowestFootY = y;
        this.renderItems = [];
    }

    applyDrag(deltaX) {
        this.rawX += deltaX;
    }

    applyDrag2D(deltaX, deltaY) {
        this.rawX += deltaX;
        this.rawY += deltaY;
    }

    // 💡 부착물(스티커/낙서 등)이 따라갈 기준점. 집 몸체의 실제 화면 위치.
    // this.cx/houseY는 원통좌표 위상 보정(shiftHouseWorld/Vertical) 전의 "로컬" 값이라,
    // sketch.js가 매 프레임 실어주는 renderShiftX/Y(화면 렌더링 시 translate()로 더해지는 값)를
    // 반드시 함께 더해야 실제 화면상 위치와 일치한다 — 이걸 빠뜨리면 집이 이동해서
    // shiftHouseWorld가 0이 아니게 되는 순간부터 부착물이 집을 따라가지 못하고 어긋난다.
    getAttachAnchor() {
        return {
            x: this.cx + (this.renderShiftX || 0),
            y: (this.houseY || this.cy) + (this.renderShiftY || 0)
        };
    }

    getHitboxRadius() {
        return 55 * this.charScale;
    }

    // 💡 집은 여전히 원형 히트박스 — 조약돌/박스와 공용 겹침 해소 함수를 쓰기 위해 동일한 형태로 감싼 것.
    getHitboxShape() {
        let r = this.getHitboxRadius();
        return { cx: this.cx, cy: this.cy, rx: r, ry: r, cyShift: 0 };
    }

    update(mx, my, isOverUI, isPopupOpen, boxes, dt, currentTime, offsetX = 0, offsetY = 0, forceAwake = false, doodlesList = []) {
        this.renderItems = [];

        this.cx = this.rawX + offsetX;
        this.cy = this.rawY + offsetY;

        // 💡 근처(일정 반경 안)에 드래그 가능한 오브젝트(새싹/안경/모자 등)가 있으면 눈길이
        // 그쪽을 향하도록 — drawObliqueHouse()가 이 값을 읽어서 시선(rawTargetX/Y) 계산에 쓴다.
        this._nearestDoodle = null;
        this._minDoodleDist = Infinity;
        for (let d of doodlesList) {
            let dd = dist(this.cx, this.cy, d.cx, d.cy);
            if (dd < this._minDoodleDist) { this._minDoodleDist = dd; this._nearestDoodle = d; }
        }

        let mouseSpeed = dist(mx, my, this.prevMouseX, this.prevMouseY);
        if (mouseSpeed > 0.5 && !isOverUI) { this.lastMoveTime = currentTime; }
        this.prevMouseX = mx; this.prevMouseY = my;

        // 💡 화면 밖(뷰포트 바깥)에 있을 때도 사진 회피를 계속하면, 화면 밖 사진들에 막혀 우회/감속을
        // 반복하느라 정작 화면 안으로 돌아오는 속도가 드래그 속도를 따라가지 못한다 — 보이지도 않는
        // 장애물을 피하는 게 의미가 없으므로, 이때는 모바일과 동일하게 사진만 걸러내고 조약돌/박스
        // 회피만 남긴다(그 둘은 화면 밖에서도 잠깐 스칠 수 있고, 상대적으로 자주 있는 일이 아니라
        // 무시해도 체감상 문제없다). 화면 안으로 돌아오는 즉시 다시 정상적으로 사진을 회피한다.
        // 다만 화면 밖으로 나가자마자 곧바로 발동하면 살짝 스치듯 나갔다 들어올 때도 반응해서
        // 어색하니, 연속으로 2초 이상 화면 밖에 머물렀을 때만 발동한다(OFFSCREEN_IGNORE_DELAY).
        const OFFSCREEN_IGNORE_DELAY = 2000; // ms
        const OFFSCREEN_SPEED_MULTIPLIER = 0.9; // 화면 밖에서 목표를 향해 곧장 이동할 때의 속도 배율
        let edgeMarginOffscreen = 100 * this.charScale;
        let isOffScreen = (typeof width === "number" && typeof height === "number") &&
            (this.cx < -edgeMarginOffscreen || this.cx > width + edgeMarginOffscreen ||
             this.cy < -edgeMarginOffscreen || this.cy > height + edgeMarginOffscreen);
        this.offScreenElapsed = isOffScreen ? (this.offScreenElapsed + dt) : 0;
        let ignorePhotosOffScreen = isOffScreen && this.offScreenElapsed >= OFFSCREEN_IGNORE_DELAY;
        // 💡 예전엔 모바일에서 사진을 장애물에서 아예 빼고 집이 항상 사진 위로(9000000+ 정렬키)
        // 지나다니게 했는데, PC버전의 "사진 옆을 바라보며 돌아 지나가는" 느낌이 사라져 보였다 —
        // sketch.js가 house.update()에 넘기는 boxes(=localObstaclesHouse)는 이미 사진 히트박스를
        // 안쪽으로 줄여둔 상태(HOUSE_PHOTO_HITBOX_INSET 등)라, 데스크톱과 동일하게 그대로 회피
        // 목록에 포함시키면 된다 — 모바일 전용 필터를 없애고 PC와 같은 경로를 탄다. 화면 밖 2초
        // 이상(ignorePhotosOffScreen)일 때만 기존처럼 사진을 무시(조약돌/박스만 회피)한다.
        let boxes_ = ignorePhotosOffScreen ? boxes.filter(b => b.id === 'pebble' || b.id === 'boxChar') : boxes;
        // 💡 모바일은 화면이 좁아 사진이 촘촘해서 기본 속도(baseEasing)로는 굼떠 보인다 — 살짝 올림
        // (요청 반영으로 1.3→1.6 추가 상향).
        const MOBILE_SPEED_BOOST = 1.6;

        let minBoxDist = Infinity; let targetBox = null; let boxSpeedFactor = 1.0;
        for (let b of boxes_) {
            let closestX = constrain(this.cx, b.x, b.x + b.w); let closestY = constrain(this.cy, b.y, b.y + b.h);
            let dToEdge = dist(this.cx, this.cy, closestX, closestY); let dToCenter = dist(this.cx, this.cy, b.cx, b.cy);
            if (dToCenter < minBoxDist) { minBoxDist = dToCenter; targetBox = b; }
            if (dToEdge < 180) { let factor = map(dToEdge, 0, 180, 0.8, 1.0); if (factor < boxSpeedFactor) { boxSpeedFactor = factor; } }
        }

        // 💡 마우스 커서가 가리키고 있는 박스를 집이 실제로 만난(우회 잠금이 걸린) 상태라면,
        // 제자리에 완전히 정지한다 — 단, 수면(앉기) 모드로는 들어가지 않는다.
        let hoveredBox = null;
        for (let b of boxes_) {
            if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) { hoveredBox = b; break; }
        }
        let isFrozenByHoveredBox = !!(hoveredBox && this.activeCollidingBoxId === hoveredBox.id);

        // 💡 우회 주행(벽 타기) 중에는 주변을 살피며 한눈파는 느낌으로 이동/걸음 속도를 조금 늦춘다.
        let detourSlowFactor = this.isDetouring ? 0.6 : 1.0;

        let virtualTargetX = mx; let targetY = my - 40 * this.charScale;
        if (isPopupOpen) { virtualTargetX = this.cx; targetY = this.cy; }

        let actualMoveX = 0; let actualMoveY = 0;
        if (isFrozenByHoveredBox) {
            // 💡 즉시 멈추지 않고, 멈추기 직전의 이동 속도(freezeVelX/Y)를 감쇠시키며 서서히 정지한다.
            this.freezeVelX *= 0.85; this.freezeVelY *= 0.85;
            if (abs(this.freezeVelX) < 0.03) this.freezeVelX = 0;
            if (abs(this.freezeVelY) < 0.03) this.freezeVelY = 0;
            actualMoveX = this.freezeVelX; actualMoveY = this.freezeVelY;

            this.rawX += actualMoveX;
            this.rawY += actualMoveY;
            this.cx = this.rawX + offsetX;
            this.cy = this.rawY + offsetY;
        } else if (this.sitRatio < 0.15 && !isOverUI && ignorePhotosOffScreen) {
            // 💡 화면 밖 2초 이상 + 사진 무시 모드: calculateFixedDetourPosition(장애물 회피 시스템)
            // 자체를 거치지 않고 목표를 향해 곧장 이동한다 — 조약돌/박스가 houseObstacles에 항상
            // 포함돼 있어서(boxes_.length가 사진을 걸러내도 0이 되지 않음) 아래 "일반" 분기로는
            // 계속 느린 baseEasing 속도만 타게 되므로, 이 전용 분기를 따로 둔다. 부스트 속도
            // (baseEasing*8, 아래 "장애물 없음" 분기와 동일)의 OFFSCREEN_SPEED_MULTIPLIER배로
            // 살짝 눌러서, 화면 안으로 돌아오는 순간 너무 튀듯 보이지 않게 한다.
            let easingBoost = 8 * OFFSCREEN_SPEED_MULTIPLIER;
            let prevCx = this.cx; let prevCy = this.cy;
            let targetCx = lerp(this.cx, virtualTargetX, this.baseEasing * easingBoost);
            let targetCy = lerp(this.cy, targetY, this.baseEasing * easingBoost);
            actualMoveX = targetCx - prevCx;
            actualMoveY = targetCy - prevCy;

            this.rawX += actualMoveX;
            this.rawY += actualMoveY;
            this.cx = this.rawX + offsetX;
            this.cy = this.rawY + offsetY;
            this.freezeVelX = actualMoveX; this.freezeVelY = actualMoveY; // 💡 다음에 멈출 때 감쇠 시작점으로 씀
        } else if (this.sitRatio < 0.15 && !isOverUI && boxes_.length > 0) {
            let mobileSpeed = window.isNarrowViewport ? MOBILE_SPEED_BOOST : 1.0;
            let stepX = (virtualTargetX - this.cx) * this.baseEasing * mobileSpeed * boxSpeedFactor * detourSlowFactor; let stepY = (targetY - this.cy) * this.baseEasing * mobileSpeed * boxSpeedFactor * detourSlowFactor;
            let calculatedStepSpeed = dist(0, 0, stepX, stepY); let charCollisionRadius = 25 * this.charScale;
            let nextPos = this.calculateFixedDetourPosition(this.cx, this.cy, virtualTargetX, targetY, boxes_, charCollisionRadius, calculatedStepSpeed);
            actualMoveX = nextPos.x - this.cx; actualMoveY = nextPos.y - this.cy;

            this.rawX += actualMoveX;
            this.rawY += actualMoveY;
            this.cx = this.rawX + offsetX;
            this.cy = this.rawY + offsetY;
            this.freezeVelX = actualMoveX; this.freezeVelY = actualMoveY; // 💡 다음에 멈출 때 감쇠 시작점으로 씀

            if (window.DEBUG_STEERING) {
                this.renderItems.push({ y: 999999, render: () => this.drawSteeringDebug() });
            }
        } else if (this.sitRatio < 0.15 && !isOverUI) {
            // 💡 이 분기(장애물 없음)는 원래 baseEasing*8(빠른 속도)을 썼는데, 데스크탑에서는
            // 사진이 항상 있어서 거의 항상 위 분기(느린 baseEasing)만 타서 체감상 문제가 없었다.
            // 모바일도 이제 사진을 다시 장애물로 쓰므로(위 분기가 기본이 됨) 이 분기는 드물게만
            // 타지만, 혹시 탈 경우에도 너무 빠르지 않도록 MOBILE_SPEED_BOOST 수준으로만 맞춘다.
            let easingBoost = window.isNarrowViewport ? MOBILE_SPEED_BOOST : 8;
            let prevCx = this.cx; let prevCy = this.cy;
            let targetCx = lerp(this.cx, virtualTargetX, this.baseEasing * easingBoost);
            let targetCy = lerp(this.cy, targetY, this.baseEasing * easingBoost);
            actualMoveX = targetCx - prevCx;
            actualMoveY = targetCy - prevCy;

            this.rawX += actualMoveX;
            this.rawY += actualMoveY;
            this.cx = this.rawX + offsetX;
            this.cy = this.rawY + offsetY;
            this.freezeVelX = actualMoveX; this.freezeVelY = actualMoveY; // 💡 다음에 멈출 때 감쇠 시작점으로 씀
        }

        let targetDist = dist(this.cx, this.cy, virtualTargetX, targetY);
        let dScale = (targetDist < 0.1) ? 0 : targetDist / 3;

        let targetSit = 0.0;
        if (isFrozenByHoveredBox) { targetSit = 0.0; } // 💡 가만히 서 있을 뿐 수면 모드는 아님
        else if (isPopupOpen) { targetSit = 1.0; }
        // 💡 자동재생 중엔 실제 마우스가 안 움직이거나(=idle timeout) 목표 지점에 딱 붙어 멈춰도
        // (targetDist<0.8) 잠들지 않게 한다 — 자동재생은 콘텐츠가 알아서 흘러가는 "관람" 상태라
        // 집이 잠들어버리면 화면이 허전해 보인다.
        else if (forceAwake) { targetSit = 0.0; }
        else { targetSit = (currentTime - this.lastMoveTime > this.sitDelay || targetDist < 0.8 || isOverUI) ? 1.0 : 0.0; }
        this.sitRatio = lerp(this.sitRatio, targetSit, 0.06);

        let movementSpeed = map(min(dScale, 100), 0, 100, 0.05, 0.25) * boxSpeedFactor * detourSlowFactor;
        if (isFrozenByHoveredBox) {
            // 💡 걸음 애니메이션도 몸 이동과 같은 감쇠 속도를 따라가며 서서히 잦아든다(뚝 끊기지 않게)
            movementSpeed = dist(0, 0, this.freezeVelX, this.freezeVelY) * 0.6;
        } else if (targetDist < 0.1) {
            movementSpeed = 0;
        }
        this.t += lerp(movementSpeed, 0, this.sitRatio);

        let motionIntensity = map(min(dScale, 100), 0, 60, 0.5, 0.5);
        // 💡 무언가(집 팝업이든 사진 상세보기든 다른 모달이든) 열려서 앉아있는 동안은 isLeft를
        // 그 상태가 되기 전 마지막 값으로 고정한다. isPopupOpen(집 자신의 팝업)만 보면, 예를 들어
        // 사진 상세 모달처럼 isOverUI는 true인데 isPopupOpen은 false인 경우를 놓쳐서, 그럴 때는
        // 앉아있는 채로 마우스만 좌우로 움직여도 매 프레임 isLeft가 뒤집히며 앉은 높이가 계속 흔들렸다.
        // isOverUI가 이미 isPopupOpen 케이스를 포함하는 더 넓은 조건이라 이것 하나로 충분하다.
        //
        // 💡 우회 기동(벽 타기) 중에는 실제 이동 방향이 목표(마우스) 방향과 반대로 잠깐 "뒷걸음질"
        // 칠 수 있다(calculateFixedDetourPosition이 슬라이딩 방향을 튕겨내는 경우). 그럴 때도
        // 계속 마우스 위치로만 얼굴 방향을 정하면 몸은 뒤로 가는데 눈은 계속 마우스 쪽을 보는
        // 것처럼 어긋나 보인다 — 다리 스윙 방향(아래 dirToMouseX)이 이미 같은 상황에서
        // actualMoveX/Y(실제 이동 방향)를 우선하는 것과 똑같은 조건으로, 눈/얼굴도 실제 이동
        // 방향을 우선하도록 맞춘다.
        if (!isOverUI) {
            if (this.activeCollidingBoxId !== null && dist(0, 0, actualMoveX, actualMoveY) > 0.05) {
                this.frozenIsLeft = actualMoveX < 0;
            } else {
                this.frozenIsLeft = mx < this.cx;
            }
        }
        let isLeft = this.frozenIsLeft;
        this.facingBlend = lerp(this.facingBlend, isLeft ? 1 : 0, 0.12);

        let targetAlign = isLeft ? 0 : 1; this.currentAlign = lerp(this.currentAlign, targetAlign, 0.08);
        let baseSwing1 = sin(this.t) * 22 * this.charScale * motionIntensity; let baseSwing2 = -sin(this.t) * 22 * this.charScale * motionIntensity;
        let legSwing1 = lerp(baseSwing1, 0, this.sitRatio); let legSwing2 = lerp(baseSwing2, 0, this.sitRatio);

        let dirToMouseX = 1; let dirToMouseY = 0;
        let moveLen = dist(0, 0, actualMoveX, actualMoveY);
        if (this.activeCollidingBoxId !== null && moveLen > 0.05) { dirToMouseX = actualMoveX / moveLen; dirToMouseY = actualMoveY / moveLen; }
        else { let toMouseX = virtualTargetX - this.cx; let toMouseY = targetY - this.cy; let len = dist(0, 0, toMouseX, toMouseY); if (len > 0.05) { dirToMouseX = toMouseX / len; dirToMouseY = toMouseY / len; } }

        let verticalFactor = abs(dirToMouseY); let lateralSpread = lerp(1.0, 0.4, verticalFactor);
        let frontLeftX = this.cx - 12 * this.charScale * lateralSpread; let frontRightX = this.cx + 22 * this.charScale * lateralSpread;
        let legBaseY = this.cy + 30 * this.charScale;
        if (isNaN(dirToMouseX) || !isFinite(dirToMouseX)) dirToMouseX = isLeft ? -1 : 1; if (isNaN(dirToMouseY) || !isFinite(dirToMouseY)) dirToMouseY = 0;

        let footX1_front = frontLeftX + legSwing1 * dirToMouseX; let footY1_front = legBaseY + 45 * this.charScale + legSwing1 * dirToMouseY - abs(legSwing1) * 0.4;
        let footX2_front = frontRightX + legSwing2 * dirToMouseX; let footY2_front = legBaseY + 45 * this.charScale + legSwing2 * dirToMouseY - abs(legSwing2) * 0.4;

        let sideOriginX = this.cx + 10 * this.charScale; let sideOriginY = this.cy + 60 * this.charScale;
        let dirX = cos(QUARTER_PI); let dirY = sin(QUARTER_PI);

        let footX1_side = sideOriginX + 10 * this.charScale * dirX + legSwing1 * dirToMouseX; let footY1_side = sideOriginY + 10 * this.charScale * dirY + 15 * this.charScale + legSwing1 * dirToMouseY;
        let footX2_side = sideOriginX + 45 * this.charScale * dirX + legSwing2 * dirToMouseX; let footY2_side = sideOriginY + 45 * this.charScale * dirY + 15 * this.charScale + legSwing2 * dirToMouseY;

        let finalFootX1 = lerp(footX1_front, footX1_side, this.currentAlign); let finalFootY1 = lerp(footY1_front, footY1_side, this.currentAlign);
        let finalFootX2 = lerp(footX2_front, footX2_side, this.currentAlign); let finalFootY2 = lerp(footY2_front, footY2_side, this.currentAlign);

        if (isNaN(finalFootX1) || !isFinite(finalFootX1)) finalFootX1 = frontLeftX; if (isNaN(finalFootY1) || !isFinite(finalFootY1)) finalFootY1 = legBaseY + 45 * this.charScale;
        if (isNaN(finalFootX2) || !isFinite(finalFootX2)) finalFootX2 = frontRightX; if (isNaN(finalFootY2) || !isFinite(finalFootY2)) finalFootY2 = legBaseY + 45 * this.charScale;

        let lowestFootY = max(finalFootY1, finalFootY2);

        let baselineFootY1_front = legBaseY + 45 * this.charScale;
        let baselineFootY2_front = legBaseY + 45 * this.charScale;
        let baselineFootY1_side = sideOriginY + 10 * this.charScale * dirY + 15 * this.charScale;
        let baselineFootY2_side = sideOriginY + 45 * this.charScale * dirY + 15 * this.charScale;
        let baselineFootY1 = lerp(baselineFootY1_front, baselineFootY1_side, this.currentAlign);
        let baselineFootY2 = lerp(baselineFootY2_front, baselineFootY2_side, this.currentAlign);
        let baselineLowestFootY = max(baselineFootY1, baselineFootY2);
        this.stableLowestFootY = lerp(this.stableLowestFootY, baselineLowestFootY, 0.05);

        let w = 70 * this.charScale; let h = 90 * this.charScale; let depth = 80 * this.charScale; let dy = -depth * sin(QUARTER_PI);

        // 💡 isLeft는 매 프레임 즉시 뒤집히는데, sitRatio→1(정지)일 때 houseY가 이 값을
        // 거의 그대로 따라가서 마우스가 this.cx를 넘나들 때마다 수십 px씩 순간이동했다.
        // isLeft 자체(다리 스윙 방향 등에 계속 쓰임)는 그대로 두고, houseY 점프의 원인이었던
        // 이 계산만 부드럽게 보간되는 facingBlend로 섞는다.
        let houseYSitLeft = lowestFootY - h/2 + 5 * this.charScale;
        let houseYSitRight = lowestFootY - (h/2 + dy) - 18 * this.charScale;
        let targetHouseYSit = lerp(houseYSitRight, houseYSitLeft, this.facingBlend);
        let walkBobbing = (abs(sin(this.t * 2)) * 8 * this.charScale * motionIntensity); let breathBobbing = sin(frameCount * 0.04) * 2.5 * this.charScale;
        let activeBobbing = lerp(walkBobbing, breathBobbing, this.sitRatio);

        let defaultHouseY = this.cy - activeBobbing; let houseY = lerp(defaultHouseY, targetHouseYSit, this.sitRatio);
        this.houseY = houseY; // 💡 부착물(낙서 등)이 참조할 수 있도록 인스턴스 속성으로 저장

        let startLegX1 = lerp(frontLeftX, sideOriginX + 10 * this.charScale * dirX, this.currentAlign); let startLegY1 = houseY + 20 * this.charScale;
        let startLegX2 = lerp(frontRightX, sideOriginX + 40 * this.charScale * dirX, this.currentAlign); let startLegY2 = houseY + 20 * this.charScale;

        let finalSitFootX1 = lerp(finalFootX1, startLegX1, this.sitRatio * 0.15); let finalSitFootY1 = finalFootY1;
        let finalSitFootX2 = lerp(finalFootX2, startLegX2, this.sitRatio * 0.15); let finalSitFootY2 = finalFootY2;

        let targetShear = 0;
        if (dScale > 1) { let maxShear = 0.25; let shearMagnitude = map(min(dScale, 120), 0, 120, 0, maxShear); targetShear = isLeft ? -shearMagnitude : shearMagnitude; }
        targetShear *= (1.0 - this.sitRatio); this.currentShear = lerp(this.currentShear, targetShear, 0.1);

        this.globalBubbleX = this.cx + w * 1.25 + this.currentShear * (-h/2);
        this.globalBubbleY = houseY - h * 0.8 + dy;

        this.renderItems.push({
            // 💡 y값 부호 버그: "-999999"였던 걸 "+999999"로 고침. 이 y는 실제 화면 좌표가 아니라
            // renderQueue 정렬(=그리는 순서) 기준값이라서, 음수로 두면 이 아이템이 맨 먼저(제일 뒤에)
            // 그려져 사진이 근처에 있으면 About 글자가 사진에 가려 안 보였다.
            y: this.globalBubbleY + 999999,
            render: () => {
                push();
                noStroke();
                if (window.isDarkMode) { fill(235, 235, 240, 230); } else { fill(40, 40, 45, 230); }
                textSize(13 * this.charScale);
                textStyle(BOLD);
                textAlign(CENTER, BOTTOM);
                text("About", this.globalBubbleX, this.globalBubbleY - 52 * this.charScale);
                pop();
            }
        });

        // 💡 굴뚝 연기는 집이 앉아있을 때(sitRatio가 높을 때)만 나오도록 — 걸어다니는 동안은 나오지 않는다
        if (this.sitRatio > 0.5) {
            let roofH = w / 2;
            let smokeX = this.cx + (2 * this.charScale) + this.currentShear * (-h/2 - roofH/2 + dy * 0.6 - 45 * this.charScale);
            let smokeY = houseY + (-h/2 - roofH/2 + dy * 0.6) - 55 * this.charScale;
            this.updateSmoke(smokeX, smokeY, this.charScale, true);
        } else if (this.smokeParticles.length > 0) {
            // 이미 떠 있는 연기 입자는 갑자기 사라지지 않고 자연스럽게 계속 페이드아웃되도록 새로 생성만 멈춘다
            this.updateSmoke(0, 0, this.charScale, false);
        }

        // 💡 다리/발이 몸통(아래 lowestFootY 항목)보다 먼저(뒤에) 그려지도록 정렬키를 살짝 낮춰서,
        // 몸통이 다리가 몸에 붙는 지점을 자연스럽게 덮게 하는 트릭 — 예전엔 이 차이가 150px/45*scale
        // 이나 돼서, 그 사이에 정렬키가 걸치는 사진(renderKind:'image', 정렬키=사진 세로 중앙)이
        // 있으면 그 사진이 다리보다 나중에(위에) 그려져 사진 위를 걸을 때 다리가 통째로 사진에
        // 가려 안 보이는 버그가 있었다 — 다리 vs 몸통 순서만 보장하면 되는 값이라 아주 작은 차이로
        // 줄여서, 그 사이에 다른 장애물의 정렬키가 끼어들 여지를 사실상 없앴다.
        this.renderItems.push({ y: lowestFootY - 2, render: () => { push(); stroke(window.isDarkMode ? 255 : 0); strokeWeight(2.5 * this.charScale); line(startLegX1, startLegY1, finalSitFootX1, finalSitFootY1); line(startLegX2, startLegY2, finalSitFootX2, finalSitFootY2); pop(); }});
        this.renderItems.push({ y: finalSitFootY1 - 1, render: () => this.drawObliqueFoot(finalSitFootX1, finalSitFootY1, this.charScale) });
        this.renderItems.push({ y: finalSitFootY2 - 1, render: () => this.drawObliqueFoot(finalSitFootX2, finalSitFootY2, this.charScale) });
        this.renderItems.push({ y: lowestFootY, render: () => { this.drawObliqueHouse(this.cx, houseY, this.charScale, isLeft, this.currentShear, this.sitRatio, targetBox, minBoxDist, virtualTargetX, targetY, isFrozenByHoveredBox, mx, my); }});

        // 💡 걸을 때는 걷기용 발 위치(stableLowestFootY) 기준으로 라벨을 두지만, 앉아있을 때는
        // 그 값이 실제로 그려지는 집 몸통 바닥(houseY + h/2)과 방향(isLeft)에 따라 어긋나서
        // 특정 방향으로 앉으면 텍스트가 집 몸통에 가려졌다. sitRatio만큼 실제 몸통 바닥 기준으로 섞는다.
        let houseBottomEdge = houseY + h / 2;
        let walkLabelY = this.stableLowestFootY + 15 * this.charScale;
        let sitLabelY = houseBottomEdge + 15 * this.charScale;
        let labelY = lerp(walkLabelY, sitLabelY, this.sitRatio);

        this.renderItems.push({
            y: labelY - 5,
            render: () => {
                push();
                noStroke();
                if (window.isDarkMode) { fill(230, 230, 235, 220); } else { fill(60, 70, 80, 220); }
                textSize(11.5); // 💡 LetterChar의 "따라오는 생각들"과 동일한 고정 크기로 맞춤(charScale 영향 안 받음)
                textStyle(BOLD);
                textAlign(CENTER, TOP);
                text(window.t("건축 프로젝트", "Architecture Projects"), this.cx, labelY);
                pop();
            }
        });
    }

    getRenderItems() { return this.renderItems; }

    drawTopLayer(mx, my) {
        let isBubbleHovered = dist(mx, my, this.globalBubbleX, this.globalBubbleY) < 40;
        push(); translate(this.globalBubbleX, this.globalBubbleY); scale(this.bubbleScale);
        let bw = 55; let bh = 32; let br = 10; let mby = -bh/2; rectMode(CENTER); noStroke();
        let outlineColor = isBubbleHovered ? 255 : 0; let innerColor = isBubbleHovered ? 0 : 255; let dotColor = isBubbleHovered ? 255 : 0;
        fill(outlineColor); beginShape(); vertex(-1, 0); vertex(-1, 14); vertex(13.5, 0); endShape(CLOSE); rect(0, mby, bw + 2.5, bh + 2.5, br + 1);
        fill(innerColor); beginShape(); vertex(0, -0.1); vertex(0, 12); vertex(12, 0); endShape(CLOSE); rect(0, mby, bw, bh, br);
        let dotSpacing = 12; let dotSize = 5 * this.dotScale; let dotStep = floor((frameCount / 18) % 4);
        fill(dotColor, (dotStep >= 1) ? 255 : 45); ellipse(-dotSpacing, mby, dotSize, dotSize);
        fill(dotColor, (dotStep >= 2) ? 255 : 45); ellipse(0, mby, dotSize, dotSize);
        fill(dotColor, (dotStep >= 3) ? 255 : 45); ellipse(dotSpacing, mby, dotSize, dotSize);
        pop();
    }

    checkBubbleClick(mx, my) {
        let touchPad = window.isTouchDevice ? 1.5 : 1.0;
        return dist(mx, my, this.globalBubbleX, this.globalBubbleY) < 40 * touchPad;
    }

    checkBodyClick(mx, my) {
        let touchPad = window.isTouchDevice ? 1.5 : 1.0;
        return dist(mx, my, this.cx, this.cy) < 90 * this.charScale * touchPad;
    }

    // 💡 면 판정(Face Detection) + 마우스 방향 스케이팅 + ㄷ자 함정 탈출(Bump & Flip)
    // 박스에 부딪히면 그 면(가로/세로)과 우회 방향을 "한 번만" 판정해서 박스를 완전히
    // 벗어날 때까지 그대로 고정한다. 이전 버전들이 겪은 제자리 진동/자석처럼 벽에 붙는
    // 현상은 전부 이 면 판정을 매 프레임 다시 계산해서 슬라이딩 도중 축이 바뀌었기
    // 때문이었다 — 그 판정을 잠그는 것만으로 해결된다.
    calculateFixedDetourPosition(currentX, currentY, targetX, targetY, obstacleBoxes, charRadius, moveSpeed) {
        let dirX = targetX - currentX;
        let dirY = targetY - currentY;
        let d = dist(0, 0, dirX, dirY);

        if (d < 1 || moveSpeed <= 0) {
            this.activeCollidingBoxId = null;
            this.currentDetourDir = 0;
            this.isDetouring = false;
            return { x: currentX, y: currentY };
        }

        // 💡 화면 밖에서 사진을 무시하고 빠르게 이동하다(위 offScreen 분기) 우연히 사진 히트박스
        // 한가운데에 나타난 채로 화면 안에 들어오면, 아래 "가장자리로 붙이는" 보정(min/max 클램프)이
        // 이미 안쪽 깊숙이 들어와 있는 좌표를 그 즉시 가장자리로 스냅시켜 순간이동한 것처럼 보였다.
        // 실제로 그 사진 안에 있는 동안은 그 사진 하나만 회피 대상에서 제외해서, 자연스럽게 걸어서
        // 빠져나갈 때까지는 아무 보정도 하지 않는다.
        //
        // 💡 다만 "실제 경계"만 기준으로 무시를 해제하면, 경계를 막 벗어난 바로 그 프레임에 곧장
        // 여백 밴드(margin) 안에서 "새 충돌"로 재판정되어 — 방금 나온 반대쪽 가장자리로 잘못
        // 스냅되며(아래 min/max 클램프가 "바깥에서 막 들어오는" 상황만 가정하기 때문) 또 순간이동
        // 하는 문제가 있었다. 그래서 한 번 무시하기 시작한 사진은 "여백 밴드까지 완전히" 벗어날
        // 때만 무시를 해제한다 — 그때는 이미 충분히 멀어져 있어 새로 충돌 판정이 걸려도 정상적인
        // (바깥에서 다가오는) 경우와 동일하게 처리된다.
        let ignoreMargin = charRadius + (16 * this.charScale);
        if (this.ignoredBoxId !== null) {
            let ib = obstacleBoxes.find(bb => bb.id === this.ignoredBoxId);
            let stillNearIgnored = ib &&
                currentX > ib.x - ignoreMargin && currentX < ib.x + ib.w + ignoreMargin &&
                currentY > ib.y - ignoreMargin && currentY < ib.y + ib.h + ignoreMargin;
            if (!stillNearIgnored) this.ignoredBoxId = null;
        }
        if (this.ignoredBoxId === null) {
            let insideBox = obstacleBoxes.find(b =>
                currentX > b.x && currentX < b.x + b.w && currentY > b.y && currentY < b.y + b.h
            );
            if (insideBox) this.ignoredBoxId = insideBox.id;
        }
        if (this.ignoredBoxId !== null) {
            obstacleBoxes = obstacleBoxes.filter(b => b.id !== this.ignoredBoxId);
        }

        let normalDirX = dirX / d;
        let normalDirY = dirY / d;
        let nextX = currentX + normalDirX * moveSpeed;
        let nextY = currentY + normalDirY * moveSpeed;

        let margin = charRadius + (16 * this.charScale);
        // 💡 붙잡을 때(margin)보다 놓을 때(releaseMargin)를 더 넉넉하게 둔다(고전적인 히스테리시스).
        // 벽을 타는 한 스텝(moveSpeed*1.15)이 margin 폭보다 크면, 스케이팅 도중 순간적으로 그
        // 밴드를 살짝 넘어섰다가 잠금이 풀리고 → 다음 프레임에 완전히 새로운 방향/축으로
        // 재판정되는 일이 반복되며 벽에 붙어 떠는 것처럼 보였다. 놓는 기준에 여유를 주면
        // 이 한 프레임짜리 오버슈트로는 잠금이 풀리지 않는다.
        let releaseMargin = margin + moveSpeed * 3 + 20;
        let activeBox = null;

        // 1. 이미 우회 중인 박스가 있다면, 그 박스를 완전히 벗어날 때까지 상태를 유지한다.
        // 💡 obstacleBoxes는 매 프레임 sketch.js의 .map()이 새로 만들어내는 스냅샷 배열이라
        // 객체 참조를 그대로 들고 있으면 다음 프레임엔 이미 유령 객체가 된다(스크롤 중 좌표가
        // 갱신되지 않고, ㄷ자 탈출의 "다른 박스"판정도 항상 다른 객체로 오판된다). 그래서 객체
        // 자체가 아니라 id만 잠그고, 매 프레임 넘어온 최신 obstacleBoxes에서 그 id를 다시 찾는다.
        if (this.activeCollidingBoxId !== null) {
            let b = obstacleBoxes.find(bb => bb.id === this.activeCollidingBoxId);
            if (b && currentX > b.x - releaseMargin && currentX < b.x + b.w + releaseMargin &&
                currentY > b.y - releaseMargin && currentY < b.y + b.h + releaseMargin) {
                activeBox = b;
            }
        }

        // 2. 새로운 충돌을 감지했을 때만 "부딪힌 면"과 "스케이팅 방향"을 새로 판정한다.
        if (!activeBox) {
            for (let b of obstacleBoxes) {
                let minX = b.x - margin, maxX = b.x + b.w + margin;
                let minY = b.y - margin, maxY = b.y + b.h + margin;

                // 목표(마우스)로 가는 직선이 이 박스를 스치는지(nextX,Y) 뿐 아니라, 지금 실제로
                // 그 박스 여유 밴드 안에 서 있는지(currentX,Y)도 함께 본다. 전자만 보면 마우스가
                // 박스 반대편으로 넘어가는 순간 "직선이 더 이상 박스를 스치지 않는다"는 이유로
                // 잠금이 풀렸다가 바로 다음 프레임에 새 방향으로 재획득하는 걸 반복하며 벽에
                // 붙어 떠는 것처럼 보였다 — 실제 위치 기준도 함께 봐야 이미 붙어있는 동안은
                // 잠금이 풀리지 않는다.
                let projectedHit = (nextX > minX && nextX < maxX && nextY > minY && nextY < maxY);
                let currentHit = (currentX > minX && currentX < maxX && currentY > minY && currentY < maxY);
                if (projectedHit || currentHit) {
                    activeBox = b;
                    this.activeCollidingBoxId = b.id;

                    let inSpanY = (currentY >= b.y - charRadius && currentY <= b.y + b.h + charRadius);
                    let inSpanX = (currentX >= b.x - charRadius && currentX <= b.x + b.w + charRadius);
                    if (inSpanY && !inSpanX) this.blockedAxisIsX = true;
                    else if (inSpanX && !inSpanY) this.blockedAxisIsX = false;
                    else this.blockedAxisIsX = (abs(normalDirX) > abs(normalDirY));

                    // 💡 이 순간의 접근 방향을 그대로 고정 — 이후 마우스가 반대로 넘어가도 재계산 안 함
                    this.pinnedNormalDirX = normalDirX;
                    this.pinnedNormalDirY = normalDirY;

                    this.currentDetourDir = this.blockedAxisIsX
                        ? ((targetY >= currentY) ? 1 : -1)
                        : ((targetX >= currentX) ? 1 : -1);
                    break;
                }
            }
        }

        // 3. 우회 주행: 판정을 다시 하지 않고 잠긴 면/방향을 그대로 사용해 미끄러진다.
        if (activeBox && this.currentDetourDir !== 0) {
            let b = activeBox;
            let minX = b.x - margin, maxX = b.x + b.w + margin;
            let minY = b.y - margin, maxY = b.y + b.h + margin;
            let blockedAxisIsX = this.blockedAxisIsX;

            let plannedNextX = nextX;
            let plannedNextY = nextY;

            if (blockedAxisIsX) {
                plannedNextX = this.pinnedNormalDirX > 0 ? min(nextX, minX) : max(nextX, maxX);
                plannedNextY = currentY + (this.currentDetourDir * moveSpeed * 1.15);
            } else {
                plannedNextY = this.pinnedNormalDirY > 0 ? min(nextY, minY) : max(nextY, maxY);
                plannedNextX = currentX + (this.currentDetourDir * moveSpeed * 1.15);
            }

            // ㄷ자 함정 탈출: 미끄러지다 다른 박스에 또 막히면 방향을 반전한다.
            let now = millis();
            if (now > this.detourFlipCooldown) {
                for (let otherBox of obstacleBoxes) {
                    if (otherBox.id === activeBox.id) continue;
                    let oMinX = otherBox.x - margin, oMaxX = otherBox.x + otherBox.w + margin;
                    let oMinY = otherBox.y - margin, oMaxY = otherBox.y + otherBox.h + margin;

                    if (plannedNextX > oMinX && plannedNextX < oMaxX && plannedNextY > oMinY && plannedNextY < oMaxY) {
                        this.currentDetourDir *= -1;
                        this.detourFlipCooldown = now + 400;
                        if (blockedAxisIsX) plannedNextY = currentY + (this.currentDetourDir * moveSpeed * 1.15);
                        else plannedNextX = currentX + (this.currentDetourDir * moveSpeed * 1.15);
                        break;
                    }
                }
            }

            nextX = plannedNextX;
            nextY = plannedNextY;
            this.isDetouring = true; // 💡 우회 주행 중 — 주변을 살피며 한눈파는 듯 이동/걸음 속도를 늦춤
        } else {
            this.activeCollidingBoxId = null;
            this.currentDetourDir = 0;
            this.pinnedNormalDirX = 0;
            this.pinnedNormalDirY = 0;
            this.isDetouring = false;
        }

        // 화면 상/하단 밖으로 캐릭터가 나가지 않도록 세로축만 하드 클램프
        // (가로는 드래그 패닝과 얽혀있어 클램프하면 패닝할 때 캐릭터가 끌려다니는 것처럼 보인다)
        // 💡 모바일은 세로가 곧 스크롤 축이라(가로가 패닝인 데스크탑과 반대) 이 클램프를 그대로 두면
        // 스크롤해서 집을 화면 밖으로 보내려 해도 매 프레임 화면 안으로 다시 끌려 들어와 "화면 밖으로
        // 안 나간다"가 됨 — 데스크탑 MAIN 모드에서만 적용한다.
        // 💡 데스크탑 GALLERY 모드도 같은 이유로 제외한다 — 그 모드는 offsetY가 세로 스크롤 축이라
        // (mouseWheel()이 확대/축소 대신 offsetY를 갱신) 모바일과 동일하게 "스크롤해서 집을 화면
        // 밖으로 보내는" 상황이 정상적으로 일어나야 하는데, 이 클램프가 있으면 모바일과 똑같은
        // 이유로 집이 화면 밖으로 안 나가고 매 프레임 다시 끌려 들어왔다.
        if (typeof height === "number" && !window.isNarrowViewport && !window.isGalleryMode) {
            let edgeMargin = 100 * this.charScale;
            nextY = constrain(nextY, edgeMargin, height - edgeMargin);
        }

        if (window.DEBUG_STEERING) {
            this._debugSteer = { x: currentX, y: currentY, normalDirX, normalDirY, activeBox, blockedAxisIsX: this.blockedAxisIsX, dir: this.currentDetourDir };
            if (!this._steerHistory) this._steerHistory = [];
            this._steerHistory.push({
                t: (typeof frameCount !== "undefined") ? frameCount : 0,
                x: Math.round(currentX * 100) / 100, y: Math.round(currentY * 100) / 100,
                resultX: (nextX - currentX) || 0, resultY: (nextY - currentY) || 0,
                moveSpeed, hasBox: !!activeBox, blockedAxisIsX: this.blockedAxisIsX, dir: this.currentDetourDir
            });
            if (this._steerHistory.length > 1500) this._steerHistory.shift();
        }

        return { x: nextX, y: nextY };
    }

    // 💡 우회 상태 시각화: 파랑=목표(마우스) 방향, 주황 사각형=현재 잠긴 박스+마진,
    // 빨강 텍스트=현재 면 판정(H/V)과 스케이팅 방향
    drawSteeringDebug() {
        let s = this._debugSteer;
        if (!s) return;
        push();
        translate(s.x, s.y);

        strokeWeight(2);
        stroke(60, 120, 255);
        line(0, 0, s.normalDirX * 55, s.normalDirY * 55);

        if (s.activeBox) {
            let b = s.activeBox;
            noFill();
            stroke(255, 150, 0, 220);
            strokeWeight(2);
            rectMode(CORNER);
            rect(b.x - s.x, b.y - s.y, b.w, b.h);

            noStroke();
            fill(230, 30, 30);
            textSize(11);
            textAlign(LEFT, TOP);
            text(`${s.blockedAxisIsX ? "X-blocked" : "Y-blocked"} dir:${s.dir}`, 10, -20);
        }

        pop();
    }

    drawObliqueFoot(x, y, s) {
        push();
        translate(x, y);
        applyMatrix(1, 0, -cos(QUARTER_PI), sin(QUARTER_PI), 0, 0);
        fill(window.isDarkMode ? 255 : 0);
        ellipse(0, 0, 25 * s, 15 * s);
        pop();
    }

    // 💡 이전에는 연기를 즉시(push/translate/ellipse) 그렸는데, 이게 renderQueue(사진/집 몸체 등이
    // y값으로 정렬돼서 그려지는 큐) 바깥에서 update() 시점에 먼저 그려지는 거라 이후에 그려지는
    // 사진에 항상 덮여서 "연기가 사진 밑으로" 나오는 것처럼 보였다. 다른 렌더 항목들과 동일하게
    // renderItems에 넣어서 정상적으로 y-정렬에 참여하도록 고쳤다.
    updateSmoke(spawnX, spawnY, s, shouldSpawn) {
        if (shouldSpawn && frameCount % 25 === 0) {
            this.smokeParticles.push({ x: spawnX, y: spawnY, size: random(10, 20) * s, vx: random(-0.3, 0.3) * s, vy: random(-0.8, -1.5) * s, alpha: 255 });
        }

        for (let i = this.smokeParticles.length - 1; i >= 0; i--) {
            let p = this.smokeParticles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.alpha -= 1.8;
            p.size += 0.15 * s;

            if (p.alpha <= 0) {
                this.smokeParticles.splice(i, 1);
                continue;
            }

            this.renderItems.push({
                y: p.y,
                render: () => {
                    push();
                    translate(p.x, p.y);
                    applyMatrix(1, 0, -cos(QUARTER_PI), sin(QUARTER_PI), 0, 0);
                    fill(200, p.alpha);
                    noStroke();
                    ellipse(25 * s, 0, p.size * 1.5, p.size);
                    pop();
                }
            });
        }
    }

    drawObliqueHouse(x, y, s, isLeft, shearX, currentSitRatio, targetBox, minBoxDist, worldTargetX, worldTargetY, isFrozenByHoveredBox, cursorX, cursorY) {
        push(); translate(x, y); applyMatrix(1, 0, shearX, 1, 0, 0); noStroke();
        let w = 70 * s; let h = 90 * s; let depth = 80 * s; let overhang = 13 * s; let roofH = w / 2; let dx = depth * cos(QUARTER_PI); let dy = -depth * sin(QUARTER_PI);
        let rawTargetX = worldTargetX; let rawTargetY = worldTargetY;
        // 💡 커서가 가리키는 박스 앞에 멈춰 서 있는 동안은(isFrozenByHoveredBox) 박스 중앙이 아니라
        // 실제 커서 위치를 향해 시선이 움직인다 — 커서가 박스 밖으로 나가는 순간 이 조건이 풀리며
        // (update()에서 매 프레임 다시 판정) 아래의 기존 로직(박스 중앙 응시)으로 자연히 되돌아간다.
        if (isFrozenByHoveredBox) { rawTargetX = cursorX; rawTargetY = cursorY; }
        // 💡 근처(일정 반경 안)에 드래그 가능한 오브젝트(새싹/안경/모자 등)가 있으면 사진보다도
        // 그쪽을 먼저 바라본다 — update()가 매 프레임 미리 찾아둔 가장 가까운 오브젝트.
        else if (this._nearestDoodle && this._minDoodleDist < 220) { rawTargetX = this._nearestDoodle.cx; rawTargetY = this._nearestDoodle.cy; }
        else if (targetBox && minBoxDist < 260) { rawTargetX = targetBox.cx; rawTargetY = targetBox.cy; }
        this.lookX = lerp(this.lookX, rawTargetX, 0.08); this.lookY = lerp(this.lookY, rawTargetY, 0.08);
        let localTargetX = this.lookX - x; let localTargetY = this.lookY - y;
        let targetDistToEye = dist(0, 0, localTargetX, localTargetY); let angleToTarget = (targetDistToEye > 0.1) ? atan2(localTargetY, localTargetX) : (isLeft ? PI : 0);
        let eyeDist = min(targetDistToEye * 0.02, 10.0) * s; let eyeMoveX = cos(angleToTarget) * eyeDist; let eyeMoveY = sin(angleToTarget) * eyeDist;
        let pupilDist = min(targetDistToEye * 0.04, 13.5) * s; let pupilMoveX = cos(angleToTarget) * pupilDist; let pupilMoveY = sin(angleToTarget) * pupilDist;
        let randomAngleOffset = map(noise(frameCount * 0.08), 0, 1, -HALF_PI, HALF_PI); let targetDoorAngle = angleToTarget + randomAngleOffset;
        let doorDist = min(targetDistToEye * 0.03, 2.0) * s; let doorMoveX = cos(targetDoorAngle) * doorDist; let doorMoveY = sin(targetDoorAngle) * doorDist;
        fill(220); beginShape(); vertex(w/2, h/2); vertex(w/2 + dx, h/2 + dy); vertex(w/2 + dx, -h/2 + dy); vertex(w/2, -h/2); endShape(CLOSE);
        fill(230, 0, 0); beginShape(); vertex(w/2 + overhang, -h/2 + overhang); vertex(w/2 + overhang + dx, -h/2 + overhang + dy); vertex(dx, -h/2 - roofH + dy); vertex(0, -h/2 - roofH); endShape(CLOSE);
        fill(240); beginShape(); vertex(-w/2, h/2); vertex(w/2, h/2); vertex(w/2, -h/2); vertex(0, -h/2 - roofH); vertex(-w/2, -h/2); endShape(CLOSE);
        stroke(0); strokeWeight(3 * s); line(-w/2 - overhang, -h/2 + overhang, 0, -h/2 - roofH); line(w/2 + overhang, -h/2 + overhang, 0, -h/2 - roofH); noStroke();
        fill(0); rect(w/2 - 25 * s + doorMoveX, h/2 - 10 * s + doorMoveY, 8 * s, 5 * s);
        let eyeR = 15 * s;
        push(); translate(10 * s + eyeMoveX, -20 * s + eyeMoveY); stroke(0); strokeWeight(s * 2.5); fill(255); ellipse(0, 0, eyeR * 2, eyeR * 2); noStroke(); if (isLeft) { fill(0); ellipse(pupilMoveX - eyeMoveX, pupilMoveY - eyeMoveY, eyeR * 0.9, eyeR * 1.1); } if (currentSitRatio > 0.01) { fill(0); let angleSpread = map(currentSitRatio, 0, 1, 0, PI); arc(0, 0, eyeR * 2.1, eyeR * 2.1, PI + HALF_PI - angleSpread, PI + HALF_PI + angleSpread, CHORD); } pop();
        push(); translate(0 + eyeMoveX, 10 * s + eyeMoveY); stroke(0); strokeWeight(s * 2.5); fill(255); ellipse(0, 0, eyeR * 2, eyeR * 2); noStroke(); if (isLeft) { fill(0); ellipse(pupilMoveX - eyeMoveX, pupilMoveY - eyeMoveY, eyeR * 0.9, eyeR * 1.1); } if (currentSitRatio > 0.01) { fill(0); let angleSpread = map(currentSitRatio, 0, 1, 0, PI); arc(0, 0, eyeR * 2.1, eyeR * 2.1, PI + HALF_PI - angleSpread, PI + HALF_PI + angleSpread, CHORD); } pop();
        push(); stroke(0); strokeWeight(s * 2.5); translate(w/2, 0); applyMatrix(1, -1, 0, 1, 0, 0); let winW = 20 * s; let winH = 40 * s; let wX1 = 10 * s; let wX2 = 30 * s; let wY = -5 * s;
        push(); translate(wX1, wY); fill(255); rect(eyeMoveX, eyeMoveY, winW, winH); if (!isLeft) { let winEyeR = 5 * s; fill(0); ellipse(winW/2 + pupilMoveX, winH/2 + pupilMoveY, winEyeR * 2.5, winEyeR * 4); } noStroke(); fill(0); rect(eyeMoveX, eyeMoveY, winW, winH * currentSitRatio); pop();
        push(); stroke(0); strokeWeight(s * 2.5); translate(wX2, wY); fill(255); rect(eyeMoveX, eyeMoveY, winW, winH); if (!isLeft) { let winEyeR = 5 * s; fill(0); ellipse(winW/2 + pupilMoveX, winH/2 + pupilMoveY, winEyeR * 2.5, winEyeR * 4); } noStroke(); fill(0); rect(eyeMoveX, eyeMoveY, winW, winH * currentSitRatio); pop(); pop();
        let chimX = 25 * s; let chimY = -h/2 - roofH/2 + dy*0.6; let chimW = 14 * s; let chimH = 45 * s; noStroke(); fill(230); ellipse(chimX, chimY, chimW, chimW * 0.5); rect(chimX - chimW/2, chimY - chimH, chimW, chimH); ellipse(chimX, chimY - chimH, chimW, chimW * 0.5); fill(150); ellipse(chimX, chimY - chimH, winW * 0.425, winW * 0.2);
        pop();
    }
}
