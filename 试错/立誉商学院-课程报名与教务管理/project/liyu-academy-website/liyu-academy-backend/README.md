# 立誉商学院后端基础工程

当前已形成可跨平台运行的后端原型，核心课程、班次、讲师公开资料、学员、报名、订单、出勤和页面联系配置均由数据库管理。

## 已包含

- Java 21、Spring Boot 3.5、Maven
- Spring Security（服务端 Session 基础配置）
- Spring Data JPA
- Flyway 数据库版本管理
- MySQL 8.4 部署方向与 H2 本地持久化启动
- Actuator 健康检查
- Docker 多阶段构建
- 基础安全与接口测试
- 页面对应的 API 原型契约见 [API_CONTRACT.md](API_CONTRACT.md)

## 本机运行

Windows：

```powershell
.\mvnw.cmd spring-boot:run
```

macOS/Linux：

```bash
./mvnw spring-boot:run
```

不配置环境变量时使用项目目录下的 H2 文件数据库 `data/liyu_academy`，重启服务后数据仍保留。访问：

- `GET http://localhost:8080/api/public/ping`
- `GET http://localhost:8080/actuator/health`

本地原型账号：

- 管理员：`developer / dev-only-change-me`
- 学员：`13800132716 / demo1234`

这些口令仅供本机原型验证，当前种子数据使用明文兼容编码，不能用于共享测试或生产环境。

## 使用 MySQL

在仓库根目录复制环境变量模板并启动 Compose：

```powershell
Copy-Item .env.example .env
docker compose up --build
```

`.env` 含真实密码且不会提交到 Git。

## 数据库规则

不依赖 Hibernate 自动建表。结构和原型数据统一放在 `src/main/resources/db/migration/`，每次变更追加新的 Flyway SQL，不修改已经执行过的迁移。

`V2__create_core_academy_schema.sql` 建立核心关系；`V3__seed_local_prototype_data.sql` 提供可直接操作的本地原型数据；`V4__separate_customer_contact_channels.sql` 将企业顾问、课程报名和学员服务入口拆成三套独立配置；`V5__learner_registration_and_service_workflow.sql` 增加学员行业、服务状态、后台记录和报名联系状态。

正式报名必须使用学员账号。提交后先产生 `PENDING_CONTACT` 报名申请，不提前生成订单；管理员确认报名时才生成待支付订单。讲师接口只维护公开展示字段，形象照保存到后端本地 `data/uploads/instructors/`，不依赖外部图片地址。
