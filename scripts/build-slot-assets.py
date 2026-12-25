# -*- coding: utf-8 -*-
"""
老虎机（气运轮盘 M0）素材构建 —— 2026-11-28

输入：素材/40-游戏引用/老虎机/（用户给的原始 PNG，白底 / 黑底）
      素材/20-中间/老虎机/（三张抠图件：主框架 / 手柄底座 / 拉杆手柄）
输出：src/assets/slot/
  · frame.webp        主框架（自带透明）
  · lever-base.webp   拉杆底座（自带透明）
  · lever.webp        拉杆手柄（自带透明）
  · band-<tier>.webp  九档底槽 + band-dark.webp（白底抠成透明）
  · icon-<kind>.webp  丹药 / 功法 / 飞剑 / 灵材 / 凡俗（黑底线稿 → 白色 + alpha，供 mask 染色）

另外打印主框架内部 9 个槽位的归一化坐标（0~1），组件里的定位直接抄输出。

用法：python scripts/build-slot-assets.py
⚠ 生成物别手改；素材换了就重跑。
"""

import json
import os

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, '素材', '40-游戏引用', '老虎机')
CUT = os.path.join(ROOT, '素材', '20-中间', '老虎机')
OUT = os.path.join(ROOT, 'src', 'assets', 'slot')

BAND_FILES = {
    'gray': '1阶灰档.png',
    'white': '2阶白档.png',
    'green': '3阶绿档.png',
    'blue': '4阶蓝档.png',
    'purple': '5阶紫档.png',
    'gold': '6阶金档.png',
    'darkgold': '7阶暗金档.png',
    'red': '8阶红档.png',
    'rainbow': '9阶彩档.png',
    'dark': '暗档.png',
}

ICON_FILES = {
    'pill': '丹药图标.png',
    'book': '功法图标.png',
    'sword': '新飞剑图标.png',
    'material': '灵材图标.png',
    'mortal': '凡俗图标.png',
}

os.makedirs(OUT, exist_ok=True)


def trim_alpha(img, pad=4, thresh=8):
    """按 alpha 裁到内容，四周留 pad。thresh 抬高可裁掉抠图残留的淡阴影留白。"""
    alpha = np.array(img.getchannel('A'))
    ys, xs = np.where(alpha > thresh)
    if not len(xs):
        return img
    x0, x1 = max(xs.min() - pad, 0), min(xs.max() + 1 + pad, img.width)
    y0, y1 = max(ys.min() - pad, 0), min(ys.max() + 1 + pad, img.height)
    return img.crop((int(x0), int(y0), int(x1), int(y1)))


def save_webp(img, name, max_w=None, max_h=None, quality=88):
    if max_w and img.width > max_w:
        img = img.resize((max_w, round(img.height * max_w / img.width)), Image.LANCZOS)
    if max_h and img.height > max_h:
        img = img.resize((round(img.width * max_h / img.height), max_h), Image.LANCZOS)
    path = os.path.join(OUT, name)
    img.save(path, 'WEBP', quality=quality, method=6)
    print(f'  {name}: {img.width}x{img.height}  {os.path.getsize(path) / 1024:.0f}KB')


def key_white_background(img, tol=60):
    """
    白底抠成透明：从四角泛洪，只吃掉**与外部连通**的近白区域。
    比「全图按白色阈值」安全 —— 2 阶白档的内部也是浅色，不能被掏空。
    """
    rgb = img.convert('RGB')
    marker = (255, 0, 255)
    for xy in ((0, 0), (rgb.width - 1, 0), (0, rgb.height - 1), (rgb.width - 1, rgb.height - 1)):
        if rgb.getpixel(xy) != marker:
            ImageDraw.floodfill(rgb, xy, marker, thresh=tol)
    arr = np.array(rgb)
    bg = (arr[:, :, 0] == 255) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 255)
    rgba = np.dstack([np.array(img.convert('RGB')), np.where(bg, 0, 255).astype(np.uint8)])
    out = Image.fromarray(rgba, 'RGBA')
    # 泛洪边缘会留一圈白毛边：把紧贴透明区的像素按到半透明（只做 1 px，够用）
    a = np.array(out.getchannel('A'))
    shrunk = np.array(out.getchannel('A'))
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        shifted = np.roll(shrunk, (dy, dx), axis=(0, 1))
        a = np.minimum(a, np.where(shifted < 8, 128, a))
    out.putalpha(Image.fromarray(a))
    return out


