# 自动混剪素材区

- `inputs/`：待处理的 1–2 分钟短剧视频。
- `backgrounds/`：底层背景视频；系统按 SHA-256 和冷却期避免重复。
- `overlays/`：PNG/JPG 前景或顶层装饰素材。
- `music/`：MP3/WAV/M4A 背景音乐。
- `templates/`：程序化混剪模板 JSON。
- `reference/`：只用于对照成片效果的样片，不参与随机装配。
- `outputs/`：最终 MP4 和可复现的渲染清单。
- `analyses/`：多高光时间配置 `highlight-index.json`（运行后生成）。
- `assemblies/`：模板与素材的固定装配单（运行后生成）。

## 公开仓库固定素材映射

- `inputs/real/demo-drama.mp4`：程序生成的演示原片。
- `backgrounds/real/demo-background-01.mp4`、`demo-background-02.mp4`：程序生成的固定背景。
- `backgrounds/real/` 下另外六条哈希命名 MP4：实际背景素材，可由装配流程随机选择。
- `overlays/stickers/`：六个透明动态 GIF 贴纸。
- `music/real/demo-music.m4a`、`demo-music-02.m4a`：程序生成的演示音乐。
- `music/real/bgm_f7e0167.m4a`：实际背景音乐素材。
- `templates/drama-dedup-v1.json`：1080×1920 可视化短剧去重模板。
- `reference/111.mp4`：成片构图与分层效果参考样片。

用户自己的原片、背景和音乐应分别放入 `inputs/real/`、`backgrounds/real/` 和 `music/real/`。除上述明确列出的公开展示文件外，这些目录以及输出、分析和装配记录都不会提交到 GitHub。

`短剧去重模板` 会自动在未剪辑原片中找到连续高光时间窗。原片自带字幕保留在视频画面中，系统不提取、不识别、不生成字幕；只负责裁剪、缩放原片，并叠加独立的静态文案。默认主画面是 918×1632，位于 `x=81, y=144`。背景和贴纸严格去重，BGM 可重复。

产品主页会直接读取这些目录，并在素材库中显示预览。导入外部素材时，文件会复制到当前项目的 `data/remix` 内部，保持目录级数据隔离。

批量数量为 N 时，每一类非空素材目录至少需要 N 个冷却期外的不同素材。否则严格不重复模式会停止任务并说明缺少哪类素材。

每条成片会记录主视频高光时间段、随机种子、模板、所有素材路径和 SHA-256，可用同一份 manifest 审核成片来源。

如需重新生成不含业务内容的测试素材：

```bash
python3 python/remix_agent.py demo --root data/remix
```
