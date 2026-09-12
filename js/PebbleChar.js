// 💡 모바일에서 몸체를 탭해 말풍선을 "잠깐" 띄워두는 지속 시간(ms).
const PEBBLE_MOBILE_BUBBLE_REVEAL_MS = 4000;

class PebbleChar {
  constructor(x, y, scale = 1.0) {
    this.charScale = scale;
    this.virtualWidthRef = 5000;

    // 위치 데이터 안전 복원
    try {
      const savedData = localStorage.getItem('pebble_position_ratio');
      const savedPos = savedData ? JSON.parse(savedData) : null;
      
      if (savedPos && typeof savedPos.rx === 'number' && typeof savedPos.ry === 'number') {
        this.rawX = savedPos.rx * this.virtualWidthRef;
        // 💡 수정점: this.cy 대신 고정 기준점인 this.rawY에 담기
        this.rawY = savedPos.ry * (window.innerHeight || 800); 
      } else {
        this.rawX = x;
        this.rawY = y;
      }
    } catch (e) {
      this.rawX = x;
      this.rawY = y;
    }

    if (this.rawX < -1000 || this.rawX > this.virtualWidthRef + 1000 || isNaN(this.rawX)) {
      this.rawX = x;
    }
    // 💡 수정점: 검증도 rawY 기준으로 진행
    if (this.rawY < -500 || this.rawY > (window.innerHeight || 1000) + 500 || isNaN(this.rawY)) {
      this.rawY = y;
    }

    this.cx = this.rawX;
    this.cy = this.rawY; // 초기 Y값 세팅

    // 조약돌 규격
    this.w = 120 * this.charScale;
    this.h = 80 * this.charScale;

    // 시선 보간용
    this.lookX = this.cx;
    this.lookY = this.cy;

    // 모션 변수
    this.prevMx = this.cx;
    this.prevMy = this.cy;
    this.energy = 0;
    this.bounceTime = 0;
    this.bounceY = 0;
    this.rotAngle = 0;

    // 드래그 변수
    this.isDragging = false;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    this.liftY = 0;
    this.targetLiftY = 0;
    this.fallVelocity = 0;

    // 사진 가림 여부
    this.isCoveredByBox = false;

    // 기본 말풍선 규격
    this.bw = 55;
    this.bh = 32;
    this.bubbleScale = 1.0;
    this.dotScale = 1.0;

    this.bubbleX = this.cx;
    this.bubbleY = this.cy;

    // 💡 모바일 전용 — 말풍선이 항상 "..." 상태로 떠 있으면 어수선하다(호버가 없어 desktop처럼
    // "가리킬 때만 강조"가 안 통함). 자동재생 댓글이 실제로 보이는 동안이 아니면 평소엔 아예
    // 안 보이다가, 몸체를 탭(드래그 없이 짧게 누름)하면 잠깐 나타나고, 그 상태에서 말풍선을
    // 다시 터치해야 방명록으로 들어가도록 한다(checkPress/checkRelease/drawTopLayer 참고).
    this.bubbleRevealedAt = -99999;
    this._pressStartCx = 0;
    this._pressStartCy = 0;
    this.hitX = this.cx;
    this.hitY = this.cy;

    // 💬 댓글 말풍선 상태
    this.commentState = 'idle';       // 'idle' | 'typing' | 'holding' | 'shrinking'
    this.currentComment = '';
    this.typedIndex = 0;
    this.lastTypeTime = 0;
    this.typeSpeed = 45;              // 글자당 ms
    this.holdStartTime = 0;
    this.holdDuration = 2500;         // 다 보여준 뒤 유지 시간(ms)
    this.nextCommentAt = millis() + random(2000, 4000);
    this.commentTextSize = 12 * this.charScale;
    this.commentMaxWidth = 140 * this.charScale;
    this.commentBubbleW = this.bw;
    this.commentBubbleH = this.bh;


    this.renderItems = [];
  }

  applyDrag(deltaX) { }

