// js/BoxChar.js

class BoxChar {
  constructor(x, y, scale = 1.0) {
    this.charScale = scale;
    this.virtualWidthRef = 5000;

    let initialX = x;
    let initialY = y;
    
    try {
      const savedData = localStorage.getItem('box_char_position_ratio');
      if (savedData) {
        const savedPos = JSON.parse(savedData);
        if (savedPos && typeof savedPos.rx === 'number' && typeof savedPos.ry === 'number') {
          initialX = savedPos.rx * this.virtualWidthRef;
          initialY = savedPos.ry * (window.innerHeight || 800);
        }
      }
    } catch (e) {
      console.warn("LocalStorage 읽기 실패, 기본값 사용");
    }

    this.rawX = initialX;
    // 💡 수정점: Y좌표의 고정 기준점인 rawY를 도입
    this.rawY = initialY; 
    this.cy = this.rawY;
    this.cx = this.rawX;

    this.w = 120 * this.charScale;
    this.h = 100 * this.charScale;
    this.depth = 60 * this.charScale; 

    this.prevMx = this.cx;
    this.prevMy = this.cy;
    this.vx = 0; 
    this.energy = 0; 
    
    this.bounceTime = 0;
    this.bounceY = 0;
    this.rotAngle = 0; 
    this.impactSquash = 1.0; 
    
    this.isDragging = false;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    this.liftY = 0; 
    this.targetLiftY = 0;
    this.fallVelocity = 0; 

    this.isCoveredByBox = false;

    this.bw = 55;
    this.bh = 32;
    this.bubbleScale = 1.0;
    this.dotScale = 1.0;

    this.bubbleX = x;
    this.bubbleY = y;
    this.hitX = x;
    this.hitY = y;

    // 💬 댓글(일기 문구) 말풍선 상태
    this.commentState = 'idle';       // 'idle' | 'typing' | 'holding' | 'shrinking'
    this.currentComment = '';
    this.typedIndex = 0;
    this.lastTypeTime = 0;
    this.typeSpeed = 45;
    this.holdStartTime = 0;
    this.holdDuration = 2500;
    this.nextCommentAt = millis() + random(2000, 4000);
    this.commentTextSize = 12 * this.charScale;
    this.commentMaxWidth = 140 * this.charScale;
    this.commentBubbleW = this.bw;
    this.commentBubbleH = this.bh;

    this.renderItems = [];
  }

  applyDrag(deltaX) {
    if (!this.isDragging) {
      this.rawX += deltaX;
    }
  }

  // 💡 부착물(스티커 등)이 따라갈 기준점. 통통 튀는 애니메이션까지 반영된 실제 화면 위치.
  getAttachAnchor() {
    return { x: this.cx, y: this.cy + this.bounceY + this.liftY };
  }

