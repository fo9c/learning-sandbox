# 风过山脊 · 四幕动态透明版

只替换现有网页的草坡前景。保留原来的卡片、布局、默认场景、场景切换和调节控件。无需把脚本或图片读进对话。

## 1. 下载到网站静态目录

在项目根目录执行。若旧版的 4 对 JPG 和 RGBA 与本仓库相同，可复用，只新增 JS 和 4 张透明 PNG。同名文件如有定制请先核对。按框架实际静态目录调整 `dest`。

```sh
(
  set -eu
  base='https://raw.githubusercontent.com/fo9c/learning-sandbox/main/%E4%BD%9C%E5%93%81%E9%9B%86/Living-ASCII-%E7%BD%91%E9%A1%B5%E8%8D%89%E5%9D%A1%E5%8A%A8%E7%94%BB/project'
  dest='public/living-ridges'
  mkdir -p "$dest/images"
  curl -fsSL --retry 2 "$base/living-ascii-alpha.js" -o "$dest/living-ascii-alpha.js"
  for scene in hills valley ridges basin
  do
    for name in "$scene.jpg" "$scene.rgba" "$scene-alpha.png"
    do
      curl -fsSL --retry 2 "$base/images/$name" -o "$dest/images/$name"
    done
  done
)
```

## 2. 替换原组件

以普通外部脚本加载一次，保持脚本和 `images/` 相邻。把原 `<living-ascii>` 换成下方元素并更新对应的选择器。保留原来的 ID 和定位。四幕共用一个实例，切换时只更新 `scene`。

```html
<script defer src="/living-ridges/living-ascii-alpha.js"></script>
<living-ascii-alpha id="grass-ridges" scene="ridges" resolution="3060" density="1"
  wind="right" light="upper-left" amp="0.6" glare="0" loop="16" fps="24"
  aria-hidden="true" style="display:block;width:100%;aspect-ratio:3060/1312;pointer-events:none">
</living-ascii-alpha>
```

| 01 逆光草坡 | 02 风吹草谷 | 03 层叠山脊 | 04 深谷微光 |
| --- | --- | --- | --- |
| [hills](images/hills-alpha.png) | [valley](images/valley-alpha.png) | [ridges](images/ridges-alpha.png) | [basin](images/basin-alpha.png) |

- 保持草坡在内容前方、控件下方，底部对齐。检查草坡和父层，移除旧的山形 `clip-path`、`mask-image`、去黑滤镜、黑色垫底和重复画布。保留网页本身的卡片与阴影。不要把草尖裁进固定轮廓。
- 直接显示组件，让透明天空透出后方内容。无需 `src`、字符重绘、混合模式或视频。保留原图比例和内部像素精度。不要把预览页控件和底色复制到网站。
- WebGL 2 绘制每一帧的透明度。原照片没有透明通道，边缘草尖按坡形和邻近草色重建。草坡内部保留暗纹。`*-alpha.png` 只在动画不可用时作为透明静帧。系统偏好减少动态效果时默认暂停，可用 `play()` 和 `pause()` 控制。

## 3. 在实际网页验收

依次切换 01 → 02 → 03 → 04 → 01。等待每幕 `ready`，检查组件 `info.alpha === true`、3060 × 1312、24 fps、16 秒循环。将第三幕叠在白底、深色和卡片上，检查两侧草尖随风伸出和收回，天空透出真实背景，坡内不漏底。确认调节控件可用。若触发 `fallback`，检查 WebGL 2 支持和图片、贴图请求。

如需对照，在本目录运行 `python3 -m http.server 8000 --bind 127.0.0.1`，打开 `http://127.0.0.1:8000/transparent.html#scene=ridges&bg=panel`。

[透明预览页源码](transparent.html) · [原版说明](README.md) · [作品页](../) · [Living ASCII 许可](LICENSE) · [Three.js 许可](THREE-LICENSE)

代码许可不涵盖照片、贴图及渲染静帧。