  // 💡 부착물(스티커 등)이 따라갈 기준점. 통통 튀는 애니메이션까지 반영된 실제 화면 위치.
  getAttachAnchor() {
    return { x: this.cx, y: this.cy + this.bounceY + this.liftY };
  }

  getHitboxRadius() {
    // 💡 실제 몸체(this.w=120*scale → 반폭 60)보다 확실히 넉넉했던 값(60)을 실제 크기에 더
    // 가깝게 줄였다 — 이 히트박스는 다른 캐릭터/스티커가 "밀려나는" 충돌 판정에 쓰인다.
    return 48 * this.charScale;
  }

  // 💡 위아래로 긴 타원 히트박스. 가로 반경(rx)은 기존 원 그대로, 세로만 위쪽으로(원래 30, 실제
  // 크기에 맞춰 14로 축소) 더 넓게 잡기 위해 중심(cy)을 절반만큼 위로 옮기고 세로 반경(ry)을 그만큼 늘림.
  // → 아래쪽 경계는 기존 원과 동일, 위쪽 경계만 그만큼 더 위로 확장됨.
  getHitboxShape() {
    let rx = this.getHitboxRadius();
    let extendUp = 14 * this.charScale;
    let cyShift = -extendUp / 2;
    return { cx: this.cx, cy: this.cy + cyShift, rx: rx, ry: rx + extendUp / 2, cyShift: cyShift };
  }

  // 💡 수정점: 파라미터에 offsetY 추가
  update(mx, my, offsetX = 0, offsetY = 0, boxes = [], doodlesList = []) {
    this.renderItems = [];

    // 💡 모바일: 가로 패닝이 없어서(rawX가 데스크탑 5000px 가상 세계 기준 값이라)
    // 저장된 좌표나 초기 스폰 위치가 좁은 화면 폭 밖으로 나가있을 수 있다.
    // 항상 손이 닿는 가로 범위 안에 머물도록 매 프레임 rawX를 화면 폭 기준으로 고정한다.
    if (window.isNarrowViewport && !this.isDragging) {
      let margin = this.w * 0.6;
      this.rawX = constrain(this.rawX, margin, width - margin);
    }

    if (!this.isDragging) {
      this.cx = this.rawX + offsetX;
      this.cy = this.rawY + offsetY; // 💡 갤러리 모드에서 offsetY를 받아 Y축 스크롤에 휩쓸림
    }

    if (this.isDragging) {
      this.cx = mx - this.dragOffsetX;
      this.cy = my - this.dragOffsetY;
      this.rawX = this.cx - offsetX; 
      this.rawY = this.cy - offsetY; // 💡 드래그할 때 rawY(기준 위치)도 업데이트
      this.targetLiftY = -35 * this.charScale;
      this.fallVelocity = 0;
    } else {
      if (this.liftY < 0 || this.fallVelocity !== 0) {
        this.fallVelocity += 2.5 * this.charScale;
        this.liftY += this.fallVelocity;

        if (this.liftY >= 0) {
          this.liftY = 0;
          if (abs(this.fallVelocity) > 3) {
            this.fallVelocity = -this.fallVelocity * 0.6;
            this.energy = 1.5;
          } else {
            this.fallVelocity = 0;
          }
        }
      }
      this.targetLiftY = 0;
    }

    if (this.isDragging) {
      this.liftY = lerp(this.liftY, this.targetLiftY, 0.2);
    }

    // 사진에 완전히 가려졌는지 판정
    this.isCoveredByBox = false;
    for (let b of boxes) {
      if (this.cx > b.x && this.cx < b.x + b.w &&
          this.cy > b.y && this.cy < b.y + b.h) {
        this.isCoveredByBox = true;
        break;
      }
    }

    let mSpeed = dist(mx, my, this.prevMx, this.prevMy);
    this.prevMx = mx;
    this.prevMy = my;

    let targetEnergy = map(constrain(mSpeed, 0, 40), 0, 40, 0, 1.0);
    this.energy = lerp(this.energy, targetEnergy, 0.1);

    if (!this.isDragging && this.liftY === 0) {
      this.bounceTime += 0.2 + this.energy * 0.25;
      this.bounceY = -abs(sin(this.bounceTime)) * (4 * this.energy * this.charScale);
      let targetRot = sin(this.bounceTime * 0.8) * (0.2 * this.energy);
      this.rotAngle = lerp(this.rotAngle, targetRot, 0.15);
    } else {
      this.bounceY = 0;
      this.rotAngle = lerp(this.rotAngle, 0, 0.15);
    }

    // 💡 근처(일정 반경 안)에 드래그 가능한 오브젝트(새싹/안경/모자 등)가 있으면 커서 대신
    // 그 오브젝트를 바라본다 — 없으면 기존처럼 커서를 따라간다.
    let nearestDoodle = null, minDoodleDist = Infinity;
    for (let d of doodlesList) {
      let dd = dist(this.cx, this.cy, d.cx, d.cy);
      if (dd < minDoodleDist) { minDoodleDist = dd; nearestDoodle = d; }
    }
    const PEBBLE_DOODLE_LOOK_RADIUS = 200;
    let lookTargetX = mx, lookTargetY = my;
    if (nearestDoodle && minDoodleDist < PEBBLE_DOODLE_LOOK_RADIUS) {
      lookTargetX = nearestDoodle.cx; lookTargetY = nearestDoodle.cy;
    }
    this.lookX = lerp(this.lookX, lookTargetX, 0.08);
    this.lookY = lerp(this.lookY, lookTargetY, 0.08);

    let totalOffsetY = this.bounceY + this.liftY;
    this.bubbleX = this.cx + (this.w * 0.5);
    this.bubbleY = this.cy + totalOffsetY - (this.h * 0.5);

    this.hitX = this.bubbleX - (20 * this.charScale * this.bubbleScale);
    this.hitY = this.bubbleY + ((-this.bh / 2 - 20) * this.charScale * this.bubbleScale);

    let isVisibleOnScreen = this.cx > -100 && this.cx < (typeof width !== 'undefined' ? width + 100 : 99999)
                          && this.cy > -100 && this.cy < (typeof height !== 'undefined' ? height + 100 : 99999);
    this.updateCommentBubble(isVisibleOnScreen);


    // 돌은 맨 아래 레이어에 렌더링
    this.renderItems.push({
      y: -99999, 
      render: () => {
        this.drawPebbleBody();
      }
    });
  }

