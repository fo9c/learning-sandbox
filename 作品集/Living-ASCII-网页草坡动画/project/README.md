# 风过山脊 · 四幕网页接入

**需要将草坡放在网页卡片或可变背景前面，请看[动态透明版接入说明](TRANSPARENT.md)。** [透明预览页](transparent.html)支持换底色和导出透明 PNG。

## 黑底原版

四幕共用一个 [living-ascii.js](living-ascii.js) 播放器，按当前场景加载对应照片和方向贴图。部署时保留下表全部八个素材文件和脚本旁边的 `images/` 目录。无需把代码或二进制内容贴入对话。

| 现有按钮 | 场景 | `scene` | 照片 | 方向贴图 |
| --- | --- | --- | --- | --- |
| 01 Backlit Hills | 逆光草坡 | `hills` | [hills.jpg](images/hills.jpg) | [hills.rgba](images/hills.rgba) |
| 02 Wind Valley | 风吹草谷 | `valley` | [valley.jpg](images/valley.jpg) | [valley.rgba](images/valley.rgba) |
| 03 Layered Ridges | 层叠山脊 | `ridges` | [ridges.jpg](images/ridges.jpg) | [ridges.rgba](images/ridges.rgba) |
| 04 Basin Glow | 深谷微光 | `basin` | [basin.jpg](images/basin.jpg) | [basin.rgba](images/basin.rgba) |

## 1. 下载全部九个运行文件

以下命令沿用第三幕的 `public/living-ridges/` 路径。请在项目根目录运行。若同名文件经过本地修改，先核对差异。若已有相同的第三幕组件，可只补齐另外六个素材文件。

```sh
(
  set -eu
  base='https://raw.githubusercontent.com/fo9c/learning-sandbox/main/%E4%BD%9C%E5%93%81%E9%9B%86/Living-ASCII-%E7%BD%91%E9%A1%B5%E8%8D%89%E5%9D%A1%E5%8A%A8%E7%94%BB/project'
  dest='public/living-ridges'
  mkdir -p "$dest/images"
  curl -fsSL "$base/living-ascii.js" -o "$dest/living-ascii.js"
  for scene in hills valley ridges basin
  do
    for ext in jpg rgba
    do
      file="images/$scene.$ext"
      curl -fsSL "$base/$file" -o "$dest/$file"
    done
  done
)
```

## 2. 复用同一个播放器

把以下标签放进现有背景层。按项目的静态资源路径调整脚本地址。使用普通外部脚本，只加载一次。示例默认打开第三幕，接入时让初始 `scene` 与网站原有选中项一致。

```html
<script defer src="/living-ridges/living-ascii.js"></script>
<living-ascii id="grass-ridges" scene="ridges" resolution="3060" density="1"
  wind="right" light="upper-left" amp="0.6" glare="0" loop="16" fps="24"
  aria-hidden="true" style="display:block;width:100%;aspect-ratio:3060/1312;pointer-events:none">
</living-ascii>
```

把切换逻辑接到原有的四个按钮。下例使用从 0 开始的按钮索引。框架项目也可以直接把 `scene` 属性绑定到当前选项。

```js
const scenes = ['hills', 'valley', 'ridges', 'basin']
function selectGrassScene(index) {
  const grass = document.getElementById('grass-ridges')
  if (grass && scenes[index]) grass.setAttribute('scene', scenes[index])
}
```

- 让组件自己绘制。不要给组件设置 `src`，它会绕过预设贴图。不要使用 `toText()` 重绘、叠加单色滤镜或把动画转成视频。
- 用外层容器控制宽度，保持画面比例。背景较矮时可底部对齐，裁去上方多余的天空。保持内部画布精度。
- 用组件的 `pause()`、`play()` 对接播放控制。系统启用减少动态效果时默认暂停。缺少 WebGL 2 支持时组件会显示照片并触发 `fallback`。

## 3. 验收

依次切换 01 → 02 → 03 → 04 → 01。每次等待 `ready`，确认选中项、`scene`、当前画面与[四张参考静帧](../)相符。检查同名 JPG 和 RGBA 均请求成功，每份 RGBA 解码后的响应体应为 701440 字节。

在控制台调用一次 `document.querySelector('#grass-ridges').readFrame()`。四幕的 `width × height` 均为 3060 × 1312，`cols × rows` 均为 612 × 188，`glare` 为 0。每幕 384 帧，目标帧率 24 fps，16 秒循环。

## 单独预览

在包含 [index.html](index.html) 和上述九个文件的 `project/` 目录中运行 `python3 -m http.server 8000 --bind 127.0.0.1`，访问 `http://127.0.0.1:8000/`。可用 `?scene=hills` 等参数指定首幕。预览页的切换栏仅用于演示，接入网站时沿用原有控件。

[返回作品页](../) · [Living ASCII 许可](LICENSE) · [Three.js 许可](THREE-LICENSE)

两份许可适用于相应的代码。照片及其贴图不随代码授予 MIT 许可。
