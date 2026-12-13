# 本地开发与跨平台运行

## 环境

- Java 21
- Node.js 20 或更高版本
- npm
- 可选：Docker Desktop（需要使用 MySQL 时）

Windows、macOS 和 Linux 使用相同源码与依赖锁文件。IDEA 只是启动工具之一，服务也可以直接在终端运行。

## 启动后端

Windows PowerShell：

```powershell
cd liyu-academy-backend
.\mvnw.cmd spring-boot:run
```

macOS/Linux：

```bash
cd liyu-academy-backend
./mvnw spring-boot:run
```

后端地址为 `http://127.0.0.1:8080`。默认数据保存在 `liyu-academy-backend/data/`，该目录不会提交到 Git。

## 启动前端

打开另一个终端：

```bash
cd liyu-academy-demo
npm install
npm run dev
```

浏览器打开 `http://127.0.0.1:5173/`。页面顶部显示“本地服务与数据库已连接”代表当前不是静态回退。

## 验证账号

- 学员：`13800132716 / demo1234`
- 管理员：`developer / dev-only-change-me`

## 自动测试与打包

后端：

```bash
cd liyu-academy-backend
./mvnw test
./mvnw package
```

Windows 将 `./mvnw` 替换为 `.\mvnw.cmd`。

前端：

```bash
cd liyu-academy-demo
npm run format:check
npm run test:sites
npm run build
```

## MySQL 与 Linux 部署方向

仓库根目录的 `compose.yaml` 会构建后端并启动 MySQL 8.4。复制 `.env.example` 为 `.env` 后填写本机或服务器密码，再运行：

```bash
docker compose up --build
```

本地 H2 文件不能提交或复制为生产数据库。生产环境由 Flyway 在空的 MySQL 数据库上按版本建立结构。
