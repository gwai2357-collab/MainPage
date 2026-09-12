// js/DraggableDoodle.js
// 💡 '캐릭터 관계' 실험용 범용 부착물.
//    drawFn()은 순수 그리기 함수라, 도형이 나중에 바뀌어도 이 파일의 상태/위치 로직은 그대로 재사용 가능.

class DraggableDoodle {
  constructor(x, y, w, h, drawFn, objScale = 1.0, getImgFn = null) {
    this.rawX = x;
    this.rawY = y;
    this.cx = x;
    this.cy = y;
    this.w = w; this.h = h;
    this.drawFn = drawFn;
    // #PC 💡 히트박스를 사진 실루엣(알파 채널)에 맞추기 위해, "지금 그려지고 있는 실제 이미지"를
    // 돌려주는 함수를 받아둔다(다크모드에 따라 이미지가 바뀌는 모자/안경 대응 — drawFn과 동일한
    // 판단 로직을 그대로 재사용). 안 넘기거나 이미지가 아직 없으면 contains()가 기존처럼
    // 사각형 히트박스로 자동 폴백한다.
    this.getImgFn = getImgFn;
    // 💡 오브젝트별 크기 배율. 히트박스(w/h)와 실제 그리기 모두에 곱해져서, 이 값만 바꾸면
    // hostRadius 판정에 쓰이는 anchor 거리 계산과는 무관하게 딱 이 오브젝트의 크기만 조절된다.
    this.objScale = objScale;

    this.isDragging = false;
    this.dragOffsetX = 0; this.dragOffsetY = 0;

    // 💡 부착 상태
    this.isAttached = false;
    this.hostRef = null;       // 붙어있는 캐릭터 인스턴스(pebble/boxChar/house 등)
    this.localOffsetX = 0;     // 호스트 anchor 기준 상대 위치 (붙는 순간 고정)
    this.localOffsetY = 0;
    this.attachRadius = 90;    // 놓았을 때 이 반경 안에 호스트가 있으면 부착 (호스트별 커스텀 radius가 없을 때 기본값)
    // 💡 집처럼 스티커가 몸체보다 "위"에 그려져야 하는 호스트에 붙었을 때의 렌더 우선순위 표시.
    //    hostCandidates에서 그 호스트 항목에 zBias:'top'을 주면 붙는 순간 이 값이 저장된다.
    this.hostZBias = null;

    this.liftY = 0;
    this.targetLiftY = 0;
    this.fallVelocity = 0;

    this.rotAngle = 0;
    this.rotVelocity = 0;
    this.squash = 1.0;
  }

  // #PC 💡 드래그로 집어드는 판정은 원래대로 단순 사각형 히트박스 — 알파 채널 정밀 판정은
  // (실루엣이 아니라) 텍스트 회피용으로만 쓰기로 함(getSilhouetteBox() 참고).
  contains(mx, my) {
    let touchPad = (typeof window !== 'undefined' && window.isTouchDevice) ? 1.2 : 1.0; // 💡 손가락은 커서보다 부정확해서 판정 영역을 넉넉하게 키움 (스티커끼리 겹쳐 오탭되던 문제로 1.5→1.2로 축소)
    let hw = (this.w * this.objScale * touchPad) / 2;
    let hh = (this.h * this.objScale * touchPad) / 2;
    return mx > this.cx - hw && mx < this.cx + hw &&
           my > this.cy - hh && my < this.cy + hh;
  }

