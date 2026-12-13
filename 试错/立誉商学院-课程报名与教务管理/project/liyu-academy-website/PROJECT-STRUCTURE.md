# 项目结构与文件用途

[返回仓库导航](../README.md) · [项目原有说明](README.md)

从现有立誉商学院工作目录复制最新源码，原目录和原仓库保留。

| 文件或目录 | 用途 |
|---|---|
| README.md | 商学院项目介绍与入口 |
| ARCHITECTURE.md | 前后端架构说明 |
| LOCAL_DEVELOPMENT.md | 本机开发和启动方式 |
| PROJECT_DATA_AUDIT.md | 项目数据审计说明 |
| compose.yaml | 管理后端与MySQL数据库两个服务；前端另按前端说明启动 |
| .env.example | 环境变量模板，真实密码放本机.env |
| liyu-academy-demo/ | React/Vite网页前端 |
| liyu-academy-demo/package.json | 前端依赖与开发、构建命令 |
| liyu-academy-demo/src/ | 页面、交互与样式源码 |
| liyu-academy-demo/public/ | 网站静态资源 |
| liyu-academy-backend/ | Java/Spring Boot后端 |
| liyu-academy-backend/pom.xml | 后端依赖和Maven构建配置 |
| liyu-academy-backend/mvnw、mvnw.cmd、.mvn/ | 跨平台Maven包装器 |
| liyu-academy-backend/Dockerfile | 后端容器构建方式 |
| liyu-academy-backend/API_CONTRACT.md | 前后端接口约定 |
| liyu-academy-backend/src/main/ | 后端业务代码及配置 |
| liyu-academy-backend/src/main/resources/db/migration/ | 数据库结构和原型种子迁移 |
| liyu-academy-backend/src/test/ | 后端验证代码 |
