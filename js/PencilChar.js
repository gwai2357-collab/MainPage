// js/PencilChar.js

// 💡 모바일에서 연필을 막 집어든 직후, 조작법 안내 말풍선을 띄워두는 지속 시간(ms).
const PENCIL_MOBILE_HINT_DURATION_MS = 4000;

class PencilChar {
    constructor(x, y, scale = 1.0) {
        this.charScale = scale;

        this.rawX = x;
        this.rawY = y;
        this.cx = x;
        this.cy = y;

        this.isAttached = false;
        this.isDrawing = false;
        this.cooldownTimer = 0;

        this.angle = QUARTER_PI;
        this.targetAngle = QUARTER_PI;

        this.liftOffset = 0;
        this.targetLiftOffset = 0;

        this.motionLeanAngle = 0;

        this.strokes = [];
        this.currentStroke = null;
        this.strokePrimed = false;

        this.lastRightClickTime = 0;
        this.rightDoubleClickThreshold = 300;

        // ✏️ 모바일 터치 홀드 상태 머신 (탭/꾹누르기/3초누르기 구분용)
        this.isTouchHolding = false;
        this.touchPressStartTime = 0;
        this.hasFiredMediumPress = false; // '꾹 누르기'(그리기 토글) 1회 발화 여부
        this.hasFiredLongPress = false;   // '3초 누르기'(놓기) 1회 발화 여부
        this.MEDIUM_PRESS_MS = 500;       // 이 시간 이상 누르고 있으면 '꾹 누르기'로 판정
        this.LONG_PRESS_MS = 3000;        // 이 시간 이상이면 '3초 누르기'로 판정
        // 💡 꾹누르기/3초누르기는 "제자리에서" 누르고 있는 것만 인정한다 — 단순히 시간이 오래
        // 지났다고 발화되면, 그림을 그리려고 드래그하는 중에도 시간이 지났다는 이유로 그리기
        // 토글/내려놓기가 끼어들어버린다. 이 반경 밖으로 손가락이 벗어나면 그 시점을 새 기준점으로
        // 잡고 홀드 타이머를 리셋한다(움직이는 동안엔 절대 발화 안 됨).
        this.touchHoldStartX = 0;
        this.touchHoldStartY = 0;
        this.HOLD_STILL_THRESHOLD = 10;

        // 💡 모바일 전용 말풍선 텍스트 — 자유롭게 문구 조정 가능
        this.mobileBubbleText = "이야기 보러가기";
        // 💡 모바일에서 막 집어든(attach) 직후 잠깐, "이야기 보러가기" 대신 조작법 안내를 먼저
        // 보여준다(요청 반영) — 호버가 없는 터치 환경에서는 이게 유일한 안내 기회이기 때문.
        this.mobileHintLines = ["꾹 눌러 펜 내리기", "3초 꾹 눌러 펜 놓기"];
        this.attachedAt = -99999;

        this.lastLeftClickTime = 0;
        this.leftDoubleClickThreshold = 350;

        // 💡 낙서가 호스트 캐릭터(조약돌 등)에 부착될지 판정하는 반경.
        //    넉넉하지만 아주 넓지는 않게 — 필요시 이 값만 조정.
        this.attachRadius = 140;

        this.bw = 55;
        this.bh = 32;
        this.bubbleScale = 1.0;
        this.dotScale = 1.0;
        this.bubbleX = x;
        this.bubbleY = y;
        this.hitX = x;
        this.hitY = y;

        // 💬 연필을 들었을 때 조작법 안내 툴팁 (조약돌 댓글 말풍선의 "잠깐 있다가 한 글자씩 타이핑" 방식 참고)
        this.tooltipLines = ["더블클릭: 이야기 보러 가기", "우클릭: 연필 그리기/떼기", "우 더블클릭: 연필 내려놓기"];
        this.tooltipFullText = this.tooltipLines.join('\n');
        this.tooltipTextSize = 11.5;
        this.tooltipBubbleW = this.bw;
        this.tooltipBubbleH = this.bh;

        // 'idle' | 'typing' | 'holding' | 'shrinking'
        this.tooltipState = 'idle';
        this.tooltipTypedIndex = 0;
        this.tooltipLastTypeTime = 0;
        this.tooltipTypeSpeed = 45;      // 글자당 ms (조약돌과 동일)
        this.tooltipDelayMs = 400;       // 들어 올린 뒤 타이핑이 시작되기까지의 지연
        this.tooltipDelayUntil = 0;
        this.wasAttached = false;

        this.renderItems = [];
    }