  // #PC 💡 텍스트 회피(LiquidText)용 장애물 — 드래그 판정(contains(), 위 그대로 유지)과는
  // 별개다. LiquidText._draw()는 줄(행)마다 각 장애물의 getXRangeAtY(그 줄의 세로 중앙)를
  // "매번 다시" 호출해서 가로 회피 구간을 구한다(회전된 사진이 줄마다 다른 대각선 경계를
  // 만드는 것과 같은 구조) — 그래서 단순히 트리밍된 사각형 하나(예전 getSilhouetteBox())를
  // 돌려주면 여전히 "각진 사각형"으로만 보인다. 대신 그 줄의 y가 실제 이미지의 어느 픽셀
  // 행(row)에 해당하는지 계산해서, primeDoodlePixels()가 미리 스캔해둔 그 행의 실제
  // 불투명 픽셀 가로 범위(img._rowRanges[row])를 그때그때 돌려준다 — 안경알처럼 둥근
  // 부분은 위/아래로 갈수록 실제로 좁아지는 행 범위를 그대로 반영해 텍스트가 곡선을
  // 따라 흐른다(단, 한 행 안에 서로 떨어진 두 조각—예: 두 안경알 사이 빈틈—이 있어도
  // 인터페이스가 구간을 하나만 지원해 그 사이는 이어붙여 반환한다 — 완벽한 구멍까지는
  // 아니지만 사각형보다는 실제 모양에 훨씬 가깝다).
  // topPadding/bottomPadding: 위/아래 각각 따로 줄 수 있는 여유(기본은 padding과 동일) — 안
  // 넘기면 기존처럼 사방 동일하고, 넘기면 위/아래를 서로 다르게(예: 아래만 한 줄 더) 뺄 수 있다.
  getSilhouetteObstacle(padding = 0, topPadding = padding, bottomPadding = padding) {
    let img = this.getImgFn ? this.getImgFn() : null;
    if (!img || img.width <= 1 || !img._trimBounds || !img._rowRanges) {
      // 폴백: 알파 정보가 아직 없으면 지정된 박스 크기 그대로(패딩만 추가)의 고정 사각형.
      let hw = (this.w * this.objScale) / 2 + padding;
      let fcx = this.cx, fcy = this.cy;
      let fTop = fcy - (this.h * this.objScale) / 2 - topPadding;
      let fBottom = fcy + (this.h * this.objScale) / 2 + bottomPadding;
      return { yTop: fTop, yBottom: fBottom, getXRangeAtY: () => [fcx - hw, fcx + hw] };
    }

    let fitScale = Math.min(this.w / img.width, this.h / img.height) * this.objScale;
    let tb = img._trimBounds;
    let selfRef = this;
    return {
      yTop: this.cy + (tb.minY - img.height / 2) * fitScale - topPadding,
      yBottom: this.cy + (tb.maxY - img.height / 2) * fitScale + bottomPadding,
      getXRangeAtY: (y) => {
        // 💡 imageMode(CENTER)로 그려지는 방식(drawDoodleImageCentered)과 동일한 매핑 —
        // 월드 y → 이 오브젝트 로컬 픽셀 행.
        let localY = (y - selfRef.cy) / fitScale + img.height / 2;
        let row = Math.floor(localY);
        if (row < 0 || row >= img.height) {
          // 💡 topPadding/bottomPadding으로 일부러 늘려둔 "실제 그림 밖" 여백 구간 — 여기서
          // null을 반환하면 회피 자체가 사라져(패딩을 아무리 키워도 텍스트가 그대로 붙는 버그의
          // 원인이었음) 트림된 가로 범위(tb.minX~maxX)로 그대로 막아서 진짜 빈 여백을 만든다.
          return [
            selfRef.cx + (tb.minX - img.width / 2) * fitScale - padding,
            selfRef.cx + (tb.maxX - img.width / 2) * fitScale + padding
          ];
        }
        let r = img._rowRanges[row];
        if (!r) return null; // 이 행엔 불투명 픽셀이 전혀 없음 — 이 줄에서는 회피할 필요 없음
        return [
          selfRef.cx + (r[0] - img.width / 2) * fitScale - padding,
          selfRef.cx + (r[1] - img.width / 2) * fitScale + padding
        ];
      }
    };
  }

  // mx,my: 줌 보정된 화면 좌표
  pressed(mx, my) {
    if (this.contains(mx, my)) {
      // 💡 부착 중이었다면 즉시 해제하고 자유롭게 집어드는 상태로 전환
      this.isAttached = false;
      this.hostRef = null;
      this.hostZBias = null;

      this.isDragging = true;
      this.dragOffsetX = mx - this.cx;
      this.dragOffsetY = my - this.cy;
      this.targetLiftY = -50;
      this.fallVelocity = 0;
      return true;
    }
    return false;
  }

  // hostCandidates: [{ ref, anchor: {x,y}, radius?, zBias? }, ...]
  //   radius: 이 호스트에 대해서만 쓸 판정 반경 (없으면 this.attachRadius 기본값)
  //   zBias: 'top'을 주면 붙었을 때 이 스티커가 호스트 몸체보다 위(앞)에 그려짐 (집처럼 몸체가 크고
  //          자체 레이어 y가 -99999보다 훨씬 큰 호스트용)
  released(hostCandidates = []) {
    if (!this.isDragging) return;
    this.isDragging = false;

    let closest = null;
    let closestDist = Infinity;
    for (let h of hostCandidates) {
      let r = (h.radius !== undefined) ? h.radius : this.attachRadius;
      let d = dist(this.cx, this.cy, h.anchor.x, h.anchor.y);
      if (d < r && d < closestDist) {
        closest = h;
        closestDist = d;
      }
    }

    if (closest) {
      this.isAttached = true;
      this.hostRef = closest.ref;
      this.hostZBias = closest.zBias || null;
      this.localOffsetX = this.cx - closest.anchor.x;
      this.localOffsetY = this.cy - closest.anchor.y;
      this.liftY = 0;
      this.fallVelocity = 0;
    } else {
      this.isAttached = false;
      this.hostZBias = null;
      this.targetLiftY = 0; // 낙하 시작
    }
  }

