// 探索场景（P28.2 横版卷轴）专用素材表，手写，**不要**并进 ../manifest.js
// （那份是 scripts/import-anims.py 自动生成的，重跑会覆盖）。
//
// 素材源在 素材/10-原始、素材/20-中间、素材/30-加工源（gitignore），这里放的是复制进来的发布用副本：
//   far.png           长岭乡远景 4066×1152（源图 4096，左边缘 30 列是纯白杂边，已裁掉；
//                     裁完首尾色差 2.7，可正常拼接，不需要镜像）
//   near.png          长岭乡近景 2048×1152 RGBA（底部 15% 有内容，首尾基本相接）
//   walk-alpha.webm    桂冈步行：素材/20-中间/桂冈走路抠图.mp4（1920×1080 黑底 30fps 152 帧）取 0..59 帧
//                     （60 帧 = 2.0s，第 59 帧与第 0 帧姿态重合，无缝循环）→ 2026-12-26 重做透明通道：
//                     max(R,G,B)≥3 取前景、只留面积≥120 的连通块（含抬起的后腿独立块）、补洞、外扩 2px
//                     找回黑描边 → 预乘 INTER_AREA 缩到 640×360 → VP9 yuva420p crf30，30fps，~250KB。
//                     脚本 素材/20-中间/探索皮肤/rebuild.py。⚠ 旧版是黑底 colorkey(0.02:0.01)：背景残留
//                     alpha=1、深色衣袍/裤靴被当成近黑抠成半透明（透出卷轴），2026-12-26 已废掉 colorkey 路线。
//   ride-pig.webm     桂冈骑黑猪「悟能」：素材/10-原始/骑黑猪悟能.mp4（即梦生成 640×640 无 alpha，
//                     纯黑底 + 左上「AI生成」/右下「即梦」水印，正片 0~5.0s，之后是片尾 logo）
//                     → 取 0..80 帧（81 帧 @24fps = 3.375s，第 80 帧回第 0 帧帧差≈相邻中位，无缝循环）
//                     → 涂黑两处水印（猪不会游到水印区）→ 2026-12-26 重做透明通道：max(R,G,B)≥3 取前景、
//                     只留主连通块（面积≥500；2~3 值 8×8 压缩噪块与零散噪点丢掉）、补洞、外扩 1px 找回描边
//                     → 0.63 倍预乘仿射（x_out=0.63x+119.5、y_out=0.63y−23.75，人物大小与蹄底基线和旧版一致）
//                     贴 640×360 → VP9 yuva420p crf30，24fps，~320KB。脚本同上。
//                     ⚠ 旧版「Y≤2 从猪腹种子连通生长」会漏掉前蹄（蹄底与腿之间有 1~2 行近黑描边，蹄子被拆成
//                     不连通块，约每 10 帧整块消失）——2026-12-26 改成「主连通块 + 补洞 + 外扩」后逐帧核对无丢失。
//   ride-pig-poster.webp  上面第 0 帧直通 RGBA 的无损透明海报（640×360）
//
//   ride-shield.webm   桂冈御盾飞行（金丹浮空皮肤）：素材/10-原始/桂冈御盾飞行.mp4（即梦生成 640×640 纯绿幕，
//                     24fps 225 帧；0~120 为绿幕正片，121 起是即梦片尾 logo/转场）。处理脚本
//                     素材/20-中间/御盾飞行/process.py：
//                     → 裁左右黑边（x 28..611，左上「AI生成」徽标随黑边一起裁掉）→ 右下角即梦水印（x540..，y554..）
//                       涂回底色 → 线性 alpha 解混抠绿幕（底色实测 (0,197,8)、绿度 177~194；边缘带 10..172 → alpha）+
//                       去绿溢 → 画面四周 4/12px 压缩噪点清零
//                     → 取 35..94 帧做 60 帧循环（2.5s）：源片没有原生循环（首尾差 2.2~3.5），头 K=8 帧与 95..102 帧
//                       （下一轮的自然延续，预乘空间）交叉淡化，接缝差 0.18 < 相邻帧中位 0.50
//                     → 联合外接框 562×566 等比缩到高 313（与 walk 309 / ride-pig 313 同高），底边落 y=336（与骑猪同基线），
//                       横向居中（311×313 @ 164,24）→ VP9 yuva420p crf30，24fps，60 帧，~170KB
//   ride-shield-poster.webp  首帧直通 RGBA 无损海报（640×360）
//   ⚠ 浮空的上下起伏 / 前后微摆交给程序（ExploreScene 的 float CSS 动画），视频只负责原地衣摆发丝气浪。
//
// ⚠ 黑底素材抠像注意（2026-12-25 骑猪踩过，2026-12-26 定稿）：ffmpeg 取灰度是全范围（灰底=0，不是 yuv 的 16），
//     阈值抄成 18 会把黑猪的蹄/腿根/鬃毛尖一起当背景吞掉（那几帧猪脚直接消失）。**2026-12-26 起改用
//     「max(R,G,B)≥3 取前景 + 只留面积达标的连通块 + 补洞 + 外扩 1~2px 找回描边」**（见 rebuild.py），
//     既不吃暗部衣服（walk 旧版 colorkey 把深色袍子抠半透），也不会把蹄子拆成不连通块丢掉（pig 旧版漏蹄）。
//     **下次生成动画一律要纯绿幕底（#00FF00），不要黑底。**
//
// ⚠ 2026-10-22 两条踩过的坑，别走回头路：
// 1. 「最终人物_完美透明.webm」不能用：容器写着 alpha_mode:1，但 alpha 面实际是空的，
//    浏览器里整个视频全透明（不是黑底）。
// 2. 黑底视频 + `mix-blend-mode: screen` 也不行：Chrome 把 <video> 提升成独立合成层，
//    混合模式不生效，只会留下一个黑方块。**所以人物必须走真 alpha 的 webm。**
// 3. colorkey 的相似度别开大：0.12 / 0.04 都会把人物的深色衣服/头发一起抠掉（人物能透出背景），
//    0.02:0.01 也只是「不像黑底裤子那么透」，**照样把深色衣袍抠成半透明**（walk-alpha 2026-12-26 重做前
//    身体 14% 像素 alpha 只有 115~212，用户看到「身上有透明」）。黑底素材别再走 colorkey —— 走 rebuild.py 的
//    辉度掩码（见上）。

