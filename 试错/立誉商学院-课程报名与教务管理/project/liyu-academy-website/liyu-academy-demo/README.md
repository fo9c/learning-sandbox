# 立誉商学院前端原型

橙色商务风 Web 原型，覆盖课程营销、报名、学员学习中心和教务后台。通过 `/api` 调用 Spring Boot；使用 `file:` 打开 portable 文件时会自动回退到离线演示数据。

## 本地运行

```bash
npm install
npm run dev
```

打开 `http://127.0.0.1:5173/`。本地服务模式需要同时启动 `liyu-academy-backend`，Vite 会把 `/api` 转发到 `127.0.0.1:8080`。

## 演示页面

- `#/` 学院首页
- `#/courses` 课程中心
- `#/course/:courseId` 每门课程的完整详情
- `#/enroll/:courseId` 登录后提交正式报名申请
- `#/login` 学员登录
- `#/register` 学员注册与基础资料
- `#/student` 学习中心
- `#/student/course/:courseId` 对应课程的课次、出勤和资料
- `#/student/support` 已登录学员的请假、补课、资料与发票服务
- `#/consulting` 顾问咨询
- `#/profile` 个人中心
- `#/orders` 报名记录
- `#/admin/login` 管理员登录
- `#/admin` 后台经营概览
- `#/admin/courses` 课程与班次
- `#/admin/courses/:courseId/edit` 对应课程的编辑页
- `#/admin/instructors` 讲师资料库
- `#/admin/site-content` 首页展示与三类联系入口配置
- `#/admin/students` 学员与报名
- `#/admin/attendance` 出勤与进度

课程详情页点击“立即报名”会进入正式报名页；未登录时先注册或登录，成功后自动返回原课程。报名页从个人资料带入姓名、手机号和企业信息，只填写班次、学习目标和补充说明；提交后进入待联系状态，二维码仅作为辅助咨询入口。企业顾问、课程报名、学员服务互不共用二维码。

课程列表只保留“预览前台”和“管理课程”两个入口；管理页顶部提供前台卡片预览，并在“课程资料 / 班次管理”之间切换。讲师形象照从本地文件选择并保存到后端，不填写外部图片地址。学员后台将资料状态、服务状态、报名状态分开管理，出勤页按课程、班次、课次读取真实名单。

## 演示账号

- 手机号：`13800132716`
- 学员密码：`demo1234`
- 管理员：`developer / dev-only-change-me`

## 交付内容

- `src/api/` 唯一的 HTTP 请求入口
- `src/hooks/` 页面读取状态和在线/离线回退
- `src/` 其余目录负责页面、交互和展示数据
- `portable/立誉商学院静态演示.html` 可在 Windows、macOS 或 Linux 上直接打开的单文件演示版
- `public/assets/` 课程和讲师视觉素材
- `screenshots/` 全部功能的电脑端网页截图
- `doc-boards/` 方案文档使用的页面编排图
- `qa/` 参考图与实现图的对照检查
- `design-qa.md` 设计与交互质检记录