  // offsetXParam/offsetYParam: 다른 독립 캐릭터들과 동일한 스크롤 휩쓸림용 오프셋(원통좌표 보정 포함)
  update(mx, my, offsetXParam = 0, offsetYParam = 0) {
    if (this.isAttached && this.hostRef) {
      // 💡 부착 상태: 호스트의 현재 시각적 위치 + 저장해둔 상대 오프셋만 따라감.
      //    물리 연산(들림/낙하/흔들림)은 전부 건너뜀 — 회전은 나중에 추가 예정.
      let anchor = this.hostRef.getAttachAnchor();
      this.cx = anchor.x + this.localOffsetX;
      this.cy = anchor.y + this.localOffsetY;
      this.rawX = this.cx - offsetXParam;
      this.rawY = this.cy - offsetYParam;
      return;
    }

    if (this.isDragging) {
      this.cx = mx - this.dragOffsetX;
      this.cy = my - this.dragOffsetY;
      this.rawX = this.cx - offsetXParam;
      this.rawY = this.cy - offsetYParam;
      this.liftY = lerp(this.liftY, this.targetLiftY, 0.25);
    } else {
      // 💡 조약돌/박스와 동일한 패턴: 독립(땅) 상태일 땐 rawX/rawY + 오프셋으로 위치 결정
      this.cx = this.rawX + offsetXParam;
      this.cy = this.rawY + offsetYParam;

      if (this.liftY < 0 || this.fallVelocity !== 0) {
        this.fallVelocity += 4.2;
        this.liftY += this.fallVelocity;

        if (this.liftY >= 0) {
          this.liftY = 0;
          if (abs(this.fallVelocity) > 3) {
            this.rotVelocity = (this.fallVelocity > 0 ? 1 : -1) * 0.12 * min(this.fallVelocity / 10, 2);
            this.squash = 0.82;
          }
          this.fallVelocity = 0;
        }
      }
    }

    this.rotVelocity += -this.rotAngle * 0.5;
    this.rotVelocity *= 0.5;
    this.rotAngle += this.rotVelocity;
    this.squash = lerp(this.squash, 1.0, 0.15);
  }

  draw() {
    let liftRatio = constrain(-this.liftY / 60, 0, 1);

    if (!this.isAttached && liftRatio > 0.001) {
      let shadowAlpha = lerp(0, 45, liftRatio);
      let shadowScale = lerp(0.9, 0.55, liftRatio);
      noStroke();
      fill(0, shadowAlpha);
      ellipse(this.cx, this.cy + this.h * 0.4 * this.objScale, this.w * 0.75 * shadowScale * this.objScale, this.h * 0.16 * shadowScale * this.objScale);
    }

    push();
    translate(this.cx, this.cy + this.liftY);
    rotate(this.rotAngle);
    scale((1.0 + (1.0 - this.squash) * 0.1) * this.objScale, this.squash * this.objScale);
    this.drawFn();
    pop();
  }

  // 💡 기본은 pebble/box와 동일한 배경 레이어(y: -99999) — sketch.js에서 이 둘 뒤에 concat해서
  //    항상 그 위에 그려지도록 함. 다만 집처럼 자체 레이어 y가 훨씬 큰(항상 사진 위 등) 호스트에
  //    붙은 경우(zBias:'top')엔 -99999로는 그 호스트 몸체보다 뒤로 밀려버리므로, 그럴 때만
  //    호스트보다도 확실히 큰 값을 써서 "몸체 위에 씌워진" 것처럼 보이게 한다.
  getRenderItems() {
    let sortY = (this.isAttached && this.hostZBias === 'top') ? 9500000 : -99999;
    return [{
      y: sortY,
      render: () => this.draw()
    }];
  }
}

// ================= 오브젝트별 드로잉 함수 (원점 기준, 자유롭게 교체 가능) =================
// 💡 기존엔 벡터 선(line/ellipse/beginShape)으로 그렸는데, 실제 사진(contents/system/
// system-contents/System_*.png)으로 교체한다.
// 모자/안경은 다크모드 변형(화이트=라이트 모드용/다크=다크 모드용, 사이트 전역의 srcPathDark
// 관례와 동일)이 있고, 새싹(plant)은 한 장뿐이라 모드와 무관하게 그대로 쓴다.
let doodlePlantImg = null;
let doodleHatImgWhite = null, doodleHatImgDark = null;
let doodleGlassesImgWhite = null, doodleGlassesImgDark = null;

