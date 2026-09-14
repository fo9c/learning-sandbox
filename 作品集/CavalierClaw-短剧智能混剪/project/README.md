# CavalierClaw 可运行源码

这是作品集中的脱敏源码版本。它保留真实模板编辑、素材装配、Qwen 多高光识别、FFmpeg 合成、计划任务、运行记录和质检代码，并附带固定演示素材。

## 环境要求

- Node.js 22.5 或更高版本
- Python 3.10 或更高版本
- FFmpeg 与 FFprobe
- 可选：Pillow 或 ImageMagick，用于渲染中文静态文案

项目没有 npm 第三方依赖，不需要执行 `npm install`。

## 启动

macOS：

```bash
chmod +x Start-CavalierClaw.command
./Start-CavalierClaw.command
```

Windows / Linux：

```bash
npm start
```

浏览器打开：<http://127.0.0.1:3210/#home>

首次启动会自动在本目录的 `data/` 下创建 SQLite 数据库、日志、输出和临时目录。所有这些运行数据都已被 `.gitignore` 排除。

## 直接验证固定素材混剪

项目内置以下固定演示素材：

```text
data/remix/inputs/real/demo-drama.mp4
data/remix/backgrounds/real/demo-background-01.mp4
data/remix/backgrounds/real/demo-background-02.mp4
data/remix/backgrounds/real/*.mp4
data/remix/overlays/stickers/*.gif
data/remix/music/real/demo-music*.m4a
data/remix/music/real/bgm_f7e0167.m4a
data/remix/templates/*.json
data/remix/reference/111.mp4
```

其中 `reference/111.mp4` 是成片效果参考，不参与素材库随机抽取；实际装配素材位于 `backgrounds/real/`、`overlays/stickers/` 和 `music/real/`。

启动后进入主页：

1. 在“布局模板设计”选择模板并查看 9:16 画布。
2. 在“选择模板并组装素材”固定背景、音乐和贴纸。
3. 如需在线语义高光，在“设置”中添加 Qwen 的 OpenAI 兼容接口与自己的 API Key。
4. 识别多个高光后进入“批量组装与质检”，每个片段会分别输出 MP4。

Qwen 推荐配置：

```text
Base URL: https://dashscope.aliyuncs.com/compatible-mode/v1
模型名称: qwen3.5-flash
```

也可以使用阿里云百炼导出的键值型 CSV：

```bash
npm run model:import-qwen -- "/path/to/业务空间-apiKey.csv" qwen3.5-flash
```

API Key 只写入本地加密文件，不应提交到 GitHub。

## 测试

```bash
npm run check
```

该命令执行 Node 语法检查以及数据目录隔离、路径安全和 SQLite 初始化测试。

## 仓库版与本地便携版的区别

| 项目 | 作品集仓库版 | 本地便携版 |
| --- | --- | --- |
| 产品源码 | 完整 | 完整 |
| 固定演示素材、展示素材、成片样片和布局模板 | 包含 | 包含 |
| 本地数据库、密钥、日志、整批历史成片 | 不包含 | 保存在本地目录 |
| Windows Node/Python/FFmpeg/浏览器运行时 | 不包含，使用系统环境 | 本地便携包中可集成 |
| 用户真实原片 | 不包含 | 用户自行放入 |

这种拆分保证 GitHub 版本可以审阅和真实运行，同时不会公开密钥、私人素材或数百 MB 的运行记录。

返回 [作品说明](../README.md)。