def build_frame():
    src = Image.open(os.path.join(CUT, '老虎机主框架抠图.png')).convert('RGBA')
    # 显示宽度 440px，2 倍屏 880 足够；再大只是白烧流量
    save_webp(src, 'frame.webp', max_w=880, quality=88)
    # ---- 量 9 个槽位：亮且低饱和 = 宣纸内芯；金色描边饱和度高，会被排除 ----
    arr = np.array(src.convert('RGB')).astype(int)
    alpha = np.array(src.getchannel('A'))
    mx, mn = arr.max(2), arr.min(2)
    # 只看不透明像素：透明区的 RGB 是垃圾值（常为白），会把槽位撑到全宽
    paper = (mn > 165) & ((mx - mn) < 45) & (alpha > 200)
    x0, x1 = int(src.width * 0.12), int(src.width * 0.88)
    row_hits = paper[:, x0:x1].sum(1)
    # 覆盖率阈值放低：云纹压深时纸面仍算数，否则每一行都被云纹啃出内缩
    runs, start = [], None
    for y, hit in enumerate(row_hits):
        on = hit > (x1 - x0) * 0.15
        if on and start is None:
            start = y
        elif not on and start is not None:
            if y - start > 30:
                runs.append((start, y))
            start = None
    if start is not None and src.height - start > 30:
        runs.append((start, src.height))
    rects = []
    for y0, y1 in runs:
        # 槽位左右边界在九行上完全一致（同一块模板），x/w 取定值，比逐行量稳
        rects.append({
            'x': 0.175,
            'y': round(float(y0) / src.height, 4),
            'w': 0.66,
            'h': round(float(y1 - y0) / src.height, 4),
        })
    print('\n主框架槽位（归一化，共 %d 个）:' % len(rects))
    print(json.dumps(rects, ensure_ascii=False))
    # 调试叠加图：核对槽位框（不进 src/assets，免得被打包收集）
    dbg = src.copy()
    draw = ImageDraw.Draw(dbg)
    for rect in rects:
        box = (
            int(rect['x'] * src.width),
            int(rect['y'] * src.height),
            int((rect['x'] + rect['w']) * src.width),
            int((rect['y'] + rect['h']) * src.height),
        )
        draw.rectangle(box, outline=(255, 0, 0, 255), width=3)
    debug_dir = os.path.join(ROOT, '.tmp')
    os.makedirs(debug_dir, exist_ok=True)
    dbg.save(os.path.join(debug_dir, 'slot-frame-slots.png'))
    print('  调试图 → .tmp/slot-frame-slots.png')


def build_parts():
    # 抠图四周有一圈很淡的阴影（alpha 8~120），默认按 8 裁不掉 ⇒
    # 图片盒子会比可见底座大一圈，组件按盒子对齐就会「悬空」。这里按可见不透明度 128 裁紧。
    base = Image.open(os.path.join(CUT, '手柄底座抠图.png')).convert('RGBA')
    save_webp(trim_alpha(base, thresh=128), 'lever-base.webp', max_w=560, quality=88)
    lever = Image.open(os.path.join(CUT, '拉杆手柄抠图.png')).convert('RGBA')
    save_webp(trim_alpha(lever, thresh=128), 'lever.webp', max_h=800, quality=88)


def build_bands():
    for tier, name in BAND_FILES.items():
        img = Image.open(os.path.join(SRC, name))
        cut = key_white_background(img)
        # 单行显示宽 ~290px，2 倍屏 580；1000 留出余量
        save_webp(trim_alpha(cut), f'band-{tier}.webp', max_w=1000, quality=84)


def build_icons():
    for kind, name in ICON_FILES.items():
        img = Image.open(os.path.join(SRC, name)).convert('RGB')
        arr = np.array(img).astype(int)
        alpha = arr.max(2)  # 黑底 = 0，白线 = 255
        # 图标一律白色 + alpha，组件里用 mask 染色（亮暗两套主题都能用）
        rgba = np.dstack([np.full_like(alpha, 255, dtype=np.uint8)] * 3 + [alpha.astype(np.uint8)])
        out = Image.fromarray(rgba, 'RGBA')
        # 图标显示高度 ~30px；飞出动画放大 2.3 倍、2 倍屏 ≈ 140px，256 够
        save_webp(trim_alpha(out, pad=6), f'icon-{kind}.webp', max_w=256, quality=86)


if __name__ == '__main__':
    print('主框架 / 拉杆:')
    build_frame()
    build_parts()
    print('九档底槽:')
    build_bands()
    print('图标:')
    build_icons()
    print('\n完成 →', OUT)
