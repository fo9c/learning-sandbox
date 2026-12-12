# 层叠山脊 · 网页接入

## 只需三个运行文件

把 [living-ascii.js](living-ascii.js)、[images/ridges.jpg](images/ridges.jpg) 和 [images/ridges.rgba](images/ridges.rgba) 放在同一静态目录下，保留 `images/` 子目录。脚本已打包 Three.js、字形与着色器，直接复制文件即可。无需把文件内容或 Base64 贴入对话。

以下命令适用于将 `public/` 映射到网站根目录的项目。请在项目根目录运行，若目标目录已有同名文件，请先核对版本。

```sh
(
  set -eu
  base='https://raw.githubusercontent.com/fo9c/learning-sandbox/main/%E4%BD%9C%E5%93%81%E9%9B%86/Living-ASCII-%E7%BD%91%E9%A1%B5%E8%8D%89%E5%9D%A1%E5%8A%A8%E7%94%BB/project'
  dest='public/living-ridges'
  mkdir -p "$dest/images"
  for file in living-ascii.js images/ridges.jpg images/ridges.rgba
  do
    curl -fsSL "$base/$file" -o "$dest/$file"
  done
)
```

## 嵌入已有网页

将脚本作为普通外部脚本加载一次。若站点部署在子路径下，请相应调整脚本地址。下面的示例将动画放在装饰性背景层。

```html
<script defer src="/living-ridges/living-ascii.js"></script>
<living-ascii id="grass-ridges" scene="ridges" resolution="3060" density="1"
  wind="right" light="upper-left" amp="0.6" glare="0" loop="16" fps="24"
  aria-hidden="true" style="display:block;width:100%;aspect-ratio:3060/1312;pointer-events:none">
</living-ascii>
```

- 保留 `scene="ridges"`。不要给组件设置 `src`，否则它会跳过配套贴图。站点需能原样返回 `.rgba` 二进制文件，解码后的响应体为 701440 字节。
- 在外层容器控制宽度，等比缩放。背景区较矮时可底部对齐，裁掉上方多余的天空。保留原始着色，避免文字重绘或整体染色。
- 用组件的 `pause()`、`play()` 对接页面播放控制。系统启用减少动态效果时，组件默认暂停。缺少 WebGL 2 支持时，组件会显示原照片。
- 等待 `ready` 后，调用一次 `document.querySelector('#grass-ridges').readFrame()`。预期 `width × height` 为 3060 × 1312，`cols × rows` 为 612 × 188。整段共 384 帧，目标帧率 24 fps，16 秒循环。

## 单独预览

保留本目录的 [index.html](index.html) 和上述三个文件的相对位置。在本目录运行 `python3 -m http.server 8000 --bind 127.0.0.1`，访问 `http://127.0.0.1:8000/`。按钮可暂停和继续播放。

[返回作品页](../) · [Living ASCII 许可](LICENSE) · [Three.js 许可](THREE-LICENSE)

两份许可适用于相应的代码。照片及其贴图不随代码授予 MIT 许可。
