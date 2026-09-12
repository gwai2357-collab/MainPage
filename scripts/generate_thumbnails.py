#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
scripts/generate_thumbnails.py
💡 빌드타임 썸네일 파이프라인 — data/content.json / data/flipbook.json에 등록된 원본 이미지를
   "표시 크기" 기준(기본: 긴 변 800px)으로 축소한 사본을 원본과 같은 폴더에 만들고,
   각 JSON 항목에 srcPathThumb(/ srcPathDarkThumb / framesThumb / framesDarkThumb) 필드를
   채워 넣는다.

   명명 규칙: 원본 파일명 뒤에 "_thumb" 접미사를 붙인다(기존 "_dark" 접미사와 동일한 원칙).
   예) A-1_001_image_view_scale2.0.png → A-1_001_image_view_scale2.0_thumb.png

   원본(srcPath/frames 등)은 절대 건드리거나 삭제하지 않는다 — 이 스크립트는 오직 "축소된
   사본을 새로 만들고, 그 경로를 JSON에 추가로 적어 넣는" 일만 한다. 포커스(확대) 시에도
   더 이상 원본을 직접 쓰지 않는다 — srcPathFocusThumb(비-force_original 항목) 또는 이미
   충분히 큰 srcPathThumb(force_original 항목, FORCE_ORIGINAL_CAP=2000px)를 대신 쓴다.
   원본을 그대로 디코딩하면 클릭 직후 한 프레임이 버벅이는 문제가 있었다(실측 확인).

사용법(프로젝트 루트에서 실행):
    python scripts/generate_thumbnails.py
    python scripts/generate_thumbnails.py --max-side 800
    python scripts/generate_thumbnails.py --dry-run          # 파일/JSON을 실제로 건드리지 않고 뭘 할지만 출력
    python scripts/generate_thumbnails.py --force             # 이미 _thumb 파일이 있어도 다시 생성

