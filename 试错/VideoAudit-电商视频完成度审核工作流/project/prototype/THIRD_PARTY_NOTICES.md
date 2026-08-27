# 第三方组件声明

本便携包用于“审核助手”面试演示，内含下列运行组件。各组件版权与许可归原作者所有。

| 组件 | 版本/形态 | 用途 | 许可线索 |
|---|---|---|---|
| CPython | 3.12.13 Windows x64 | 本地服务与审核流程 | 包内 `runtime/LICENSE.txt` |
| FFmpeg | 7.1 static essentials build | 视频探测、抽帧、音频指标 | FFmpeg GPL/LGPL，详见 <https://ffmpeg.org/legal.html> |
| Pillow | 12.2.0 | 图片读取、缩放、证据图 | HPND |
| NumPy | 2.3.5 | 图像数组与相似度计算 | BSD-3-Clause |
| python-docx | 1.2.0 | 读取 DOCX 商品资料 | MIT |
| lxml | 6.0.2 | DOCX/XML 解析依赖 | BSD-3-Clause |
| pypdf | 6.10.0 | 读取 PDF 商品资料 | BSD-3-Clause |
| typing_extensions | 4.16.0 | 类型兼容依赖 | PSF-2.0 |
| Mozilla CA bundle | pip vendored snapshot | DeepSeek HTTPS 证书验证 | MPL-2.0 |

本项目静态页面不依赖 CDN；除用户主动提交的商品与规则文字会发送至 DeepSeek API 外，视频、关键帧、OCR 与音频分析均留在本机。

