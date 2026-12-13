# 立誉商学院网站与学院管理演示

面向立誉商学院的网站原型，覆盖公开课程营销、课程报名、学员学习中心、个人中心以及轻量教务后台。当前主版本由 React 页面、Spring Boot 服务和数据库共同运行；另保留一个不连接服务的单文件静态演示版。

> 当前状态：客户浏览与报名、学员课后服务、管理员内容维护已经按身份分开。课程、讲师公开资料、首页展示和三类二维码配置均由数据库驱动；支付、短信、微信登录、文件上传和正式生产安全配置仍不在本阶段范围内。

## 仓库内容

```text
立誉-学院软件/
├─ liyu-academy-demo/          React + Vite 前端应用
├─ liyu-academy-backend/       Spring Boot 业务接口与数据库迁移
├─ ARCHITECTURE.md             模块边界、调用方向与扩展约束
├─ LOCAL_DEVELOPMENT.md        Windows/macOS/Linux 本地运行方法
├─ compose.yaml                后端与 MySQL 跨平台运行配置
├─ 立誉商学院网站项目方案.docx  项目方案交付文档
├─ build_project_proposal.py   方案文档生成脚本
├─ doc-render-web-wps/         WPS/Web 渲染验收输出
├─ docx-render/                文档渲染与 PDF 验收输出
└─ reference/                  品牌与页面参考资料
```

## 当前可交互范围

完整启动方式见 [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md)，项目分层规则见 [ARCHITECTURE.md](ARCHITECTURE.md)。

演示站采用标准桌面网站信息架构，包含：

- 学院首页、课程中心和课程详情从数据库读取
- 报名表单写入学员、订单和报名记录
- 学员登录后读取个人资料、已报名课程、进度和订单
- 企业顾问咨询、课程报名、学员服务使用三套独立二维码配置
- 讲师库仅保存课程页需要的公开资料，课程编辑可直接选择并绑定
- 管理员登录后读取经营概览、课程和学员；课程、讲师、首页展示与联系配置可写回数据库

## 数据与安全边界

- 当前数据库中的业务数据均为原型数据，不应直接用于生产经营。
- 真实手机号、客户资料、订单和凭据不得提交到仓库。
- 本地原型口令只用于开发；上线前需要替换密码策略、数据库凭据并补充审计、备份、支付和合规检查。

## 后端基础工程

Spring Boot 后端采用模块化单体结构，核心表由 Flyway 管理。本机默认使用持久化 H2 文件数据库，部署方向保留 MySQL 8.4。接口和数据说明见 [liyu-academy-backend/README.md](liyu-academy-backend/README.md)。

## Repository

本仓库为私有项目，用于项目设计、演示、评审与后续交付开发。