    applyDrag(deltaX) {
        if (!this.isAttached) this.rawX += deltaX;
    }

    applyDrag2D(deltaX, deltaY) {
        if (!this.isAttached) { this.rawX += deltaX; this.rawY += deltaY; }
    }

    screenToWorld(sx, sy) {
        if (!window.isGalleryMode) {
            let camWorldX = -offsetX + width / 2;
            // 💡 모바일 MAIN 모드는 세로로도 스크롤되므로(mobileScrollOffset), Y도 가로와 동일한
            // 원리로 "월드" 좌표로 기록해야 한다 — 안 그러면 그림이 화면에 고정된 좌표로 박제돼서
            // 스크롤해도 안 따라오고, house/pebble/box/doodle과 달리 낙서만 뒤에 남는다.
            let worldY = window.isNarrowViewport ? (sy - mobileScrollOffset) : sy;
            return { x: sx - width / 2 + camWorldX, y: worldY };
        } else {
            return { x: sx - width / 2 - offsetX, y: sy - height / 2 - offsetY };
        }
    }

    // 💡 개별 좌표를 현재 카메라 위치와 가장 가까운 화면 좌표로 변환
    worldToScreen(wx, wy) {
        if (!window.isGalleryMode) {
            let camWorldX = -offsetX + width / 2;
            let shift = Math.round((camWorldX - wx) / loopWidth) * loopWidth;
            let effectiveWorldX = wx + shift;

            // 💡 모바일 MAIN 모드: 가로와 동일한 원통(loop) 보정을 세로(mobileScrollOffset/loopHeight)에도 적용
            let screenY = wy;
            if (window.isNarrowViewport) {
                let camWorldY = -mobileScrollOffset + height / 2;
                let shiftY = Math.round((camWorldY - wy) / loopHeight) * loopHeight;
                let effectiveWorldY = wy + shiftY;
                screenY = height / 2 + (effectiveWorldY - camWorldY);
            }

            return { x: width / 2 + (effectiveWorldX - camWorldX), y: screenY };
        } else {
            return { x: width / 2 + wx + offsetX, y: height / 2 + wy + offsetY };
        }
    }

