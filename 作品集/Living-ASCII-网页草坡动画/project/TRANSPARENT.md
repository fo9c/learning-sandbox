# 给网页 Agent · 四幕草坡仅天空透明版

只替换现有草坡。保留布局、卡片、默认场景、四个按钮和调节功能。用文件下载工具保存资源，无需把 JS 或二进制内容贴进对话。

## 1. 安装已确认的 13 个文件

旧透明版使用相同的组件名和脚本名。请完整下载新版，使用新目录避开缓存。以下命令在网站项目根目录执行。若文档链接指定了提交，可先将 `REV` 设为该提交的完整 SHA。按框架调整静态目录和访问前缀。

```sh
(
  set -eu
  ref="${REV:-main}"
  base="https://raw.githubusercontent.com/fo9c/learning-sandbox/$ref/%E4%BD%9C%E5%93%81%E9%9B%86/Living-ASCII-%E7%BD%91%E9%A1%B5%E8%8D%89%E5%9D%A1%E5%8A%A8%E7%94%BB/project"
  dest='public/living-ridges/sky-2e7e512b'
  mkdir -p "$dest/images"
  cd "$dest"
  fetch_asset() {
    curl -fsSL --retry 2 "$base/$1?v=2e7e512b" -o "$1"
  }
  fetch_asset SHA256SUMS
  fetch_asset living-ascii-alpha.js
  for scene in hills valley ridges basin
  do
    fetch_asset "images/$scene.jpg"
    fetch_asset "images/$scene.rgba"
    fetch_asset "images/$scene-alpha.png"
  done
  grep -q '^2e7e512bd5eece25f35d5b01c0b8507d486255afa8257ad10fe790e9497101de  living-ascii-alpha.js$' SHA256SUMS
  if command -v sha256sum >/dev/null; then
    sha256sum -c SHA256SUMS
  else
    shasum -a 256 -c SHA256SUMS
  fi
)
```

[校验清单](SHA256SUMS)中 13 项应全部通过。移除旧播放器的加载代码，包括打包入口里的旧 import。新脚本只加载一次。旧脚本先注册同名组件时，浏览器仍会运行旧版。完成替换后整页刷新。

## 2. 沿用现有页面和控件

用普通外部脚本加载，保持 `images/` 与脚本相邻。保留网站现有组件 ID 和定位。示例显示第三幕，实际首幕跟随原先的选中项。

```html
<script defer src="/living-ridges/sky-2e7e512b/living-ascii-alpha.js"></script>
<living-ascii-alpha id="grass-ridges" scene="ridges" resolution="3060" density="1"
  wind="right" light="upper-left" amp="0.6" glare="0" loop="16" fps="24"
  aria-hidden="true" style="display:block;width:100%;aspect-ratio:3060/1312;pointer-events:none">
</living-ascii-alpha>
```

一个实例只切换 `scene`。按钮顺序和场景值如下。

| 01 逆光草坡 | 02 风吹草谷 | 03 层叠山脊 | 04 深谷微光 |
| --- | --- | --- | --- |
| [hills](images/hills-alpha.png) | [valley](images/valley-alpha.png) | [ridges](images/ridges-alpha.png) | [basin](images/basin-alpha.png) |

- 草坡与控件保持原有层级。仅移除草坡层原有的黑底、山形 `clip-path`、遮罩、去黑滤镜和额外草丝。页面卡片、阴影和其他背景保持原样。
- 直接显示组件，不要另画草叶、重绘字符、转成视频或复制预览页的控件。保持画面比例，避免父容器截断山脊。透明 PNG 只用于动画不可用时的回退。
- 用 `play()` 和 `pause()` 对接播放控制。系统启用减少动态效果时播放器默认暂停。

## 3. 验收

刷新后依次切换 01 → 02 → 03 → 04 → 01。每幕等到 `ready`，检查 `info.scene`、`info.alpha === true`、3060 × 1312、24 fps、16 秒循环。确认没有触发 `fallback`，且仍能使用原有控件。

在白底与深色卡片前检查第三幕两侧。天空要透出网页，山脊只保留原有字符，坡内暗部不漏底。请返回四幕截图和第三幕边缘特写。

[本地预览说明](README.md) · [四幕参考图](../)
