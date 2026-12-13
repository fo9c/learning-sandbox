# 立誉商学院｜课程报名与教务管理失败复盘

[Learning Sandbox](../../README.md) / [试错](../README.md) / 立誉商学院　·　[源码与运行说明](project/README.md)　·　[当时的数据审计](project/liyu-academy-website/PROJECT_DATA_AUDIT.md)

> **项目已停止推进，作为失败案例归档。** 管理员在后台新增班次后，很难从预览判断学员能否看到并报名。项目做出了课程、报名和教务页面，也有持久化接口。现有记录能证明部分操作在本地跑通过，却不足以证明一次真实培训从发布到出勤都能顺利完成。

## 一次新增班次，为什么会让人怀疑数据库？

目标很简单。教务人员给同一门课再开一期，预览新日期和地点，学员能选中这期报名。教务确认后，名单和出勤也应当落到这一期。

最初的反馈是“后台新建了班次，课程中心没看到，点预览也看不到”。排查时至少要分开三个问题。

| 要查的事 | 找到的证据 | 对使用者的影响 |
| --- | --- | --- |
| 班次有没有保存 | [历史审计](project/liyu-academy-website/PROJECT_DATA_AUDIT.md)记录了课程 ID 6 和关联的班次 ID 6，当时能从管理接口读回 | 这次写入有记录，继续点保存解决不了可见性问题 |
| 谁能看到这门课 | 这门课仍是草稿。公开接口只查已发布课程，后来增加了[管理员草稿预览](project/liyu-academy-website/liyu-academy-demo/src/hooks/useAcademyApi.js) | 新增班次不会自动发布课程，也不会在课程中心多生成一张课程卡片 |
| 同一门课有多期时展示哪一期 | [班次服务](project/liyu-academy-website/liyu-academy-backend/src/main/java/cn/liyu/academy/course/CourseOfferingService.java)按开课时间升序返回列表。[详情和预览](project/liyu-academy-website/liyu-academy-demo/src/App.jsx#L1314-L1327)只取 `items[0]`，[报名页](project/liyu-academy-website/liyu-academy-demo/src/App.jsx#L1687-L1701)却遍历列表 | 先有 A 期，再加开更晚的 B 期，管理员预览仍只看到 A，报名页可能已有 A 和 B |

### 归档时的小实验

2026-12-14，用 Node.js 单独执行归档前端里课程详情和报名页读取班次的回调，分别提供两条班次、空列表和请求失败三种输入。下表记录的是回调写入的页面状态。实验没有连接数据库，也没有启动浏览器。

| 接口输入 | 公开详情 | 管理员预览 | 报名页的班次列表 |
| --- | --- | --- | --- |
| A、B 两期 | A | A | A、B |
| 空列表 | 无 | 无 | 空 |
| 请求失败 | 无 | 无 | 空 |

班次请求失败和确实没有班次都会进入[同一个空状态](project/liyu-academy-website/liyu-academy-demo/src/App.jsx#L1525-L1542)，页面还会提示去后台创建班次。原有的[课程与班次接口测试](project/liyu-academy-website/liyu-academy-backend/src/test/java/cn/liyu/academy/AcademyApplicationTests.java#L175-L185)只检查了返回列表的第一项。即使这条测试通过，第二期在页面上消失的问题也不会被发现。

还有一个需要单独验收的条件。公开班次列表只排除已取消的班次，[提交报名时](project/liyu-academy-website/liyu-academy-backend/src/main/java/cn/liyu/academy/enrollment/EnrollmentService.java#L92-L110)却只接受 `ENROLLING` 和 `SCHEDULED`。按这两处代码，已结束的班次也可能出现在选择框里，选中后才发现无法报名。这是源码复查发现的风险，本次未在线提交报名。

## 哪些问题后来解决了

- 早期的**在线页面会混入演示数据**，接口失败或会话过期时会显示样例课程。归档版本把离线演示留给本地 HTML 文件，在线读取失败时清空相应数据，登录失效时通知页面处理。详见[请求入口](project/liyu-academy-website/liyu-academy-demo/src/api/academyApi.js)和[数据读取逻辑](project/liyu-academy-website/liyu-academy-demo/src/hooks/useAcademyApi.js)。
- 管理员现在可以**预览草稿**，通过管理接口读取课程和关联班次，访客仍受发布状态限制。多班次显示问题依然存在。
- [学员提交申请](project/liyu-academy-website/liyu-academy-backend/src/main/java/cn/liyu/academy/enrollment/EnrollmentService.java)后先进入**待联系**状态。[管理员确认](project/liyu-academy-website/liyu-academy-backend/src/main/java/cn/liyu/academy/student/StudentDirectoryService.java)才创建待支付订单。支付渠道没有接通。

## 为什么归入试错

| 层次 | 已有证据 | 仍缺什么 |
| --- | --- | --- |
| 代码 | React 前端、Spring Boot 接口、数据库迁移、出勤与进度逻辑、Docker 配置 | 多个页面对同一班次采用一致的展示和报名规则 |
| 本地验证 | 历史审计记录了 H2 写入、草稿读回和测试结果。本次复查了班次读取逻辑，另有 3 项 [静态服务路由测试](project/liyu-academy-website/liyu-academy-demo/tests/sites-worker.test.mjs)通过 | 两期并存、状态切换、接口失败和重新登录后的跨页面验收。归档时未重跑构建产物检查和后端测试 |
| 外部服务 | 有联系入口和待支付订单 | 真实支付、退款、短信和微信回调的接入及验证 |
| 生产业务 | 仓库包含[初始化样例数据](project/liyu-academy-website/liyu-academy-backend/src/main/resources/db/migration/V3__seed_local_prototype_data.sql) | 缺少真实学员从报名、确认到出勤的完整记录，以及教务人员的验收 |

[原型截图](project/liyu-academy-website/docs/images/home-preview.png)和离线演示能说明页面长什么样。即使样例订单被写入本地数据库，也不能用它证明发生过交易。

## 如果重做，先验收一门课的两期班

1. **先定可见性。** 草稿只给管理员预览。发布后，访客在同一门课里看到 A、B 两期，能分清时间、地点和报名资格。
2. **拿 B 期走完全程。** 学员选 B，教务确认后核对报名、订单、点名册和学习进度，逐项检查班次 ID，确认 A 期没有这条记录。
3. **主动制造失败。** 取消 A、让登录过期、让班次请求失败。分别检查取消说明、重新登录和重试入口，防止页面把接口故障解释成“请再建一个班”。
4. **让教务人员独立完成一次。** 留下他们在哪一步犹豫、是否需要重复录入、怎样确认名单正确的记录，再决定要不要增加新页面。

[查看原始工程与归档边界](project/README.md) · [返回试错索引](../README.md)
