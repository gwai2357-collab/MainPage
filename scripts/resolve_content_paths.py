#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
scripts/resolve_content_paths.py
💡 폴더 구조 변경(설명 포함 폴더명 정식 채택) 반영 — data/content.json, data/flipbook.json,
   data/texts.json의 srcPath/srcPathDark/frames/framesDark를, 손으로 조합한 값 대신
   contents/ 디렉터리를 실제로 스캔해서 찾아낸 진짜 경로로 자동 교정한다.

   새 폴더 패턴: contents/{카테고리글자}-{category값}/{게시물번호}-{프로젝트제목(자유표기)}/{파일명}
   예) contents/A-project/5-RenderRingDingDong/A-5_image_renderRingDingDong_frame001_scale0.5.png
   예) contents/A-project/10-LandLand/A-10_001_image_concept_frame001_scale0.6.jpg

   {프로젝트제목}은 순수 표시용 자유 텍스트라 postId/order 등 논리적 식별자만으로는 계산할
   수 없다 — 그래서 "공식으로 계산"하는 대신 디스크를 스캔해서 파일명 맨 앞의 workNumber
   (예: A-5, A-10_001)를 기준으로 실제 위치를 찾아 매핑한다.

   매칭 기준은 오직 "파일명 안의 workNumber"뿐이다 — 폴더 제목(자유 표기)이 나중에 바뀌어도
   이 스크립트를 다시 돌리기만 하면 JSON이 새 경로를 따라간다.

사용법(프로젝트 루트에서 실행):
    python scripts/resolve_content_paths.py
    python scripts/resolve_content_paths.py --dry-run   # 실제로 JSON을 쓰지 않고 무엇이 바뀔지만 출력

