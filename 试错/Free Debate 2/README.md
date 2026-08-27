# Free Debate 桌面应用雏形

Free Debate 是一个本地哲学圆桌讨论工具。当前版本已经从静态 demo 过渡到 Electron 单体桌面应用雏形：界面运行在本机窗口中，配置保存为本机 JSON 文件，圆桌角色回复通过 OpenAI-compatible API 调用生成。

## 启动桌面应用

首次运行需要安装依赖：

```powershell
npm install
```

启动 Electron 桌面窗口：

```powershell
npm start
```

## 配置模型接口

进入应用后，先打开左下角“设置”。

DeepSeek 推荐配置：

- 接口类型：DeepSeek API
- API Base URL: `https://api.deepseek.com/v1`
- 模型名称：`deepseek-chat`
- API Key: 填写 DeepSeek 控制台提供的 key

OpenCloud/龙虾推荐配置：

- 接口类型：本地 / OpenAI-compatible
- API Base URL: 使用 OpenCloud/龙虾暴露的本地 OpenAI-compatible 地址，通常类似 `http://127.0.0.1:<port>/v1`
- 模型名称：填写 OpenCloud/龙虾暴露的模型名
- API Key: 如果本地服务不要求鉴权，可以留空

配置会保存到 Electron 的 `userData/settings.json`。这是本机 JSON 文件，不需要数据库服务。

## 注意

直接双击 `index.html` 或用浏览器打开，只能看到界面，不能使用 Electron 的 JSON 存储和 API 适配层。真实使用请运行 `npm start`。

如果没有配置 API，开场页会提示并阻止进入圆桌，不会使用写死 demo 文本生成假回复。