  wrapTextLines(txt, maxWidth) {
    let paragraphs = txt.split('\n');
    let lines = [];
    for (let para of paragraphs) {
      if (para.length === 0) { lines.push(''); continue; }
      let words = para.split(' ');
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

  // 💡 데스크톱은 항상 true(기존 그대로, 호버로 강조). 모바일은 자동재생 댓글이 실제로 타이핑/
  // 유지/축소 중이거나, 방금 몸체를 탭해서 "잠깐 보임" 상태일 때만 true.
  isBubbleVisibleNow(showingComment) {
    if (!window.isNarrowViewport) return true;
    if (showingComment) return true;
    return (millis() - this.bubbleRevealedAt) < PEBBLE_MOBILE_BUBBLE_REVEAL_MS;
  }

  updateCommentBubble(isVisible) {
    let now = millis();

    if (this.commentState === 'idle') {
      if (isVisible && now >= this.nextCommentAt && pebbleCommentsData && pebbleCommentsData.length > 0) {
        this.currentComment = random(pebbleCommentsData);
        this.typedIndex = 0;
        this.lastTypeTime = now;
        this.commentState = 'typing';
      }
    } else if (this.commentState === 'typing') {
      if (now - this.lastTypeTime > this.typeSpeed) {
        let charsToAdd = floor((now - this.lastTypeTime) / this.typeSpeed);
        this.typedIndex = min(this.typedIndex + charsToAdd, this.currentComment.length);
        this.lastTypeTime = now;
      }
      if (this.typedIndex >= this.currentComment.length) {
        this.commentState = 'holding';
        this.holdStartTime = now;
      }
    } else if (this.commentState === 'holding') {
      if (now - this.holdStartTime > this.holdDuration) {
        this.commentState = 'shrinking';
      }
    } else if (this.commentState === 'shrinking') {
      if (abs(this.commentBubbleW - this.bw) < 1 && abs(this.commentBubbleH - this.bh) < 1) {
        this.commentState = 'idle';
        this.currentComment = '';
        this.typedIndex = 0;
        this.nextCommentAt = now + random(2000, 4000);
      }
    }

    let targetW = this.bw;
    let targetH = this.bh;

    if (this.commentState === 'typing' || this.commentState === 'holding') {
      textSize(this.commentTextSize);
      let revealed = this.currentComment.substring(0, this.typedIndex);
      let lines = this.wrapTextLines(revealed, this.commentMaxWidth);
      let widest = 0;
      for (let ln of lines) { widest = max(widest, textWidth(ln)); }
      targetW = max(this.bw, widest + 24);
      targetH = max(this.bh, lines.length * (this.commentTextSize * 1.3) + 20);
    }

    this.commentBubbleW = lerp(this.commentBubbleW, targetW, 0.15);
    this.commentBubbleH = lerp(this.commentBubbleH, targetH, 0.15);
  }

  drawPebbleBody() {
    push();
    translate(this.cx, this.cy);

    let s = this.charScale;
    let totalOffsetY = this.bounceY + this.liftY;

    // 1. 🌑 바닥 그림자
    let shadowFactor = map(totalOffsetY, 0, -40 * s, 1.0, 0.4, true);
    let shadowAlpha  = map(totalOffsetY, 0, -40 * s, 40, 10, true);

    noStroke();
    fill(window.isDarkMode ? 255 : 0, shadowAlpha);
    ellipse(12, this.h * 0.4, (this.w * 1.05) * shadowFactor, (this.h * 0.35) * shadowFactor);

    // 💡 2. 조약돌 밑에 '익명의 방명록' 텍스트 레이블 출력
    push();
    noStroke();
    if (window.isDarkMode) { fill(230, 230, 235, 220); } else { fill(90, 100, 110, 210); }
    textSize(11.5); // 💡 LetterChar의 "따라오는 생각들"과 동일한 고정 크기로 맞춤(s 영향 안 받음)
    textStyle(BOLD);
    textAlign(CENTER, TOP);
    text(window.t("익명의 방명록", "Anonymous Guestbook"), 0, this.h * 0.52);
    pop();

    // --------------------------------------------------
    // 몸체 트랜스폼 적용
    // --------------------------------------------------
    translate(0, totalOffsetY);
    rotate(this.rotAngle);

    // 3. 🥔 감자처럼 울퉁불퉁한 조약돌 몸통
    noStroke();
    fill(170, 180, 190);

    beginShape();
    vertex(-55 * s, -10 * s); vertex(-45 * s, -35 * s); vertex(-20 * s, -45 * s);
    vertex(15 * s, -40 * s);  vertex(45 * s, -28 * s);  vertex(60 * s, -5 * s);
    vertex(52 * s, 22 * s);   vertex(30 * s, 38 * s);   vertex(-10 * s, 42 * s);
    vertex(-40 * s, 35 * s);  vertex(-58 * s, 15 * s);
    endShape(CLOSE);

    // 눈 연산
    let localTargetX = this.lookX - this.cx;
    let localTargetY = this.lookY - (this.cy + totalOffsetY);
    let angleToTarget = atan2(localTargetY, localTargetX);

    let eyeDist = min(dist(0, 0, localTargetX, localTargetY) * 0.02, 10.0) * s;
    let eyeMoveX = cos(angleToTarget) * eyeDist;
    let eyeMoveY = sin(angleToTarget) * eyeDist;

    let pupilDist = min(dist(0, 0, localTargetX, localTargetY) * 0.04, 13.5) * s;
    let pupilMoveX = cos(angleToTarget) * pupilDist;
    let pupilMoveY = sin(angleToTarget) * pupilDist;

    let eyeR = 15 * s;

    // 왼쪽 눈
    push();
    translate(-16 * s + eyeMoveX, -5 * s + eyeMoveY);
    stroke(0); strokeWeight(s * 2.0); fill(255);
    ellipse(0, 0, eyeR * 2, eyeR * 2);
    noStroke(); fill(0);
    ellipse(pupilMoveX - eyeMoveX, pupilMoveY - eyeMoveY, eyeR * 0.9, eyeR * 1.1);
    pop();

    // 오른쪽 눈
    push();
    translate(16 * s + eyeMoveX, -5 * s + eyeMoveY);
    stroke(0); strokeWeight(s * 2.0); fill(255);
    ellipse(0, 0, eyeR * 2, eyeR * 2);
    noStroke(); fill(0);
    ellipse(pupilMoveX - eyeMoveX, pupilMoveY - eyeMoveY, eyeR * 0.9, eyeR * 1.1);
    pop();

    pop();
  }

  getRenderItems() { return this.renderItems; }

  drawTopLayer(mx, my) {
    if (this.isCoveredByBox) {
      let floatY = sin(frameCount * 0.1) * 6; 
      let exY = this.cy - 40; 
      
      let isHovered = dist(mx, my, this.cx, exY) < 25;
      
      push();
      translate(this.cx, exY + floatY);
      scale(this.charScale * this.bubbleScale);
      
      stroke(0);
      strokeWeight(2.5);
      fill(isHovered ? 200 : 255, isHovered ? 200 : 240, 100); 
      ellipse(0, 0, 36, 36);

      noStroke();
      fill(44, 48, 54);
      textAlign(CENTER, CENTER);
      textSize(22);
      textStyle(BOLD);
      text("!", 0, 1);
      pop();
      return; 
    }

    let hitRadius = (this.bw * 0.6) * this.charScale * this.bubbleScale;
    let isHovered = dist(mx, my, this.hitX, this.hitY) < hitRadius;
    let showingComment = (this.commentState === 'typing' || this.commentState === 'holding' || this.commentState === 'shrinking');
    if (!this.isBubbleVisibleNow(showingComment)) return; // 💡 모바일 — 평소엔 말풍선 자체를 그리지 않음

    push();
    translate(this.bubbleX, this.bubbleY);
    scale(this.charScale * this.bubbleScale);

    let bw = showingComment ? this.commentBubbleW : this.bw;
    let bh = showingComment ? this.commentBubbleH : this.bh;
    let br = 10; let myOffset = -bh / 2;
    rectMode(CENTER); noStroke();

    let outlineColor = isHovered ? 255 : 0;
    let innerColor   = isHovered ? 0 : 255;
    let dotColor     = isHovered ? 255 : 0;

    fill(outlineColor);
    beginShape(); vertex(-21, -20); vertex(-21, -5); vertex(-5.5, -20); endShape(CLOSE);
    rect(0 - 20, myOffset - 20, bw + 2.5, bh + 2.5, br + 1);

    fill(innerColor);
    beginShape(); vertex(-20, -20.1); vertex(-20, -8); vertex(-8, -20); endShape(CLOSE);
    rect(0 - 20, myOffset - 20, bw, bh, br);

    if (showingComment && this.commentState !== 'shrinking') {
      let revealed = this.currentComment.substring(0, this.typedIndex);
      textSize(this.commentTextSize);
      let lines = this.wrapTextLines(revealed, this.commentMaxWidth);
      let lineHeight = this.commentTextSize * 1.3;
      let startY = (myOffset - 20) - ((lines.length - 1) * lineHeight) / 2;

      noStroke();
      fill(innerColor === 255 ? 0 : 255);
      textAlign(CENTER, CENTER);
      for (let i = 0; i < lines.length; i++) {
        text(lines[i], -20, startY + i * lineHeight);
      }
    } else {
      let dotSpacing = 12; let dotSize = 5 * this.dotScale;
      let dotStep = floor((frameCount / 18) % 4);

      fill(dotColor, (dotStep >= 1) ? 255 : 45); ellipse(-dotSpacing - 20, myOffset - 20, dotSize, dotSize);
      fill(dotColor, (dotStep >= 2) ? 255 : 45); ellipse(0 - 20, myOffset - 20, dotSize, dotSize);
      fill(dotColor, (dotStep >= 3) ? 255 : 45); ellipse(dotSpacing - 20, myOffset - 20, dotSize, dotSize);
    }

    pop();
  }

  checkPress(mx, my) {
    let touchPad = window.isTouchDevice ? 1.5 : 1.0; // 💡 터치는 손가락이 커서보다 부정확해서 판정 반경을 넉넉하게 키움
    let dToChar = dist(mx, my, this.cx, this.cy);

    if (this.isCoveredByBox) {
      let dToExclamation = dist(mx, my, this.cx, this.cy - 40);
      if (dToChar < this.w * 0.6 * touchPad || dToExclamation < 30 * touchPad) {
        this.isDragging = true;
        this.dragOffsetX = mx - this.cx;
        this.dragOffsetY = my - this.cy;
        return true;
      }
      return false;
    }

    let hitRadius = (this.bw * 0.6) * this.charScale * this.bubbleScale * touchPad;
    let dToBubble = dist(mx, my, this.hitX, this.hitY);
    let showingComment = (this.commentState === 'typing' || this.commentState === 'holding' || this.commentState === 'shrinking');

    // 💡 말풍선이 실제로 보이는 상태(자동재생 중이거나, 방금 탭해서 열어둔 상태)일 때만 탭이
    // 방명록으로 이어진다 — 안 보이는 빈 자리를 우연히 눌러서 바로 들어가 버리는 것을 막는다.
    if (dToBubble < hitRadius && this.isBubbleVisibleNow(showingComment)) {
      if (typeof openGuestbookPopup === 'function') {
        openGuestbookPopup();
      }
      return true;
    }

    if (dToChar < this.w * 0.6 * touchPad) {
      this.isDragging = true;
      this.dragOffsetX = mx - this.cx;
      this.dragOffsetY = my - this.cy;
      this._pressStartCx = this.cx;
      this._pressStartCy = this.cy;
      return true;
    }

    return false;
  }

  checkRelease(obstacles = []) {
    if (this.isDragging) {
      this.isDragging = false;
      this.fallVelocity = 0;

      // 💡 모바일 — 몸체를 눌렀다가 거의 움직이지 않고 뗐으면(실제 드래그가 아니라 "탭") 말풍선을
      // 잠깐 띄운다. 실제로 끌어서 옮긴 경우(드래그)는 지금까지처럼 그냥 이동으로만 처리한다.
      if (window.isNarrowViewport && dist(this.cx, this.cy, this._pressStartCx, this._pressStartCy) < 6) {
        this.bubbleRevealedAt = millis();
      }

      // 💡 놓은 위치가 다른 캐릭터 히트박스(타원)와 겹치면 가까운 유효 지점으로 밀어냄
      let selfShape = this.getHitboxShape();
      let resolved = resolveHitboxOverlap(selfShape, obstacles);
      let resolvedCy = resolved.cy - selfShape.cyShift; // 타원 중심 → 실제 캐릭터 좌표로 역변환
      let deltaX = resolved.cx - this.cx;
      let deltaY = resolvedCy - this.cy;
      this.cx = resolved.cx;
      this.cy = resolvedCy;
      this.rawX += deltaX;
      this.rawY += deltaY;

      this.savePositionRatio();
    }
  }

  savePositionRatio() {
    const ratioX = this.rawX / this.virtualWidthRef;
    // 💡 수정점: 로컬스토리지에 저장할 때 현재 Y(cy)가 아닌 원본 Y(rawY)의 비율을 저장
    const ratioY = this.rawY / (window.innerHeight || 800);
    localStorage.setItem('pebble_position_ratio', JSON.stringify({ rx: ratioX, ry: ratioY }));
  }
}