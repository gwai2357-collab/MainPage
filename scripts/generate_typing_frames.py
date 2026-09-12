# scripts/generate_typing_frames.py
#
# 로컬 전용 빌드 도구 — 웹사이트 런타임 코드가 아니다. 폰트 라이선스가 웹 임베딩
# (@font-face)을 지원하지 않아서, 실시간 렌더링 대신 이 스크립트로 로컬에서 미리 PNG
# 프레임을 구워 image/ 폴더에만 배포한다. 방문자 브라우저는 이 스크립트도, 폰트 파일도
# 받지 않고 결과물(PNG)만 받는다.
#
# 생성된 프레임은 data/flipbook.json의 frames 배열 형식 그대로 사용한다 — 자모 조합 없이
# 완성된 글자 단위로 진행하므로, TypingFlipbook.js 같은 별도 컴포넌트 없이 기존
# Flipbook.js를 그대로 재사용할 수 있다.
#
# 사용법:
#   pip install pillow --break-system-packages
#   python scripts/generate_typing_frames.py
#
# 입력: scripts/typing_source.json (배열 — 여러 항목을 한 번에 처리 가능)
# 출력: image/<outputPrefix>_0001.png, _0002.png, ... 및 scripts/typing_output.json
#       (data/flipbook.json에 그대로 옮겨 붙일 수 있는 항목 형식의 스니펫)

import json
import os
from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SOURCE_PATH = os.path.join(SCRIPT_DIR, 'typing_source.json')
OUTPUT_JSON_PATH = os.path.join(SCRIPT_DIR, 'typing_output.json')


def measure_text_width(text, font):
    """PIL 폰트로 문자열 폭(px)을 측정한다 — 사이트의 p5 textWidth()에 대응."""
    if len(text) == 0:
        return 0
    bbox = font.getbbox(text)
    return bbox[2] - bbox[0]


def wrap_text_lines(text, font, max_width_px):
    """사이트의 wrapTextLines()(BoxChar.js/PebbleChar.js)와 동일한 원리 —
    '\\n'으로 먼저 문단을 나누고, 각 문단 안에서는 단어(공백 기준) 단위로 폭을
    측정해 max_width_px를 넘기면 다음 줄로 넘긴다."""
    lines = []
    for paragraph in text.split('\n'):
        if len(paragraph) == 0:
            lines.append('')
            continue
        words = paragraph.split(' ')
        current_line = ''
        for word in words:
            test_line = word if len(current_line) == 0 else current_line + ' ' + word
            if measure_text_width(test_line, font) > max_width_px and len(current_line) > 0:
                lines.append(current_line)
                current_line = word
            else:
                current_line = test_line
        lines.append(current_line)
    return lines


def build_partial_strings(text, step):
    """자모 분해 없이, 완성된 문자 단위로 step개씩 늘려가는 부분 문자열 목록을 만든다.
    예: "오늘은"(step=1) → ["오", "오늘", "오늘은"]. 마지막 항목은 항상 전체 텍스트."""
    partials = []
    i = 0
    n = len(text)
    while i < n:
        i = min(i + step, n)
        partials.append(text[:i])
    return partials


def hex_to_rgba(hex_color):
    hex_color = hex_color.lstrip('#')
    r, g, b = (int(hex_color[i:i + 2], 16) for i in (0, 2, 4))
    return (r, g, b, 255)


def render_frame(text, font, canvas_size, text_color, line_height):
    img = Image.new('RGBA', canvas_size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    lines = wrap_text_lines(text, font, canvas_size[0])
    y = 0
    for line in lines:
        draw.text((0, y), line, font=font, fill=text_color)
        y += line_height
    return img


def process_item(item):
    item_id = item['id']
    text = item['text']
    font_path = item['fontPath']
    font_size = item['fontSize']
    text_color = hex_to_rgba(item.get('textColor', '#000000'))
    max_width_px = item['maxWidthPx']
    output_dir = item.get('outputDir', 'image')
    output_prefix = item['outputPrefix']
    step = item.get('step', 1)

    font = ImageFont.truetype(font_path, font_size)
    line_height = int(font_size * 1.3)

    # 💡 캔버스 크기는 "완성된 전체 텍스트"를 기준으로 미리 계산해 모든 프레임에 고정
    # 적용한다 — 프레임마다 크기가 다르면 Flipbook 재생 시 이미지가 흔들리거나 깨진다.
    full_lines = wrap_text_lines(text, font, max_width_px)
    canvas_w = max_width_px
    canvas_h = max(line_height, len(full_lines) * line_height)
    canvas_size = (canvas_w, canvas_h)

    os.makedirs(output_dir, exist_ok=True)

    frame_paths = []
    for idx, partial in enumerate(build_partial_strings(text, step), start=1):
        frame_img = render_frame(partial, font, canvas_size, text_color, line_height)
        filename = f"{output_prefix}_{idx:04d}.png"
        filepath = os.path.join(output_dir, filename)
        frame_img.save(filepath)
        frame_paths.append(filepath.replace(os.sep, '/'))  # flipbook.json은 '/' 경로를 씀

    print(f"[{item_id}] {len(frame_paths)}개 프레임 생성 완료 → "
          f"{output_dir}/{output_prefix}_*.png (캔버스 {canvas_w}x{canvas_h})")

    return {
        "postId": item_id,
        "workNumber": item_id,
        "category": item.get('category', 'story'),
        "order": item.get('order', 1),
        "type": "flipbook",
        "srcPathDark": None,
        "framesDark": None,
        "showInMain": True,
        "mainDisplayScale": item.get('mainDisplayScale', 1.0),
        "caption": {"ko": item.get('caption', ''), "en": ""},
        "detailCaption": {"ko": item.get('detailCaption', ''), "en": ""},
        "link": item.get('link'),
        "tags": item.get('tags', []),
        "frames": frame_paths
    }


def main():
    with open(SOURCE_PATH, 'r', encoding='utf-8') as f:
        source_items = json.load(f)

    results = [process_item(item) for item in source_items]

    with open(OUTPUT_JSON_PATH, 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=2)

    print(f"\n완료 — data/flipbook.json에 그대로 옮겨 붙일 수 있는 스니펫을 "
          f"{OUTPUT_JSON_PATH}에 저장했습니다.")


if __name__ == '__main__':
    main()