    // hostCandidates: [{ ref: pebble, anchor: pebble.getAttachAnchor() }, ...] — 부착 판정용 후보 목록
    update(mx, my, offsetXParam = 0, offsetYParam = 0, hostCandidates = []) {
        this.renderItems = [];
        let s = this.charScale;

        // ✏️ 모바일 터치 홀드 판정: "제자리에서" 누르고 있을 때만 인정한다. 손가락이 기준점에서
        // HOLD_STILL_THRESHOLD 밖으로 벗어나면(그림을 그리려고 드래그하는 중) 그 시점을 새 기준점으로
        // 잡고 타이머를 리셋 — 그림을 그리는 동안엔 절대 꾹누르기/3초누르기가 끼어들지 않는다.
        if (this.isTouchHolding && this.isAttached) {
            let movedFromHoldStart = dist(mx, my, this.touchHoldStartX, this.touchHoldStartY);
            if (movedFromHoldStart > this.HOLD_STILL_THRESHOLD) {
                this.touchHoldStartX = mx;
                this.touchHoldStartY = my;
                this.touchPressStartTime = millis();
                this.hasFiredMediumPress = false;
                this.hasFiredLongPress = false;
            } else {
                let held = millis() - this.touchPressStartTime;

                if (!this.hasFiredMediumPress && held >= this.MEDIUM_PRESS_MS) {
                    this.hasFiredMediumPress = true;
                    // '꾹 누르기' = 데스크탑 우클릭 토글과 동일한 그리기 모드 전환
                    this.isDrawing = !this.isDrawing;
                    if (this.isDrawing) {
                        this.targetLiftOffset = 0;
                    } else {
                        this.targetLiftOffset = -40 * s;
                    }
                    this.currentStroke = null;
                    this.strokePrimed = false;
                }

                if (!this.hasFiredLongPress && held >= this.LONG_PRESS_MS) {
                    this.hasFiredLongPress = true;
                    // '3초 누르기' = 완전히 내려놓기 (그리기 토글 상태 무시하고 최종 우선)
                    this.dropPencil();
                }
            }
        }

        if (!this.isAttached) {
            this.cx = this.rawX + offsetXParam;
            this.cy = this.rawY + offsetYParam;
        }

        let prevCX = this.cx;
        let prevCY = this.cy;

        if (!this.isAttached && millis() > this.cooldownTimer) {
            let d = dist(mx, my, this.cx, this.cy);
            if (d < 100 * s) {
                this.isAttached = true;
                this.isDrawing = false;
                this.targetLiftOffset = -40 * s;
            }
        }

        if (this.isAttached) {
            this.targetAngle = 0;
            this.liftOffset = lerp(this.liftOffset, this.targetLiftOffset, 0.2);

            // 💡 터치에서도 데스크탑과 동일하게 연필이 계속 손가락을 따라간다(붙어있는 동안 항상).
            this.cx = lerp(this.cx, mx, 0.4);
            this.cy = lerp(this.cy, my + this.liftOffset, 0.4);

            this.rawX = this.cx - offsetXParam;
            this.rawY = this.cy - offsetYParam;

            let vx = this.cx - prevCX;
            let vy = this.cy - prevCY;
            let speed = sqrt(vx * vx + vy * vy);

            let targetLeanAngle = 0;
            if (speed > 0.001) {
                let leanAmount = constrain(speed * 0.035, 0, 0.3);
                let oppX = -vx / speed;
                let oppY = -vy / speed;
                let baseX = 0;
                let baseY = -1;
                let mixX = baseX * (1 - leanAmount) + oppX * leanAmount;
                let mixY = baseY * (1 - leanAmount) + oppY * leanAmount;
                let mixLen = sqrt(mixX * mixX + mixY * mixY);
                if (mixLen > 0) {
                    mixX /= mixLen; mixY /= mixLen;
                    targetLeanAngle = atan2(mixY, mixX) + HALF_PI;
                }
            }
            this.motionLeanAngle = lerp(this.motionLeanAngle, targetLeanAngle, 0.12);

            if (this.isDrawing) {
                if (!this.strokePrimed) {
                    let downDistance = abs(this.liftOffset - this.targetLiftOffset);
                    if (downDistance < 1.5) {
                        this.strokePrimed = true;

                        // 💡 획 시작 시점에 딱 한 번만 호스트 근접 판정 (획 단위 부착 — 획 중간에는 바뀌지 않음)
                        //    호스트별로 다른 판정 범위(h.radius)를 줄 수 있음. 없으면 기본값(this.attachRadius) 사용.
                        let attachedHost = null;
                        let closestDist = Infinity;
                        for (let h of hostCandidates) {
                            let r = (h.radius !== undefined) ? h.radius : this.attachRadius;
                            let d = dist(mx, my, h.anchor.x, h.anchor.y);
                            if (d < r && d < closestDist) {
                                attachedHost = h.ref;
                                closestDist = d;
                            }
                        }

                        if (attachedHost) {
                            // 💡 부착 획: points를 "호스트 anchor 기준 상대좌표"로 저장 (월드/모드 개념 불필요)
                            let anchor = attachedHost.getAttachAnchor();
                            this.currentStroke = {
                                points: [{ x: mx - anchor.x, y: my - anchor.y }],
                                attachedTo: attachedHost
                            };
                        } else {
                            this.currentStroke = { points: [this.screenToWorld(mx, my)], attachedTo: null, mode: window.isGalleryMode ? 'gallery' : 'main' };
                        }
                        this.strokes.push(this.currentStroke);
                    }
                } else if (this.currentStroke) {
                    let pts = this.currentStroke.points;
                    let last = pts[pts.length - 1];
                    if (last) {
                        let lastScreen;
                        if (this.currentStroke.attachedTo) {
                            let anchor = this.currentStroke.attachedTo.getAttachAnchor();
                            lastScreen = { x: anchor.x + last.x, y: anchor.y + last.y };
                        } else {
                            lastScreen = this.worldToScreen(last.x, last.y);
                        }
                        if (dist(mx, my, lastScreen.x, lastScreen.y) > 4) {
                            if (this.currentStroke.attachedTo) {
                                let anchor = this.currentStroke.attachedTo.getAttachAnchor();
                                pts.push({ x: mx - anchor.x, y: my - anchor.y });
                            } else {
                                pts.push(this.screenToWorld(mx, my));
                            }
                        }
                    }
                }
            }
        } else {
            this.targetAngle = QUARTER_PI;
            this.liftOffset = lerp(this.liftOffset, 0, 0.2);
            this.motionLeanAngle = lerp(this.motionLeanAngle, 0, 0.08);
            this.strokePrimed = false;
        }

        this.angle = lerp(this.angle, this.targetAngle, 0.15);

        this.bubbleX = this.cx + 70 * s;
        this.bubbleY = this.cy - 170 * s + this.liftOffset;
        this.hitX = this.bubbleX - (20 * this.bubbleScale);
        this.hitY = this.bubbleY + ((-this.bh / 2 - 20) * this.bubbleScale);

        this.updateTooltipState();

        this.renderItems.push({
            y: this.cy,
            render: () => this.drawBody()
        });
    }