// 💡 p5.js는 전역 모드에서 loadImage() 등의 전역 함수를 p5 인스턴스가 실제로 생성된 뒤에야
// window에 붙인다 — 이 파일은 <script> 태그로 그 인스턴스 생성보다 먼저 파싱/실행되므로,
// 예전에 이 자리에서 곧바로 loadImage()를 호출했더니 "loadImage is not defined"로 조용히
// 실패해(콘솔 에러 하나만 남기고 이후 statement들은 실행 안 됨) 5개 전부 로드 자체가 안
// 됐었다 — 오브젝트는 존재(드래그/충돌은 정상)하는데 화면엔 아무것도 안 보이던 원인.
// sketch.js의 setup()(p5 인스턴스가 이미 살아있는 시점)에서 이 함수를 호출해야 한다.
// #PC 💡 getSilhouetteObstacle()(텍스트 회피용 장애물)이 매 프레임/매 줄마다 픽셀을 다시
// 훑지 않도록, 로드가 끝나는 시점에 딱 한 번 스캔해서 두 가지를 img에 캐싱해둔다:
//   - _trimBounds: 투명하지 않은 픽셀 전체의 꽉 끼는 경계(장애물의 세로 범위 yTop/yBottom용).
//   - _rowRanges: 각 픽셀 행(y)마다 "그 행에서 불투명 픽셀이 걸리는 최소~최대 x" 배열
//     (행에 그림이 전혀 없으면 null) — getXRangeAtY(y)가 줄(텍스트 행)마다 실제 윤곽선
//     가로 폭을 그때그때 돌려줄 수 있는 건 이 배열 덕분(안경알처럼 둥근 부분이 위/아래로
//     갈수록 실제로 좁아지는 걸 반영). alpha > 10(옅은 안티앨리어싱 가장자리는 포함)을
//     "그림이 있는 픽셀"로 본다.
function primeDoodlePixels(img) {
  try {
    img.loadPixels();
    let minX = img.width, minY = img.height, maxX = -1, maxY = -1;
    let rowRanges = new Array(img.height).fill(null);
    for (let y = 0; y < img.height; y++) {
      let rMin = -1, rMax = -1;
      for (let x = 0; x < img.width; x++) {
        let a = img.pixels[(y * img.width + x) * 4 + 3];
        if (a > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (rMin === -1) rMin = x;
          rMax = x;
        }
      }
      if (rMin !== -1) rowRanges[y] = [rMin, rMax + 1];
    }
    img._trimBounds = (maxX >= minX && maxY >= minY)
      ? { minX, minY, maxX: maxX + 1, maxY: maxY + 1 }
      : { minX: 0, minY: 0, maxX: img.width, maxY: img.height }; // 💡 전부 투명한 경우(이례적) — 원본 전체로 폴백
    img._rowRanges = rowRanges;
  } catch (e) { /* getSilhouetteObstacle()가 _trimBounds/_rowRanges 없을 때 자체 폴백함 */ }
}

function loadDoodleImages() {
  loadImage('contents/system/system-contents/System_plant.png', img => { doodlePlantImg = img; primeDoodlePixels(img); });
  loadImage('contents/system/system-contents/System_hat_white.png', img => { doodleHatImgWhite = img; primeDoodlePixels(img); });
  loadImage('contents/system/system-contents/System_hat_dark.png', img => { doodleHatImgDark = img; primeDoodlePixels(img); });
  loadImage('contents/system/system-contents/System_glasses_white.png', img => { doodleGlassesImgWhite = img; primeDoodlePixels(img); });
  loadImage('contents/system/system-contents/System_glasses_dark.png', img => { doodleGlassesImgDark = img; primeDoodlePixels(img); });
}

// 💡 이미지를 원점 중심으로, maxW×maxH 박스 안에 비율을 유지한 채 맞춰 그린다(sketch.js에서
// new DraggableDoodle()에 넘긴 w/h와 동일한 값을 넘겨서 히트박스 크기와 시각 크기를 맞춘다).
function drawDoodleImageCentered(img, maxW, maxH) {
  if (!img || img.width < 2) return;
  let fitScale = min(maxW / img.width, maxH / img.height);
  let w = img.width * fitScale;
  let h = img.height * fitScale;
  imageMode(CENTER);
  image(img, 0, 0, w, h);
}

function drawPlant() {
  drawDoodleImageCentered(doodlePlantImg, 130, 160);
}

function drawGlasses() {
  let img = window.isDarkMode ? doodleGlassesImgDark : doodleGlassesImgWhite;
  drawDoodleImageCentered(img, 180, 120);
}

function drawHat() {
  let img = window.isDarkMode ? doodleHatImgDark : doodleHatImgWhite;
  drawDoodleImageCentered(img, 220, 140);
}