  getHitboxRadius() {
    // 💡 실제 몸체(this.w=120*scale → 반폭 60)보다 확실히 넉넉했던 값(70)을 실제 크기에 더
    // 가깝게 줄였다 — 이 히트박스는 다른 캐릭터/스티커가 "밀려나는" 충돌 판정에 쓰인다.
    return 52 * this.charScale;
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

  // 💡 수정점: offsetY 파라미터 추가
  update(mx, my, offsetX = 0, offsetY = 0, boxes = []) {
    this.renderItems = [];
    let s = this.charScale;

    // 💡 모바일: 가로 패닝이 없어서(rawX가 데스크탑 5000px 가상 세계 기준 값이라)
    // 저장된 좌표나 초기 스폰 위치가 좁은 화면 폭 밖으로 나가있을 수 있다.
    // 항상 손이 닿는 가로 범위 안에 머물도록 매 프레임 rawX를 화면 폭 기준으로 고정한다.
    if (window.isNarrowViewport && !this.isDragging) {
      let margin = this.w * 0.6;
      this.rawX = constrain(this.rawX, margin, width - margin);
    }

    if (!this.isDragging) {
      this.rawX += this.vx;
      this.vx *= 0.85; 
      
      if (this.liftY < 0 || this.fallVelocity !== 0) {
        this.fallVelocity += 2.5 * s; 
        this.liftY += this.fallVelocity;

        if (this.liftY >= 0) {
          this.liftY = 0;
          if (abs(this.fallVelocity) > 4 * s) { 
            this.fallVelocity = -this.fallVelocity * 0.45; 
            this.impactSquash = 0.8; 
          } else {
            this.fallVelocity = 0;
            this.liftY = 0;
          }
        }
      }
      this.cx = this.rawX + offsetX;
      this.cy = this.rawY + offsetY; // 💡 수정점: 갤러리 모드 스크롤 시 Y축으로도 휩쓸림 적용
    } else {
      this.cx = mx - this.dragOffsetX;
      this.cy = my - this.dragOffsetY;
      this.rawX = this.cx - offsetX; 
      this.rawY = this.cy - offsetY; // 💡 수정점: 드래그 중 rawY 위치도 함께 업데이트
      this.targetLiftY = -120 * s; 
      this.fallVelocity = 0;
    }

    if (this.isDragging) {
      this.liftY = lerp(this.liftY, this.targetLiftY, 0.2);
    }

    this.impactSquash = lerp(this.impactSquash, 1.0, 0.15);

    this.isCoveredByBox = false;
    for (let b of boxes) {
      if (this.cx > b.x && this.cx < b.x + b.w &&
          this.cy > b.y && this.cy < b.y + b.h) {
        this.isCoveredByBox = true;
        break;
      }
    }

    // 💡 모바일엔 실제 "호버링 중인 마우스"가 없다(터치는 손을 뗀 뒤에도 마지막 좌표가 남아
    // mouseX/Y로 들어옴) — 거기에 반응해 상자가 계속 덜컹거리는 건 의미 없는 애니메이션이라
    // 모바일에서는 이 거리 기반 반응 자체를 끈다(드래그 중 속도 기반 반응(speedEnergy)은 유지).
    let proximityFactor = 0;
    if (!(typeof window !== 'undefined' && window.isNarrowViewport)) {
      let dToMouse = dist(mx, my, this.cx, this.cy);
      let maxReactDist = 350 * s;
      if (dToMouse < maxReactDist) {
        proximityFactor = map(dToMouse, 0, maxReactDist, 1.0, 0.0, true);
      }
    }

    let mSpeed = dist(mx, my, this.prevMx, this.prevMy);
    this.prevMx = mx;
    this.prevMy = my;

    if (this.isDragging) {
      this.vx = (mx - this.prevMx) * 0.5;
    }

    let speedEnergy = constrain(map(mSpeed, 0, 40 * s, 0, 1.0), 0, 0.6);
    let targetEnergy = max(speedEnergy, proximityFactor * 1.2);
    this.energy = lerp(this.energy, targetEnergy, 0.12);

    if (!this.isDragging) {
      this.bounceTime += 0.1 + this.energy * 0.3;
      let heavyBounce = pow(abs(sin(this.bounceTime)), 1.5);
      this.bounceY = -heavyBounce * (12 * this.energy * s);
      this.rotAngle = sin(this.bounceTime * 0.8) * (0.1 * this.energy);
    } else {
      this.bounceTime += 0.4;
      this.bounceY = sin(this.bounceTime * 2) * (2 * s);
      this.rotAngle = cos(this.bounceTime) * 0.03;
    }

    let totalOffsetY = this.bounceY + this.liftY;
    this.bubbleX = this.cx + (this.w * 0.8);
    this.bubbleY = this.cy + totalOffsetY - (this.h * 0.75);

    this.hitX = this.bubbleX - (20 * this.bubbleScale);
    this.hitY = this.bubbleY + ((-this.bh / 2 - 20) * this.bubbleScale);

    let isVisibleOnScreen = this.cx > -100 && this.cx < (typeof width !== 'undefined' ? width + 100 : 99999)
                          && this.cy > -100 && this.cy < (typeof height !== 'undefined' ? height + 100 : 99999);
    this.updateCommentBubble(isVisibleOnScreen);

    this.renderItems.push({
      y: -99999, 
      render: () => {
        this.drawBoxBody();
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

  updateCommentBubble(isVisible) {
    let now = millis();

    if (this.commentState === 'idle') {
      if (isVisible && now >= this.nextCommentAt && boxCommentsData && boxCommentsData.length > 0) {
        this.currentComment = random(boxCommentsData);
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
        this.nextCommentAt = now + random(2000, 3000);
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

  // 💡 그림자 + 라벨 텍스트 (박스의 틸트/스쿼시 변형을 받지 않는 "바깥쪽" 레이어)
  drawBoxShadow() {
    push();
    translate(this.cx, this.cy);

    let s = this.charScale;

    let liftProgress = constrain(-this.liftY / (120 * s), 0, 1);
    let shadowScale = map(liftProgress, 0, 1, 1.0, 0.6);
    let shadowAlpha = map(liftProgress, 0, 1, 30, 20);

    push();
    noStroke();
    fill(window.isDarkMode ? 255 : 0, shadowAlpha);

    translate(0, this.h * 0.2);
    let energyJitter = sin(this.bounceTime * 0.03) * (this.energy * 0.08);
    scale(shadowScale + energyJitter);
    translate(0, -this.h * 0.2);

    let stretchWidth = 1.0 + (this.energy * 0.04 * sin(this.bounceTime));
    let topStretch   = 1.0 + (this.energy * 0.01 * cos(this.bounceTime));

    beginShape();
    vertex(-this.w * -0.8, this.h * 0.09);
    vertex(this.w * 0.4, this.h * 0.5);
    vertex(this.w * 0.9 + (this.depth * 1.5) * stretchWidth, this.h * 0.5);
    vertex((-this.w * -2) * topStretch, this.h * 0.05);
    endShape(CLOSE);
    pop();

    push();
    noStroke();
    if (window.isDarkMode) { fill(230, 230, 235, 220); } else { fill(60, 70, 80, 220); }
    textSize(11.5); // 💡 LetterChar의 "따라오는 생각들"과 동일한 고정 크기로 맞춤
    textStyle(BOLD);
    textAlign(CENTER, TOP);
    text(window.t("어느날의 일기들", "A Day's Diary"), 0, this.h * 0.58);
    pop();

    pop();
  }

  // 💡 실제 상자 몸체 (틸트/스쿼시 변형 받는 "안쪽" 레이어)
  drawBoxBody() {
    push();
    translate(this.cx, this.cy);

    let s = this.charScale;
    let totalOffsetY = this.liftY + this.bounceY;

    translate(0, totalOffsetY);
    translate(0, this.h * 0.5);
    rotate(this.rotAngle);
    scale(1.0 + (1.0 - this.impactSquash) * 0.2, this.impactSquash); 
    translate(0, -this.h * 0.5);

    let w = this.w;
    let h = this.h;
    let depth = this.depth;
    let dx = depth * cos(QUARTER_PI);  
    let dy = -depth * sin(QUARTER_PI); 

    stroke(0);
    strokeWeight(2.5 * s);
    strokeJoin(ROUND); 
    strokeCap(ROUND);  

    fill(255);
    beginShape();
    vertex(-w/2, -h/2);
    vertex(w/2, -h/2);
    vertex(w/2 + dx, -h/2 + dy);
    vertex(-w/2 + dx, -h/2 + dy);
    endShape(CLOSE);

    fill(255);
    beginShape();
    vertex(-w/2, -h/2);
    vertex(w/2, -h/2);
    vertex(w/2, h/2);
    vertex(-w/2, h/2);
    endShape(CLOSE);

    fill(255);
    beginShape();
    vertex(w/2, -h/2);
    vertex(w/2 + dx, -h/2 + dy);
    vertex(w/2 + dx, h/2 + dy);
    vertex(w/2, h/2);
    endShape(CLOSE);

    noStroke();
    fill(46, 139, 87); 
    beginShape();
    vertex(-w * 0.4, (-h/2)*1.3);
    vertex(w * 0.7, (-h/2)*1.3);
    vertex(w * 0.4 + dx, (-h/2)*0.8 + dy);
    vertex(-w * 0.6 + dx, (-h/2)*0.8 + dy);
    endShape(CLOSE);

    beginShape();
    vertex(w/2*1.23, (-h/2)*1.3);
    vertex((w/2)*0.8 + dx, (-h/2)*0.8 + dy);
    vertex((w/2)*0.8 + dx, (-h/2)*0.05 + dy);
    vertex(w/2*1.23, -h/2 + 25 * s);
    endShape(CLOSE);

    pop();
  }

  getRenderItems() {
    return this.renderItems;
  }

  // 💡 그림자 전용 렌더 항목. sketch.js에서 조약돌보다 먼저 렌더 큐에 concat해서
  //    "박스 그림자 → 조약돌 → 박스 몸체" 순서를 만듦.
  getShadowRenderItems() {
    return [{
      y: -99999,
      render: () => this.drawBoxShadow()
    }];
  }

  drawTopLayer(mx, my) {
    if (this.isCoveredByBox) {
      let floatY = sin(frameCount * 0.1) * 6; 
      let exY = this.cy - 40; 
      
      let isHovered = dist(mx, my, this.cx, exY) < 25;
      
      push();
      translate(this.cx, exY + floatY);
      scale(0.85 * this.bubbleScale);
      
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

    let hitRadius = (this.bw * 0.6) * this.bubbleScale;
    let isHovered = dist(mx, my, this.hitX, this.hitY) < hitRadius;
    let showingComment = (this.commentState === 'typing' || this.commentState === 'holding' || this.commentState === 'shrinking');
    // 💡 박스는 말풍선을 눌러도 별도로 "들어가는" 화면이 없다(순수 자동재생 댓글 표시) — 모바일은
    // 호버도 없으므로, 댓글이 실제로 타이핑/유지/축소 중일 때만 말풍선을 보여주고 평소("..." 상태)엔
    // 아예 그리지 않는다.
    if (window.isNarrowViewport && !showingComment) return;

    push();
    translate(this.bubbleX, this.bubbleY);
    scale(this.bubbleScale); 

    let bw = showingComment ? this.commentBubbleW : this.bw;
    let bh = showingComment ? this.commentBubbleH : this.bh;
    let br = 10;
    let myOffset = -bh / 2;

    rectMode(CENTER);
    noStroke();

    let outlineColor = isHovered ? 255 : 0;
    let innerColor   = isHovered ? 0 : 255;
    let dotColor     = isHovered ? 255 : 0;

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
    let dToChar = dist(mx, my, this.cx, this.cy);

    if (this.isCoveredByBox) {
      let dToExclamation = dist(mx, my, this.cx, this.cy - 40);
      if (dToChar < this.w * 0.9 * touchPad || dToExclamation < 40 * touchPad) {
        this.isDragging = true;
        this.dragOffsetX = mx - this.cx;
        this.dragOffsetY = my - this.cy;
        return true;
      }
      return false;
    }

    let hitRadius = (this.bw * 0.8) * this.bubbleScale * touchPad;
    let dToBubble = dist(mx, my, this.hitX, this.hitY);

    if (dToChar < this.w * 0.9 * touchPad || dToBubble < hitRadius + 30) {
      this.isDragging = true;
      this.dragOffsetX = mx - this.cx;
      this.dragOffsetY = my - this.cy;
      return true;
    }
    return false;
  }

  checkRelease(mx, my, obstacles = []) {
    if (this.isDragging) {
      this.isDragging = false;
      this.vx = (mouseX - pmouseX) * 0.5;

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
    } else if (mx !== undefined && my !== undefined) {
      if (this.isCoveredByBox) return;

      let dToChar = dist(mx, my, this.cx, this.cy);
      let hitRadius = (this.bw * 0.8) * this.bubbleScale;
      let dToBubble = dist(mx, my, this.hitX, this.hitY);

      if (dToChar < this.w * 0.9 || dToBubble < hitRadius + 40) {
        this.openTargetPage();
      }
    }
  }

  openTargetPage() {
    window.location.href = 'wip.html';
  }

  savePositionRatio() {
    try {
      const ratioX = this.rawX / this.virtualWidthRef;
      // 💡 수정점: 로컬스토리지에 저장할 때 현재 스크롤된 cy가 아닌 원본 rawY 값을 기준으로 저장
      const ratioY = this.rawY / (window.innerHeight || 800);
      localStorage.setItem('box_char_position_ratio', JSON.stringify({ rx: ratioX, ry: ratioY }));
    } catch (e) {
      console.warn("LocalStorage 저장 실패");
    }
  }
}