    // 💡 연필을 들면(isAttached) 잠깐 뒤 조약돌처럼 한 글자씩 문구가 타이핑되고,
    // 내려놓으면 글자가 먼저 사라진 뒤(shrinking) 말풍선이 원래 크기로 줄어든다.
    updateTooltipState() {
        let now = millis();

        let justAttached = this.isAttached && !this.wasAttached;
        this.wasAttached = this.isAttached;
        if (justAttached) {
            this.tooltipDelayUntil = now + this.tooltipDelayMs;
        }

        if (this.tooltipState === 'idle') {
            if (this.isAttached && now >= this.tooltipDelayUntil) {
                this.tooltipTypedIndex = 0;
                this.tooltipLastTypeTime = now;
                this.tooltipState = 'typing';
            }
        } else if (this.tooltipState === 'typing') {
            if (!this.isAttached) {
                this.tooltipState = 'shrinking';
            } else {
                if (now - this.tooltipLastTypeTime > this.tooltipTypeSpeed) {
                    let charsToAdd = floor((now - this.tooltipLastTypeTime) / this.tooltipTypeSpeed);
                    this.tooltipTypedIndex = min(this.tooltipTypedIndex + charsToAdd, this.tooltipFullText.length);
                    this.tooltipLastTypeTime = now;
                }
                if (this.tooltipTypedIndex >= this.tooltipFullText.length) {
                    this.tooltipState = 'holding';
                }
            }
        } else if (this.tooltipState === 'holding') {
            if (!this.isAttached) {
                this.tooltipState = 'shrinking';
            }
        } else if (this.tooltipState === 'shrinking') {
            if (abs(this.tooltipBubbleW - this.bw) < 1 && abs(this.tooltipBubbleH - this.bh) < 1) {
                this.tooltipState = 'idle';
                this.tooltipTypedIndex = 0;
            }
        }

        let showingTooltipText = (this.tooltipState === 'typing' || this.tooltipState === 'holding');

        let targetW = this.bw;
        let targetH = this.bh;
        if (showingTooltipText) {
            textSize(this.tooltipTextSize);
            let lineHeight = this.tooltipTextSize * 1.35;
            let widest = 0;
            for (let ln of this.tooltipLines) { widest = max(widest, textWidth(ln)); }
            targetW = max(this.bw, widest + 24);
            targetH = max(this.bh, this.tooltipLines.length * lineHeight + 16);
        }
        this.tooltipBubbleW = lerp(this.tooltipBubbleW, targetW, 0.18);
        this.tooltipBubbleH = lerp(this.tooltipBubbleH, targetH, 0.18);
    }