import far from './far.png'
import near from './near.png'
import walkAlpha from './walk-alpha.webm'
import ridePig from './ride-pig.webm'
import ridePigPoster from './ride-pig-poster.webp'
import rideShield from './ride-shield.webm'
import rideShieldPoster from './ride-shield-poster.webp'

/** 图层宽高比，算循环时长用（宽 / 高） */
export const FAR_RATIO = 4066 / 1152
export const NEAR_RATIO = 2048 / 1152

/**
 * 人物皮肤（按境界切换；同一画布 640×360，人物与坐骑像素级同高）。
 * 显示高度 / 落点 / 卷轴速度由探索页按皮肤各自调定（#50，`SCENE_BASE_BY_SKIN`：walk 94 / pig 104 / float 78）。
 *   walk 练气：桂冈步行
 *   pig  筑基：桂冈骑黑猪「悟能」
 *   float 金丹：桂冈御盾飞行（原地循环；上下浮动 / 前后微摆由 ExploreScene 程序动画叠）
 */
export const HERO_SKINS = {
  walk: { src: walkAlpha, poster: undefined },
  pig: { src: ridePig, poster: ridePigPoster },
  float: { src: rideShield, poster: rideShieldPoster }
}

export default { far, near, walkAlpha, ridePig, ridePigPoster, rideShield, rideShieldPoster, HERO_SKINS }