Pillow 등 이미지 처리 불필요 — 순수 파일시스템 탐색 + JSON 읽기/쓰기만 한다.
"""

import argparse
import json
import os
import re
import sys

# 💡 Windows 콘솔은 기본 코드페이지(cp949 등)를 쓰는 경우가 많아, 이 스크립트의 한글/특수문자
# (—, → 등) 출력 중 하나라도 그 코드페이지에 없으면 UnicodeEncodeError로 죽어버린다. stdout을
# UTF-8로 강제해 죽지 않게 한다 — 그래도 콘솔 자체가 UTF-8을 지원 안 하면 글자가 깨져 보일 수는
# 있지만(순수 화면 표시 문제), 최소한 실행은 끝까지 되고 파일/JSON은 항상 UTF-8로 올바르게 쓰인다.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
CONTENTS_DIR = os.path.join(PROJECT_ROOT, "contents")
CONTENT_JSON = os.path.join(PROJECT_ROOT, "data", "content.json")
FLIPBOOK_JSON = os.path.join(PROJECT_ROOT, "data", "flipbook.json")
TEXTS_JSON = os.path.join(PROJECT_ROOT, "data", "texts.json")

# 💡 JSON의 category 필드와 동일해야 하는, 폴더명 "{글자}-{category값}"의 예상 category값 목록.
VALID_CATEGORIES = {"project", "story", "diary"}
# 💡 콘텐츠 카테고리가 아닌 인프라성 폴더(QR코드 등 시스템 자산, 분류 전 임시 보관) — workNumber
# 기반 매칭 대상이 아니므로 스캔에서 아예 제외한다(카테고리 폴더명 검증 경고 대상도 아님).
NON_CATEGORY_FOLDERS = {"system", "temp"}

# 💡 파일명 맨 앞의 workNumber(예: A-5, A-10_001)를 뽑아낸다. workNumber 뒤에는 항상
# "_타입" 토큰(image/drawing/flipbook 등)이 이어지므로, 그 구분자 "_"가 나오는 지점까지만
# workNumber로 인정한다(그래야 "A-10"과 "A-10_001"을 헷갈리지 않는다).
WORKNUMBER_RE = re.compile(r'^([A-Za-z]+-\d+(?:_\d+)?)_')
# 💡 workNumber 자체를 "카테고리 글자" / "게시물번호" / "순번(옵션)"으로 분해 — 폴더 위치 검증용.
WORKNUMBER_PARTS_RE = re.compile(r'^([A-Za-z]+)-(\d+)(?:_(\d+))?$')
# 💡 파일명 안의 _frame{N} 토큰(자릿수 무관 — 숫자만 추출해 정렬 기준으로 씀).
FRAME_RE = re.compile(r'_frame(\d+)', re.IGNORECASE)
# 💡 확장자 바로 앞에 오는 "_dark"만 인정(파일명 중간에 우연히 "dark"가 들어간 경우를 배제).
DARK_RE = re.compile(r'_dark(?=\.[^.]+$)', re.IGNORECASE)
# 💡 scripts/generate_thumbnails.py가 만든 파생 파일은 이 스크립트의 대상이 아니다 — 원본과
# 별개의 "표시용 사본"일 뿐이라, 스캔 결과(=srcPath로 채택될 후보)에서 반드시 제외해야
# workNumber당 "이미지가 두 개 발견됨" 오탐이나, 원본 대신 썸네일이 srcPath로 채택되는
# 사고를 막을 수 있다.
# 💡 [버그 수정] "_thumb.ext"만 잡던 예전 패턴은 이후 generate_thumbnails.py가 추가한
# "_thumb_gallery"/"_thumb_mobile"/"_thumb_focus" 변형(과 다크 버전인 "_dark_thumb_*")을
# 못 걸러내서, 매 실행마다 "이미지가 두 개 이상 발견됨" 오탐 경고가 대량으로 나고 있었다.
# "_thumb" 뒤에 "_아무이름"이 더 붙어도(확장자 직전까지) 전부 파생 파일로 인정한다.
THUMB_RE = re.compile(r'_thumb(?:_[A-Za-z]+)?(?=\.[^.]+$)', re.IGNORECASE)


def parse_workNumber_from_filename(filename):
    m = WORKNUMBER_RE.match(filename)
    return m.group(1) if m else None


def parse_folder_category(cat_folder_name):
    """'A-project' -> ('A', 'project'). '-'가 없으면 (None, None)."""
    if '-' not in cat_folder_name:
        return None, None
    letter, _, value = cat_folder_name.partition('-')
    return letter, value


def parse_folder_post_number(post_folder_name):
    """'5-RenderRingDingDong' -> '5'. 제목 없이 번호만 있는 폴더('1' 등, 예: 초기 C-diary
    폴더들)도 허용한다. 형식이 안 맞으면 None."""
    m = re.match(r'^(\d+)(?:-.*)?$', post_folder_name)
    return m.group(1) if m else None


def scan_contents(warnings):
    """contents/ 전체를 재귀 스캔해서
        workNumber -> {"plain": path|None, "dark": path|None,
                        "frames": [path,...], "framesDark": [path,...]}
    매핑 테이블을 만들어 반환한다. 경고는 warnings 리스트에 쌓는다(조용히 넘어가지 않음)."""
    mapping = {}

    if not os.path.isdir(CONTENTS_DIR):
        warnings.append(f"[치명적] contents/ 디렉터리를 찾을 수 없음: {CONTENTS_DIR}")
        return mapping

    for cat_folder in sorted(os.listdir(CONTENTS_DIR)):
        cat_folder_path = os.path.join(CONTENTS_DIR, cat_folder)
        if not os.path.isdir(cat_folder_path):
            continue
        if cat_folder.lower() in NON_CATEGORY_FOLDERS:
            continue

        cat_letter, cat_value = parse_folder_category(cat_folder)
        if cat_value not in VALID_CATEGORIES:
            warnings.append(
                f"[경고] 카테고리 폴더명이 예상 형식과 다름(사전 정의 category: "
                f"{'/'.join(sorted(VALID_CATEGORIES))}): contents/{cat_folder}/ "
                f"(파싱된 category값='{cat_value}')"
            )

        for post_folder in sorted(os.listdir(cat_folder_path)):
            post_folder_path = os.path.join(cat_folder_path, post_folder)
            if not os.path.isdir(post_folder_path):
                continue

            post_number = parse_folder_post_number(post_folder)
            if post_number is None:
                warnings.append(
                    f"[경고] 게시물 폴더명에서 번호를 못 찾음(예상 형식: '{{번호}}-{{제목}}'): "
                    f"contents/{cat_folder}/{post_folder}/"
                )

            for root, _dirs, files in os.walk(post_folder_path):
                for fname in sorted(files):
                    if THUMB_RE.search(fname):
                        continue  # 썸네일 파생 파일은 대상 아님

                    work_number = parse_workNumber_from_filename(fname)
                    if not work_number:
                        continue  # workNumber 패턴과 안 맞는 파일은 이 스크립트와 무관 — 조용히 건너뜀

                    # 💡 폴더 위치(카테고리 글자/게시물 번호)와 파일명이 실제로 말하는 workNumber가
                    # 일치하는지 검증 — 안 맞으면 파일이 엉뚱한 폴더에 들어갔을 가능성이 있어 경고.
                    parts = WORKNUMBER_PARTS_RE.match(work_number)
                    rel_path = os.path.relpath(os.path.join(root, fname), PROJECT_ROOT).replace(os.sep, '/')
                    if parts:
                        file_letter, file_post_number = parts.group(1), parts.group(2)
                        if cat_letter and file_letter != cat_letter:
                            warnings.append(
                                f"[경고] 파일의 카테고리 글자('{file_letter}')가 폴더('{cat_letter}')와 다름: {rel_path}"
                            )
                        if post_number and file_post_number != post_number:
                            warnings.append(
                                f"[경고] 파일의 게시물번호('{file_post_number}')가 폴더('{post_number}')와 다름: {rel_path}"
                            )

                    entry = mapping.setdefault(
                        work_number, {"plain": None, "dark": None, "frames": {}, "framesDark": {}}
                    )
                    is_dark = bool(DARK_RE.search(fname))
                    frame_match = FRAME_RE.search(fname)

                    if frame_match:
                        frame_idx = int(frame_match.group(1))
                        bucket = "framesDark" if is_dark else "frames"
                        if frame_idx in entry[bucket]:
                            warnings.append(
                                f"[경고] workNumber '{work_number}'의 프레임 {frame_idx}번이 두 개 이상 "
                                f"발견됨 — '{entry[bucket][frame_idx]}' 유지, '{rel_path}' 무시"
                            )
                        else:
                            entry[bucket][frame_idx] = rel_path
                    else:
                        bucket = "dark" if is_dark else "plain"
                        if entry[bucket]:
                            warnings.append(
                                f"[경고] workNumber '{work_number}'에 {'다크 ' if is_dark else ''}이미지가 "
                                f"두 개 이상 발견됨 — '{entry[bucket]}' 유지, '{rel_path}' 무시"
                            )
                        else:
                            entry[bucket] = rel_path

    # 인덱스(dict) -> 인덱스 순 정렬된 경로 리스트로 정리
    for entry in mapping.values():
        entry["frames"] = [entry["frames"][i] for i in sorted(entry["frames"].keys())]
        entry["framesDark"] = [entry["framesDark"][i] for i in sorted(entry["framesDark"].keys())]

    return mapping


def load_json(path):
    if not os.path.isfile(path):
        return None
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path, items):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)


def resolve_single_image_json(json_path, label, mapping, warnings, dry_run):
    """content.json / texts.json처럼 항목당 이미지 한 장(srcPath/srcPathDark)인 스키마 처리."""
    items = load_json(json_path)
    if items is None:
        print(f"[건너뜀] {json_path} 없음")
        return 0

    print(f"\n=== {label} ({len(items)}개 항목) ===")
    changed = 0
    for item in items:
        wn = item.get("workNumber")
        if not wn:
            warnings.append(f"[경고] {label}: workNumber가 없는 항목(postId={item.get('postId')}) — 건너뜀")
            continue

        # 💡 texts.json의 순수 텍스트 항목처럼 스키마 자체에 srcPath/srcPathDark 필드가 아예 없는
        # 항목은 원래부터 이미지가 없는 게 정상이라, "디스크에서 못 찾음" 경고 대상에서 제외한다
        # (content.json은 이미지가 없어도 항상 srcPath 키 자체는 갖고 있으므로 영향 없음).
        if "srcPath" not in item and "srcPathDark" not in item:
            continue

        entry = mapping.get(wn)
        if not entry:
            # 💡 "조용히 누락시키지 말 것" — 디스크에 매칭되는 파일이 아예 없으면 항상 경고한다
            # (텍스트 전용 항목이라 원래 이미지가 없는 경우도 있을 수 있지만, 그 판단은 사람이
            # 하도록 경고로 남긴다 — 스크립트가 임의로 "괜찮음"이라 판단하지 않는다).
            warnings.append(f"[경고] {label}: workNumber '{wn}'에 대응하는 파일을 디스크에서 찾지 못함 — 그대로 둠")
            continue

        if entry["plain"]:
            if item.get("srcPath") != entry["plain"]:
                print(f"  {wn}: srcPath '{item.get('srcPath')}' → '{entry['plain']}'")
                if not dry_run:
                    item["srcPath"] = entry["plain"]
                changed += 1
        else:
            warnings.append(f"[경고] {label}: workNumber '{wn}'의 대표 이미지(프레임/다크가 아닌 일반 파일)를 못 찾음")

        new_dark = entry["dark"]  # 없으면 None → null로 정리(과거 경로가 남아있으면 지움)
        if item.get("srcPathDark") != new_dark:
            print(f"  {wn}: srcPathDark '{item.get('srcPathDark')}' → '{new_dark}'")
            if not dry_run:
                item["srcPathDark"] = new_dark
            changed += 1

    if changed and not dry_run:
        save_json(json_path, items)
        print(f"{label} 갱신 완료 ({changed}건)")
    elif changed:
        print(f"[dry-run] {label}: {changed}건 변경 예정")
    else:
        print(f"{label}: 변경 없음(이미 최신 상태)")

    return changed


def resolve_flipbook_json(mapping, warnings, dry_run):
    """flipbook.json은 항목당 이미지가 여러 장(frames/framesDark 배열)인 스키마 처리."""
    items = load_json(FLIPBOOK_JSON)
    if items is None:
        print(f"[건너뜀] {FLIPBOOK_JSON} 없음")
        return 0

    print(f"\n=== flipbook.json ({len(items)}개 항목) ===")
    changed = 0
    for item in items:
        wn = item.get("workNumber")
        if not wn:
            warnings.append(f"[경고] flipbook.json: workNumber가 없는 항목(postId={item.get('postId')}) — 건너뜀")
            continue

        entry = mapping.get(wn)
        if not entry:
            warnings.append(f"[경고] flipbook.json: workNumber '{wn}'에 대응하는 파일을 디스크에서 찾지 못함 — 그대로 둠")
            continue

        if entry["frames"]:
            old_frames = item.get("frames") or []
            if old_frames != entry["frames"]:
                print(f"  {wn}: frames {len(old_frames)}개 → {len(entry['frames'])}개로 갱신")
                if not dry_run:
                    item["frames"] = entry["frames"]
                changed += 1
        else:
            warnings.append(f"[경고] flipbook.json: workNumber '{wn}'의 프레임(_frame번호) 파일을 하나도 못 찾음")

        new_frames_dark = entry["framesDark"] or None
        old_frames_dark = item.get("framesDark")
        if old_frames_dark != new_frames_dark:
            print(f"  {wn}: framesDark {len(old_frames_dark) if old_frames_dark else 0}개 → "
                  f"{len(new_frames_dark) if new_frames_dark else 0}개로 갱신")
            if not dry_run:
                item["framesDark"] = new_frames_dark
            changed += 1

    if changed and not dry_run:
        save_json(FLIPBOOK_JSON, items)
        print(f"flipbook.json 갱신 완료 ({changed}건)")
    elif changed:
        print(f"[dry-run] flipbook.json: {changed}건 변경 예정")
    else:
        print("flipbook.json: 변경 없음(이미 최신 상태)")

    return changed


def main():
    parser = argparse.ArgumentParser(description="contents/ 디스크 실제 경로를 스캔해 JSON의 이미지 경로를 자동 교정한다.")
    parser.add_argument("--dry-run", action="store_true", help="실제로 JSON을 쓰지 않고 무엇이 바뀔지만 출력.")
    args = parser.parse_args()

    print(f"프로젝트 루트: {PROJECT_ROOT}")
    print(f"contents/ 스캔 중..." + (" (dry-run)" if args.dry_run else ""))

    warnings = []
    mapping = scan_contents(warnings)
    print(f"스캔 완료 — workNumber {len(mapping)}개 발견")

    total_changed = 0
    total_changed += resolve_single_image_json(CONTENT_JSON, "content.json", mapping, warnings, args.dry_run)
    total_changed += resolve_single_image_json(TEXTS_JSON, "texts.json", mapping, warnings, args.dry_run)
    total_changed += resolve_flipbook_json(mapping, warnings, args.dry_run)

    if warnings:
        print(f"\n=== 경고 ({len(warnings)}건) ===")
        for w in warnings:
            print(w)
    else:
        print("\n경고 없음.")

    print(f"\n총 변경: {total_changed}건" + (" (dry-run이라 실제로 저장되지 않음)" if args.dry_run else ""))


if __name__ == "__main__":
    main()
