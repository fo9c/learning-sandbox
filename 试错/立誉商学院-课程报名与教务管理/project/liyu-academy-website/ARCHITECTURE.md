# 项目结构与开发边界

本项目采用“前端应用 + Spring Boot 模块化单体 + 关系数据库”的结构。页面细节可以继续调整，但调用方向保持固定，避免后续功能增加后互相混杂。

## 调用方向

```text
React 页面
  -> src/hooks（页面读取状态）
  -> src/api（HTTP 请求与 Session/CSRF）
  -> Spring Controller（路由和参数校验）
  -> Service（业务规则与事务）
  -> Repository（数据库读取）
  -> Flyway 管理的数据库表
```

禁止页面直接拼接数据库结构，禁止 Controller 直接写 SQL，禁止使用 Hibernate 自动改表。

## 后端模块

- `auth`：登录、Session、CSRF 和数据库账号权限。
- `course`：课程与班次。
- `enrollment`：公开报名、订单和报名事务。
- `student`：学员资料、课程进度和订单读取。
- `instructor`：课程页复用的讲师公开展示资料，不承载身份认证或证件管理。
- `attendance`：课次出勤。
- `dashboard`：管理台汇总指标。
- `setting`：首页内容以及企业顾问、课程报名、学员服务三类独立联系配置。
- `common`、`config`：统一错误响应和基础配置，不承载业务规则。

## 数据库规则

- 结构变更只新增 Flyway 迁移文件，已经提交并执行的迁移不回改。
- 课程、班次、学员、报名、订单、课次和出勤均以数据库为数据源。
- 课程通过 `main_instructor_id` 绑定讲师公开资料；讲师内容修改后由课程详情接口统一返回。
- 顾问、报名和学员服务二维码分别使用 `consulting.qr.*`、`enrollment.qr.*`、`student.qr.*` 配置键，不共用业务入口。
- H2 只用于本地原型和自动测试；部署使用 MySQL，并运行同一套迁移。
- 支付、退款、短信、微信登录等未确定能力以独立集成模块接入，不污染核心课程模型。

## 前端规则

- 所有请求集中在 `src/api/academyApi.js`。
- 页面通过 `src/hooks/useAcademyApi.js` 读取数据，不在组件里重复处理请求细节。
- `src/data.js` 仅为 portable 离线演示和服务不可用时的展示回退，不是本地服务模式的数据源。
- 前台、学员端、管理端共享课程标识 `slug`，数据库主键只用于管理接口。

## 后续功能修改

新增功能时优先在现有模块中增加明确的 Controller、Service、Repository 和迁移；只有出现独立业务边界时才新增模块。接口字段允许迭代，核心关系无需因为页面文案或布局调整而重建。