필요 패키지: Pillow (pip install Pillow)
"""

import argparse
import json
import os
import sys

# 💡 Windows 콘솔은 기본 코드페이지(cp949 등)를 쓰는 경우가 많아, 이 스크립트의 한글/특수문자
# 출력 중 하나라도 그 코드페이지에 없으면 UnicodeEncodeError로 죽어버린다(resolve_content_paths.py
# 에서 실제로 겪은 문제). stdout을 UTF-8로 강제해 죽지 않게 한다.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

try:
    from PIL import Image, ImageOps
except ImportError:
    print("Pillow가 설치되어 있지 않습니다. 먼저 다음을 실행하세요:\n    pip install Pillow", file=sys.stderr)
    sys.exit(1)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
CONTENT_JSON = os.path.join(PROJECT_ROOT, "data", "content.json")
FLIPBOOK_JSON = os.path.join(PROJECT_ROOT, "data", "flipbook.json")

# 썸네일로 만들지 않을 확장자(움직이는 gif는 Pillow로 리사이즈하면 애니메이션이 깨지므로 제외 —
# 이 프로젝트의 움직이는 gif는 image/ 폴더의 구식 콘텐츠뿐이라 content.json/flipbook.json에는
# 해당 사항이 없지만, 혹시 몰라 방어적으로 건너뛴다).
SKIP_EXTENSIONS = {".gif"}

# 💡 아이템별 "실제 필요한 크기" 계산용 — sketch.js의 화면 배치 공식과 반드시 같은 값을 써야 한다
# (baseDim = 350 * imageGlobalScale * mainDisplayScale). 사이트 쪽 값이 바뀌면 여기도 같이 바꿔야
# 한다(js/sketch.js 맨 위쪽 `let imageGlobalScale = ...` 참고). 이 값을 몰라도(플립북 프레임처럼
# JSON에 mainDisplayScale이 없는 경우) 기존처럼 --max-side 기본값만 적용된다.
SITE_BASE_DISPLAY_DIM = 350
SITE_IMAGE_GLOBAL_SCALE = 1.5
# 💡 js/sketch.js의 `const MOBILE_MAIN_PHOTO_SCALE = 0.8;`과 반드시 같은 값을 써야 한다 —
# 모바일은 이 배율만큼 데스크톱보다 작게 표시되므로, 모바일 전용 크기 계산에도 반영해야 한다.
MOBILE_MAIN_PHOTO_SCALE = 0.8
# 💡 모바일 폰은 devicePixelRatio(레티나 등 고밀도 디스플레이) 2~3배가 흔한데, 이 값을 반영하지
# 않으면 "표시 크기"만 기준으로 축소본을 만들어 실제 렌더링되는 물리 픽셀 수보다 작아진다
# (p5 기본 pixelDensity가 devicePixelRatio를 따라가기 때문 — FORCE_ORIGINAL_CAP_DRAWING과 동일한
# 이유). 3배까지는 과하게 무거워질 수 있어(메모리) 2배 정도로 절충한다.
MOBILE_PIXEL_DENSITY_FACTOR = 2
# 💡 예전엔 이 항목들을 "아예 원본 그대로"(무제한) 썼는데, 데스크톱 메모리 실측 결과 11개
# 항목만으로 디코딩 메모리 약 764MB를 차지해(전체 탭 메모리의 상당 부분) 2000px 상한으로
# 낮췄다 — 4K 모니터(3840px)보다도 크고 실제 표시/포커스 확대 크기를 한참 웃돌아 육안 화질
# 차이는 거의 없으면서 메모리는 약 82%(→약 141MB) 줄어든다.
FORCE_ORIGINAL_CAP = 2000
# 💡 도면(drawing)은 사진과 달리 가는 선/작은 글씨가 많아 살짝만 흐려져도 눈에 훨씬 잘 띈다 —
# 실측 결과 2000px는 고밀도(레티나) 디스플레이에서 소묘가 흐려 보였다(디스플레이 배율만큼 더
# 큰 소스가 필요, p5 기본 pixelDensity가 devicePixelRatio를 따라가기 때문). 개수가 적어(현재 7개)
# 메모리 부담이 크지 않으므로 도면 타입만 더 넉넉한 상한을 쓴다.
FORCE_ORIGINAL_CAP_DRAWING = 3200


def should_force_original(default_max_side, main_display_scale):
    """이 아이템이 평소(포커스 안 된) 상태로 화면에 표시될 때 실제로 필요한 "긴 변" 픽셀 수가
    기본 썸네일 상한(default_max_side)을 넘는지 판단한다 — 배치 배율(mainDisplayScale)이 큰
    사진은 평소 크기부터 이미 800px보다 크게 보이므로, 800px 썸네일을 쓰면 화질 손실이
    눈에 띈다. 이런 경우 훨씬 넉넉한 상한(FORCE_ORIGINAL_CAP)으로 다시 썸네일링해서 화질
    손실은 사실상 없애면서도, 무제한 원본만큼 메모리를 잡아먹지는 않게 한다."""
    if main_display_scale is None:
        return False
    needed = SITE_BASE_DISPLAY_DIM * SITE_IMAGE_GLOBAL_SCALE * main_display_scale
    return round(needed) > default_max_side


def mobile_needed_max_side(default_max_side, main_display_scale):
    """force_original이 걸린 항목이라도, 모바일은 mobileFactor(0.8)만큼 더 작게 표시되므로
    데스크톱만큼 큰 원본이 필요 없다 — 이 함수가 계산한 크기로 "모바일 전용" 축소본을 따로
    만든다. 데스크톱 화질(원본 그대로)은 전혀 건드리지 않는다. 초대형 원본(예: 9698x2363,
    4678x6623)을 모바일 브라우저가 그대로 디코딩하면 이미지 한 장에 60~120MB씩 먹어 메모리
    부족으로 탭이 죽는 문제(iOS Safari 등 모바일 브라우저는 데스크톱보다 탭당 메모리 한도가
    훨씬 낮음)를 막기 위함."""
    if main_display_scale is None:
        return default_max_side
    needed = (SITE_BASE_DISPLAY_DIM * SITE_IMAGE_GLOBAL_SCALE * main_display_scale
              * MOBILE_MAIN_PHOTO_SCALE * MOBILE_PIXEL_DENSITY_FACTOR)
    return max(default_max_side, round(needed))


def make_thumb_path(src_path, suffix="_thumb"):
    """원본 경로 → suffix 접미사가 붙은 경로(기본 "_thumb"). 확장자 앞에 삽입한다.
    모바일 전용 축소본은 suffix="_thumb_mobile"로 호출해 일반 썸네일과 구분되는 별도
    파일을 만든다."""
    root, ext = os.path.splitext(src_path)
    return f"{root}{suffix}{ext}"


def generate_one(src_rel_path, max_side, dry_run, force, stats, suffix="_thumb"):
    """src_rel_path(프로젝트 루트 기준 상대경로) 하나를 썸네일로 만든다.
    (thumb_rel_path 또는 None, reason) 튜플을 반환한다 — reason은 호출부가 "왜 없는지"를
    구분해서(예: 원본이 이미 max_side보다 작은 것 vs 원본 자체가 없는 것) JSON을 다르게
    처리하는 데 쓴다. reason 종류: 'created'|'exists'|'would_create'|'skip_small'|
    'skip_ext'|'skip_empty'|'missing'|'error'."""
    if not src_rel_path:
        return None, 'skip_empty'

    ext = os.path.splitext(src_rel_path)[1].lower()
    if ext in SKIP_EXTENSIONS:
        stats["skipped_ext"] += 1
        return None, 'skip_ext'

    src_abs_path = os.path.join(PROJECT_ROOT, src_rel_path)
    if not os.path.isfile(src_abs_path):
        print(f"  [경고] 원본 파일을 찾을 수 없음, 건너뜀: {src_rel_path}")
        stats["missing"] += 1
        return None, 'missing'

    thumb_rel_path = make_thumb_path(src_rel_path, suffix)
    thumb_abs_path = os.path.join(PROJECT_ROOT, thumb_rel_path)

    if os.path.isfile(thumb_abs_path) and not force:
        # 이미 만들어져 있으면 다시 만들지 않되, JSON에는 계속 이 경로를 채워 넣는다
        # (JSON 필드가 아직 없는 상태로 스크립트를 재실행하는 경우를 위해).
        stats["already_exists"] += 1
        return thumb_rel_path, 'exists'

    try:
        with Image.open(src_abs_path) as img:
            # 💡 세로로 찍힌 사진(휴대폰/카메라)은 원본 픽셀은 가로로 저장되고 EXIF Orientation
            # 태그로 "표시할 때 90도/180도/270도 돌려라"만 적혀있는 경우가 흔하다. 브라우저는
            # 이 태그를 자동으로 반영해서 세로로 정상 표시하지만, Pillow는 img.size/썸네일
            # 저장 모두 이 태그를 무시하고 원본 픽셀 그대로 다룬다 — 그 상태로 리사이즈해서
            # 저장하면 태그 없이 raw 픽셀만 남아, 원래 세로였던 사진이 90도 기울어져 보이는
            # 버그가 생긴다. exif_transpose()로 저장 전에 회전을 픽셀에 직접 구워 넣어서
            # 방지한다(크기가 90/270도 케이스에서 가로세로가 바뀔 수 있어 반드시 이 다음에
            # img.size를 읽어야 한다).
            img = ImageOps.exif_transpose(img)
            w, h = img.size
            longer_side = max(w, h)
            if longer_side <= max_side:
                # 💡 원본이 이미 표시 크기보다 작거나 같으면 확대(업스케일)하지 않는다 —
                # 화질만 나빠지고 용량 이득도 없다. 이 경우 썸네일 파일 자체를 만들지 않고,
                # 호출부(JSON 쪽)는 그냥 원본(srcPath)을 계속 쓰게 된다.
                stats["skipped_small"] += 1
                return None, 'skip_small'

            ratio = max_side / float(longer_side)
            new_w = max(1, round(w * ratio))
            new_h = max(1, round(h * ratio))

            if dry_run:
                print(f"  [dry-run] {src_rel_path} ({w}x{h}) → {thumb_rel_path} ({new_w}x{new_h})")
                stats["would_create"] += 1
                return thumb_rel_path, 'would_create'

            # 💡 RGBA/팔레트 등 다양한 모드를 다루면서도 원본 포맷(PNG/JPEG 등)을 그대로 유지한다.
            resized = img.convert(img.mode) if img.mode != "P" else img.convert("RGBA")
            resized = resized.resize((new_w, new_h), Image.LANCZOS)

            save_kwargs = {}
            if ext in (".jpg", ".jpeg"):
                if resized.mode in ("RGBA", "P"):
                    resized = resized.convert("RGB")
                save_kwargs["quality"] = 85
                save_kwargs["optimize"] = True
            elif ext == ".png":
                save_kwargs["optimize"] = True

            os.makedirs(os.path.dirname(thumb_abs_path), exist_ok=True)
            resized.save(thumb_abs_path, **save_kwargs)

        print(f"  생성: {src_rel_path} ({w}x{h}) → {thumb_rel_path} ({new_w}x{new_h})")
        stats["created"] += 1
        return thumb_rel_path, 'created'
    except Exception as e:
        print(f"  [오류] {src_rel_path} 처리 실패: {e}", file=sys.stderr)
        stats["errors"] += 1
        return None, 'error'


def process_content_json(max_side, dry_run, force, stats):
    if not os.path.isfile(CONTENT_JSON):
        print(f"[건너뜀] {CONTENT_JSON} 없음")
        return
    with open(CONTENT_JSON, "r", encoding="utf-8") as f:
        items = json.load(f)

    print(f"\n=== content.json ({len(items)}개 항목) ===")
    # 💡 srcPathThumb 필드를 지워도 되는 경우는 "원본이 이미 max_side보다 작아 그대로 써도
    # 되는"(skip_small) 경우와 "애초에 srcPath가 없음"(skip_empty, 텍스트 전용 항목)뿐이다 —
    # missing/error/skip_ext 때는 원인이 일시적이거나 이 스크립트가 못 다루는 것뿐이니, 예전에
    # 만들어둔 필드가 있다면 그대로 둔다(성급하게 지워서 멀쩡히 쓰던 썸네일 참조를 잃지 않도록).
    CLEARABLE_REASONS = {'skip_small', 'skip_empty'}
    for item in items:
        main_display_scale = item.get("mainDisplayScale")
        force_original = should_force_original(max_side, main_display_scale)
        # 💡 화면 표시 크기가 커서 800px로는 화질 손실이 눈에 띄는 항목은 FORCE_ORIGINAL_CAP
        # (2000px, 도면은 FORCE_ORIGINAL_CAP_DRAWING=3200px)로, 아니면 평소 상한(max_side, 기본
        # 800)으로 썸네일링한다 — 예전처럼 아예 원본을 그대로 쓰지는 않는다(무제한 원본은 메모리
        # 부담이 커서 상한을 뒀다).
        if force_original:
            desktop_max_side = FORCE_ORIGINAL_CAP_DRAWING if item.get("type") == "drawing" else FORCE_ORIGINAL_CAP
        else:
            desktop_max_side = max_side

        thumb, reason = generate_one(item.get("srcPath"), desktop_max_side, dry_run, force, stats)
        if thumb:
            item["srcPathThumb"] = thumb
        elif "srcPathThumb" in item and reason in CLEARABLE_REASONS:
            del item["srcPathThumb"]

        dark_thumb, dark_reason = generate_one(item.get("srcPathDark"), desktop_max_side, dry_run, force, stats)
        if dark_thumb:
            item["srcPathDarkThumb"] = dark_thumb
        elif "srcPathDarkThumb" in item and dark_reason in CLEARABLE_REASONS:
            del item["srcPathDarkThumb"]

        # 💡 모바일 전용 — 화면 표시 크기가 커서 데스크톱이 상한을 키워 쓰기로 한(force_original)
        # 항목만, 모바일 표시 크기(mobileFactor 0.8 반영, 데스크톱보다 작음)에 맞춘 더 작은 축소본을
        # 별도로 만든다. 데스크톱 화질(FORCE_ORIGINAL_CAP)은 전혀 건드리지 않으면서, 모바일
        # 브라우저가 그 큰 이미지를 그대로 디코딩해 메모리 부족으로 탭이 죽는 문제(iOS Safari 등은
        # 탭당 메모리 한도가 데스크톱보다 훨씬 낮음)를 막는다.
        if force_original:
            mobile_max_side = mobile_needed_max_side(max_side, main_display_scale)
            m_thumb, m_reason = generate_one(item.get("srcPath"), mobile_max_side, dry_run, force, stats,
                                              suffix="_thumb_mobile")
            if m_thumb:
                item["srcPathMobileThumb"] = m_thumb
            elif "srcPathMobileThumb" in item and m_reason in CLEARABLE_REASONS:
                del item["srcPathMobileThumb"]

            m_dark_thumb, m_dark_reason = generate_one(item.get("srcPathDark"), mobile_max_side, dry_run, force,
                                                         stats, suffix="_thumb_mobile")
            if m_dark_thumb:
                item["srcPathDarkMobileThumb"] = m_dark_thumb
            elif "srcPathDarkMobileThumb" in item and m_dark_reason in CLEARABLE_REASONS:
                del item["srcPathDarkMobileThumb"]

            # 💡 갤러리 보기 모드 전용 — 갤러리 카드는 화면에 아주 작게(가로 5열) 표시되므로
            # "길이가 긴 사진 규칙"(force_original, 메인 모드 전용)을 적용할 이유가 없다. 항상
            # 기본 상한(max_side, mainDisplayScale 무시)의 작은 카드 썸네일을 따로 만들어 둔다 —
            # 확대(포커스)했을 때만 원본/모바일 축소본으로 갈아 낀다(js/sketch.js buildFiniteGallery
            # 참고). force_original이 아닌 항목은 이미 srcPathThumb 자체가 기본 상한으로 충분히
            # 작으므로 중복 생성하지 않는다.
            g_thumb, g_reason = generate_one(item.get("srcPath"), max_side, dry_run, force, stats,
                                              suffix="_thumb_gallery")
            if g_thumb:
                item["srcPathGalleryThumb"] = g_thumb
            elif "srcPathGalleryThumb" in item and g_reason in CLEARABLE_REASONS:
                del item["srcPathGalleryThumb"]

            g_dark_thumb, g_dark_reason = generate_one(item.get("srcPathDark"), max_side, dry_run, force, stats,
                                                         suffix="_thumb_gallery")
            if g_dark_thumb:
                item["srcPathDarkGalleryThumb"] = g_dark_thumb
            elif "srcPathDarkGalleryThumb" in item and g_dark_reason in CLEARABLE_REASONS:
                del item["srcPathDarkGalleryThumb"]
            # 💡 force_original 항목은 srcPathThumb 자체가 이미 FORCE_ORIGINAL_CAP(2000px)이라
            # 아래의 "포커스 확대 전용 썸네일"이 따로 필요 없다 — 혹시 예전에 만들어둔 게 있다면
            # (요구 조건이 바뀌어 이제야 force_original이 된 경우 등) 청소한다.
            item.pop("srcPathFocusThumb", None)
            item.pop("srcPathDarkFocusThumb", None)
        else:
            # 💡 예전엔 force_original이었다가 이번엔 아닌 경우(mainDisplayScale이 낮춰졌다든가) —
            # 더 이상 필요 없는 모바일/갤러리 전용 필드를 청소한다.
            item.pop("srcPathMobileThumb", None)
            item.pop("srcPathDarkMobileThumb", None)
            item.pop("srcPathGalleryThumb", None)
            item.pop("srcPathDarkGalleryThumb", None)

            # 💡 포커스(확대) 전용 썸네일 — force_original이 아닌 항목은 평소엔 800px급 썸네일만
            # 쓰지만, 클릭해서 확대되면 화면을 거의 채울 만큼 커지므로 800px로는 화질이 부족하다.
            # 예전엔 이때 원본(srcPath)을 그대로 불러왔는데, 원본이 수천만 픽셀급이면 그 순간
            # 디코딩 때문에 클릭 직후 한 프레임이 버벅였다(실측으로 확인). FORCE_ORIGINAL_CAP과
            # 동일한 2000px 상한으로 미리 만들어두면 화질은 원본과 육안으로 구분 안 되면서
            # 디코딩 비용은 훨씬 작아 그 버벅임이 사라진다.
            f_thumb, f_reason = generate_one(item.get("srcPath"), FORCE_ORIGINAL_CAP, dry_run, force, stats,
                                              suffix="_thumb_focus")
            if f_thumb:
                item["srcPathFocusThumb"] = f_thumb
            elif "srcPathFocusThumb" in item and f_reason in CLEARABLE_REASONS:
                del item["srcPathFocusThumb"]

            f_dark_thumb, f_dark_reason = generate_one(item.get("srcPathDark"), FORCE_ORIGINAL_CAP, dry_run, force,
                                                         stats, suffix="_thumb_focus")
            if f_dark_thumb:
                item["srcPathDarkFocusThumb"] = f_dark_thumb
            elif "srcPathDarkFocusThumb" in item and f_dark_reason in CLEARABLE_REASONS:
                del item["srcPathDarkFocusThumb"]

    if not dry_run:
        with open(CONTENT_JSON, "w", encoding="utf-8") as f:
            json.dump(items, f, ensure_ascii=False, indent=2)
        print(f"content.json 갱신 완료 ({CONTENT_JSON})")


def process_flipbook_json(max_side, dry_run, force, stats):
    if not os.path.isfile(FLIPBOOK_JSON):
        print(f"[건너뜀] {FLIPBOOK_JSON} 없음")
        return
    with open(FLIPBOOK_JSON, "r", encoding="utf-8") as f:
        items = json.load(f)

    print(f"\n=== flipbook.json ({len(items)}개 항목) ===")
    for item in items:
        force_original = should_force_original(max_side, item.get("mainDisplayScale"))
        desktop_max_side = FORCE_ORIGINAL_CAP if force_original else max_side

        frames = item.get("frames") or []
        frames_thumb = []
        for path in frames:
            thumb, _reason = generate_one(path, desktop_max_side, dry_run, force, stats)
            # 💡 프레임 하나라도 썸네일이 없으면(원본이 이미 작아서 등) 그 인덱스는 원본 경로를
            # 그대로 채워 넣는다 — sketch.js 쪽에서 framesThumb[idx]가 항상 "이 인덱스에서 실제로
            # 쓸 경로"가 되도록(그때그때 원본/썸네일을 섞어서 판단하지 않아도 되도록) 단순화.
            frames_thumb.append(thumb or path)
        if frames:
            item["framesThumb"] = frames_thumb

        frames_dark = item.get("framesDark") or []
        if frames_dark:
            frames_dark_thumb = []
            for path in frames_dark:
                thumb, _reason = generate_one(path, desktop_max_side, dry_run, force, stats)
                frames_dark_thumb.append(thumb or path)
            item["framesDarkThumb"] = frames_dark_thumb

    if not dry_run:
        with open(FLIPBOOK_JSON, "w", encoding="utf-8") as f:
            json.dump(items, f, ensure_ascii=False, indent=2)
        print(f"flipbook.json 갱신 완료 ({FLIPBOOK_JSON})")


def main():
    parser = argparse.ArgumentParser(description="content.json/flipbook.json 원본 이미지의 표시용 썸네일을 생성한다.")
    parser.add_argument("--max-side", type=int, default=800, help="썸네일의 긴 변 최대 길이(px). 기본 800.")
    parser.add_argument("--dry-run", action="store_true", help="실제로 파일/JSON을 쓰지 않고 무엇을 할지만 출력.")
    parser.add_argument("--force", action="store_true", help="이미 _thumb 파일이 있어도 다시 생성.")
    args = parser.parse_args()

    stats = {
        "created": 0, "already_exists": 0, "skipped_small": 0,
        "skipped_ext": 0, "missing": 0, "errors": 0, "would_create": 0,
    }

    print(f"프로젝트 루트: {PROJECT_ROOT}")
    print(f"최대 변 길이: {args.max_side}px" + (" (dry-run)" if args.dry_run else ""))

    process_content_json(args.max_side, args.dry_run, args.force, stats)
    process_flipbook_json(args.max_side, args.dry_run, args.force, stats)

    print("\n=== 요약 ===")
    for k, v in stats.items():
        if v:
            print(f"  {k}: {v}")
    if stats["errors"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