    drawBody() {
        let s = this.charScale;

        // 🌑 바닥 그림자 — 들려 있을수록(liftOffset) 작고 옅어짐 (조약돌 그림자 스타일 참고)
        let liftProgress = constrain(-this.liftOffset / (40 * s), 0, 1);
        let shadowScale = map(liftProgress, 0, 1, 1.0, 0.55);
        let shadowAlpha = map(liftProgress, 0, 1, 35, 12);
        push();
        translate(this.cx, this.cy);
        noStroke();
        fill(0, shadowAlpha);
        ellipse(0, 15 * s, 34 * s * shadowScale, 12 * s * shadowScale);
        pop();

        push();
        translate(this.cx, this.cy);
        rotate(this.angle + this.motionLeanAngle);
        scale(s);

        strokeJoin(ROUND);

        fill(0, 0, 255);
        noStroke();
        beginShape();
        vertex(0, 0);
        vertex(-5, -12);
        vertex(5, -12);
        endShape(CLOSE);

        fill(255);
        beginShape();
        vertex(-5, -12);
        vertex(5, -12);
        vertex(15, -35);
        vertex(-15, -35);
        endShape(CLOSE);

        noStroke();
        fill(0, 0, 255);
        rect(-15, -140, 30, 105);

        stroke(0);
        strokeWeight(1.5);
        fill(255);
        rect(-15, -155, 30, 15);

        pop();

        push();
        noStroke();
        if (window.isDarkMode) { fill(230, 230, 235, 220); } else { fill(60, 70, 80, 220); }
        textSize(11.5); // 💡 LetterChar의 "따라오는 생각들"과 동일한 고정 크기로 맞춤(s 영향 안 받음)
        textStyle(BOLD);
        textAlign(CENTER, TOP);
        text(window.t("이야기들", "Stories"), this.cx, this.cy + 20 * s);
        pop();
    }

    getRenderItems() {
        return this.renderItems;
    }

    drawTopLayer(mx, my) {
        // 💡 모바일 — 아직 집어들지 않은 평소 상태에서 "..." 점 애니메이션이 항상 떠 있으면
        // 어수선하다(호버가 없어 desktop처럼 "가리킬 때만" 이 안 통함). 집어든(isAttached) 뒤에만
        // (그때는 이미 mobileBubbleText 안내문구로 전환됨) 말풍선을 보여준다. 데스크톱은 기존처럼
        // 호버 시 점 애니메이션/툴팁이 뜨는 방식 그대로 유지.
        if (window.isTouchDevice && !this.isAttached) return;
        push();
        translate(this.bubbleX, this.bubbleY);
        scale(this.bubbleScale);

        let bw = this.tooltipBubbleW;
        let bh = this.tooltipBubbleH;

        // ✏️ 모바일 + 부착 상태: 점 애니메이션 대신 안내 텍스트로 교체. 집어든 직후 잠깐은
        // 조작법 안내(두 줄)를 먼저 보여주고, 그 뒤엔 기존 "이야기 보러가기"로 넘어간다.
        let showMobileHint = window.isTouchDevice && this.isAttached &&
            (millis() - this.attachedAt) < PENCIL_MOBILE_HINT_DURATION_MS;
        let showMobileText = window.isTouchDevice && this.isAttached && !showMobileHint;
        if (showMobileHint) {
            // 두 줄이 들어가도록 폭/높이를 넉넉하게(고정값 — 내용이 고정 문구라 동적 계산 불필요)
            bw = max(bw, 140);
            bh = max(bh, 46);
        } else if (showMobileText) {
            // 텍스트에 맞춰 말풍선 폭을 넉넉하게(고정값으로 확대, 내용이 고정 문구라 동적 계산 불필요)
            bw = max(bw, 100);
        }

        let br = 10;
        let myOffset = -bh / 2;

        rectMode(CENTER);
        noStroke();

        // 💡 연필 말풍선은 호버 여부와 상관없이 항상 같은 색(평상시 배색)을 유지한다
        let outlineColor = 0;
        let innerColor   = 255;
        let dotColor     = 0;

        fill(outlineColor);
        beginShape();
        vertex(-21, -20);
        vertex(-21, -5);
        vertex(-5.5, -20);
        endShape(CLOSE);
        rect(0 - 20, myOffset - 20, bw + 2.5, bh + 2.5, br + 1);

        fill(innerColor);
        beginShape();
        vertex(-20, -20.1);
        vertex(-20, -8);
        vertex(-8, -20);
        endShape(CLOSE);
        rect(0 - 20, myOffset - 20, bw, bh, br);

        let showingTooltipText = (this.tooltipState === 'typing' || this.tooltipState === 'holding');

        if (showMobileHint) {
            // 💡 방금 집어든 직후 — "꾹 눌러 펜 내리기 / 3초 꾹 눌러 펜 놓기" 두 줄 안내(요청 반영).
            noStroke();
            fill(innerColor === 255 ? 0 : 255);
            textSize(11 * this.bubbleScale);
            textAlign(CENTER, CENTER);
            let hintLineHeight = 11 * this.bubbleScale * 1.35;
            let startY = (myOffset - 20) - (hintLineHeight / 2);
            for (let i = 0; i < this.mobileHintLines.length; i++) {
                text(this.mobileHintLines[i], -20, startY + i * hintLineHeight);
            }
        } else if (showMobileText) {
            // 💡 모바일 터치에서는 우클릭/더블클릭 안내(데스크탑 전용 문구)가 의미 없으므로,
            // 타이핑 툴팁이든 점 애니메이션이든 전부 대신해서 고정 안내 문구만 보여준다.
            noStroke();
            fill(innerColor === 255 ? 0 : 255);
            textSize(11 * this.bubbleScale);
            textAlign(CENTER, CENTER);
            text(this.mobileBubbleText, -20, myOffset - 20);
        } else if (showingTooltipText) {
            let lineHeight = this.tooltipTextSize * 1.35;
            let revealed = this.tooltipFullText.substring(0, this.tooltipTypedIndex);
            let revealedLines = revealed.split('\n');

            noStroke();
            fill(innerColor === 255 ? 0 : 255);
            textAlign(CENTER, CENTER);
            textSize(this.tooltipTextSize);
            let startY = (myOffset - 20) - ((this.tooltipLines.length - 1) * lineHeight) / 2;
            for (let i = 0; i < this.tooltipLines.length; i++) {
                text(revealedLines[i] || '', -20, startY + i * lineHeight);
            }
        } else {
            let dotSpacing = 12;
            let dotSize = 5 * this.dotScale;
            let dotStep = floor((frameCount / 18) % 4);

            fill(dotColor, (dotStep >= 1) ? 255 : 45);
            ellipse(-dotSpacing - 20, myOffset - 20, dotSize, dotSize);

            fill(dotColor, (dotStep >= 2) ? 255 : 45);
            ellipse(0 - 20, myOffset - 20, dotSize, dotSize);

            fill(dotColor, (dotStep >= 3) ? 255 : 45);
            ellipse(dotSpacing - 20, myOffset - 20, dotSize, dotSize);
        }

        pop();
    }

