# 立誉商学院工程归档

[失败复盘](../README.md) · [试错索引](../../README.md) · [仓库首页](../../../README.md)

此处保留 2026-10-01 的网站工程快照，供复查课程发布、班次展示与报名逻辑。项目已停止推进。复盘和这份导航放在快照外，原始说明、程序、素材与配置保持原样。

## 从哪里开始读

| 目的 | 入口 |
| --- | --- |
| 了解当时的设计 | [工程目录](liyu-academy-website/) · [原始 README](liyu-academy-website/README.md) · [项目结构](liyu-academy-website/PROJECT-STRUCTURE.md) · [系统架构](liyu-academy-website/ARCHITECTURE.md) |
| 追查预览和报名差异 | [数据联动审计](liyu-academy-website/PROJECT_DATA_AUDIT.md) · [页面逻辑](liyu-academy-website/liyu-academy-demo/src/App.jsx) · [接口约定](liyu-academy-website/liyu-academy-backend/API_CONTRACT.md) |
| 查看原型外观 | [首页截图](liyu-academy-website/docs/images/home-preview.png) · [功能截图](liyu-academy-website/liyu-academy-demo/screenshots/) · [单文件离线演示](liyu-academy-website/liyu-academy-demo/portable/立誉商学院静态演示.html) |
| 查阅本地运行条件 | [开发说明](liyu-academy-website/LOCAL_DEVELOPMENT.md) · [React 前端](liyu-academy-website/liyu-academy-demo/README.md) · [Spring Boot 后端](liyu-academy-website/liyu-academy-backend/README.md) |
| 查看环境与存储 | [Compose](liyu-academy-website/compose.yaml) · [环境变量模板](liyu-academy-website/.env.example) · [后端配置](liyu-academy-website/liyu-academy-backend/src/main/resources/application.yml) · [数据库迁移](liyu-academy-website/liyu-academy-backend/src/main/resources/db/migration/) |

## 三种运行方式的差别

- 下载单文件 HTML 后在本地打开即可查看**离线演示**。它使用内置样例，无法核验后端写入。
- **本地联调**时，Vite 把 `/api` 转给 Spring Boot。按原说明从后端目录启动时，默认使用 `data/liyu_academy.mv.db`。新环境会从迁移脚本创建表和样例，无法还原原电脑上的业务记录。
- **Docker Compose** 配置包含后端和 MySQL 8.4，前端需要另外运行。归档保留了配置，没有重新部署或验证 MySQL。

> 原型包含公开可读的演示口令和样例账号。仅在隔离的开发环境中使用，勿直接对公网开放。原说明提到的私有仓库、旧电脑路径、方案文档及验收输出描述的是当时的开发环境。文件范围以此处的工程目录为准。

## 快照校验

| 项目 | 记录 |
| --- | --- |
| 源目录 | `liyu-academy-website/`，取自网站合集的 `main` 分支 |
| 来源提交 | `11ffa87427085a4c5647278e63e43bed8165ba89` |
| 目录 Git tree | `bb871419664838d9f17e34a2b30c585cd1ea21d9` |
| 内容 | 136 个版本控制文件，包括配置模板、SQL、演示素材、测试与原始说明 |
| 不含 | 其他网站、原仓库提交历史、本机数据库、登录会话、运行时上传文件、真实环境变量与本地依赖目录 |

在此 `project/` 目录下运行 `git rev-parse HEAD:./liyu-academy-website`，结果应与表中目录 Git tree 一致。该值同时覆盖相对路径、文件内容和 Git 文件模式。历史测试记录见[原始审计](liyu-academy-website/PROJECT_DATA_AUDIT.md)，本次复查的范围见[失败复盘](../README.md)。
