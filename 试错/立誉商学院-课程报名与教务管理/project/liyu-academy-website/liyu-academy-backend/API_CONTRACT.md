# 立誉商学院页面与后端 API 原型契约

当前接口按页面职责拆分。页面字段允许继续调整，模块边界和资源关系尽量保持稳定。

| 前端页面 | 后端接口 | 当前状态 |
| --- | --- | --- |
| 首页、课程中心 | `GET /api/public/courses` | 已实现，支持关键词、城市、分类筛选 |
| 课程详情 | `GET /api/public/courses/{slug}` | 已实现 |
| 首页与联系配置 | `GET /api/public/site-settings` | 已实现，分别返回顾问、报名、学员服务配置 |
| 课程班次 | `GET /api/public/courses/{slug}/offerings` | 已实现，返回可报名班次 |
| 报名提交 | `POST /api/student/enrollments` | 已实现，需登录，写入待联系申请，不提前生成订单 |
| 注册与登录 | `POST /api/auth/register`、`POST /api/auth/login`、`GET /api/auth/session` | 已实现，注册后自动建立 Session |
| 个人中心 | `GET/PUT /api/student/profile` | 已实现查询与修改，手机号作为登录账号只读 |
| 学习中心 | `GET /api/student/courses` | 已实现，按出勤计算课次进度 |
| 我的报名记录 | `GET /api/student/orders` | 已实现查询骨架 |
| 管理台经营概览 | `GET /api/admin/dashboard` | 已实现基础指标 |
| 课程管理 | `GET/POST/PUT /api/admin/courses` | 已实现 |
| 首页课程展示 | `PATCH /api/admin/courses/{id}/homepage` | 已实现，仅更新可见性与顺序 |
| 班次管理 | `GET/POST /api/admin/courses/{courseId}/offerings` | 已实现 |
| 讲师资料库 | `GET/POST/PUT /api/admin/instructors`、`POST /api/admin/instructors/portrait` | 已实现公开资料与本地图片上传 |
| 学员与报名 | `GET /api/admin/students`、`GET/PUT /api/admin/students/{studentId}`、`PATCH /api/admin/students/{studentId}/enrollments/{enrollmentId}` | 已实现组合筛选、档案、后台记录和报名状态流转 |
| 出勤与进度 | `GET /api/admin/attendance/options`、`GET/PUT /api/admin/attendance/sessions/{sessionId}` | 已实现课程/班次/课次选择、名单与单条确认 |
| 展示与联系配置 | `GET/PUT /api/admin/site-settings` | 已实现首页与三类二维码独立存储 |

## 暂缓的外部能力

在线支付、退款、短信验证码、微信登录、请假审批仍需要确认业务规则或第三方服务。管理员确认报名时只生成待支付订单，不伪造支付成功结果。当前只实现讲师形象照的本地文件上传，课程封面与详情素材上传仍待统一媒体管理模块。