    checkPress(mx, my) {
        let touchPad = window.isTouchDevice ? 1.5 : 1.0; // 💡 터치는 손가락이 커서보다 부정확해서 판정 반경을 넉넉하게 키움
        let hitRadius = (this.bw * 0.6) * this.bubbleScale * touchPad;
        let dToBubble = dist(mx, my, this.hitX, this.hitY);
        // 💡 모바일은 "이야기 보러가기" 문구가 실제로 보이는 상태일 때만 탭이 이동으로 이어진다 —
        // drawTopLayer()의 표시 조건과 동일하게 맞춘다. 집어든 직후 잠깐 뜨는 조작법 안내
        // 말풍선(showMobileHint)은 안내용일 뿐이라 탭해도 이동하지 않는다.
        let showingMobileNavText = window.isTouchDevice && this.isAttached &&
            (millis() - this.attachedAt) >= PENCIL_MOBILE_HINT_DURATION_MS;
        let canTapToNavigate = window.isTouchDevice ? showingMobileNavText : true;
        if (dToBubble < hitRadius && canTapToNavigate) {
            window.location.href = 'wip.html';
            return true;
        }
        return false;
    }

    checkDoubleClickNavigate() {
        if (!this.isAttached) return false;
        let now = millis();
        if (now - this.lastLeftClickTime < this.leftDoubleClickThreshold) {
            this.lastLeftClickTime = 0;
            window.location.href = 'wip.html';
            return true;
        }
        this.lastLeftClickTime = now;
        return false;
    }

    // 💡 각 점을 독립적으로 현재 화면과 가장 가까운 위상으로 변환하여 그리는 방식으로 개선
    redrawAllStrokesToLayer(strokeLayerRef, brushScaleParam) {
        if (!strokeLayerRef) return;

        strokeLayerRef.clear();
        strokeLayerRef.noFill();
        strokeLayerRef.stroke(0, 0, 255);
        strokeLayerRef.strokeWeight(1.35);
        strokeLayerRef.strokeJoin(ROUND);
        strokeLayerRef.strokeCap(ROUND);

        let currentMode = window.isGalleryMode ? 'gallery' : 'main';

        for (let strokeObj of this.strokes) {
            let pts = strokeObj.points;
            if (pts.length < 2) continue;

            if (strokeObj.attachedTo) {
                // 💡 부착 획: 호스트(조약돌)의 "지금 이 순간" anchor를 획 전체에 대해 딱 한 번만 구함.
                //    호스트 기준 상대좌표라 위상 보정/모드 구분이 필요 없다 — 호스트가 알아서
                //    현재 모드에 맞는 화면 위치(getAttachAnchor)를 준다.
                let anchor = strokeObj.attachedTo.getAttachAnchor();
                for (let i = 1; i < pts.length; i++) {
                    let x1 = round((anchor.x + pts[i - 1].x) / brushScaleParam);
                    let y1 = round((anchor.y + pts[i - 1].y) / brushScaleParam);
                    let x2 = round((anchor.x + pts[i].x) / brushScaleParam);
                    let y2 = round((anchor.y + pts[i].y) / brushScaleParam);
                    strokeLayerRef.line(x1, y1, x2, y2);
                }
                continue;
            }

            if (strokeObj.mode !== currentMode) continue;

            for (let i = 1; i < pts.length; i++) {
                // 1. 각 점을 현재 카메라 기준 최적의 화면 좌표로 개별 변환
                let p1 = this.worldToScreen(pts[i - 1].x, pts[i - 1].y);
                let p2 = this.worldToScreen(pts[i].x, pts[i].y);

                // 2. 💡 수평선 방지: 두 점 사이의 화면상 거리가 너무 멀면(위상 경계를 넘어간 경우)
                //    선을 잇지 않고 건너뛰어 화면을 가로지르는 수평선 버그를 완벽 차단
                if (dist(p1.x, p1.y, p2.x, p2.y) > 1000) continue;

                let x1 = round(p1.x / brushScaleParam);
                let y1 = round(p1.y / brushScaleParam);
                let x2 = round(p2.x / brushScaleParam);
                let y2 = round(p2.y / brushScaleParam);
                
                strokeLayerRef.line(x1, y1, x2, y2);
            }
        }
    }

    // ✏️ 터치 시작: '한 번 터치 = 들림' 규칙. 이미 붙어있으면 아무 것도 안 함(다시 붙이지 않음).
    handleTouchStart(mx, my) {
        this.isTouchHolding = true;
        this.touchPressStartTime = millis();
        this.touchHoldStartX = mx;
        this.touchHoldStartY = my;
        this.hasFiredMediumPress = false;
        this.hasFiredLongPress = false;

        if (!this.isAttached && millis() > this.cooldownTimer) {
            let s = this.charScale;
            let d = dist(mx, my, this.cx, this.cy);
            if (d < 100 * s) {
                this.isAttached = true;
                this.isDrawing = false;
                this.targetLiftOffset = -40 * s;
                this.attachedAt = millis(); // 💡 방금 집어든 시점 — 잠깐 조작법 안내 말풍선을 띄우는 기준
            }
        }
    }

    // ✏️ 터치 종료: 홀드 상태만 정리. 실제 '꾹 누르기'/'3초 누르기' 판정은
    //    update() 안에서 누르고 있는 동안 실시간으로 이미 발화되었으므로 여기선 추가 동작 없음.
    handleTouchEnd() {
        this.isTouchHolding = false;
        this.touchPressStartTime = 0;
    }

    handleRightClick(mx, my) {
        let s = this.charScale;
        let now = millis();

        if (now - this.lastRightClickTime < this.rightDoubleClickThreshold) {
            this.lastRightClickTime = 0;
            this.dropPencil();
            return;
        }
        this.lastRightClickTime = now;

        if (!this.isAttached) {
            let d = dist(mx, my, this.cx, this.cy);
            if (d < 120 * s) {
                this.isAttached = true;
                this.targetLiftOffset = -40 * s;
            } else {
                return;
            }
        }

        this.isDrawing = !this.isDrawing;

        if (this.isDrawing) {
            this.targetLiftOffset = 0;
            this.currentStroke = null;
            this.strokePrimed = false;
        } else {
            this.targetLiftOffset = -40 * s;
            this.currentStroke = null;
            this.strokePrimed = false;
        }
    }

    dropPencil() {
        if (!this.isAttached) return;

        this.isAttached = false;
        this.isDrawing = false;
        this.currentStroke = null;
        this.strokePrimed = false;
        this.motionLeanAngle = 0;

        this.cooldownTimer = millis() + 4000;
    }

    checkRelease(mx, my) {
        return false;
    }
}