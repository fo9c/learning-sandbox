const { app, BrowserWindow, Menu, ipcMain } = require("electron");
const fs = require("fs/promises");
const path = require("path");

const defaultSettings = {
  provider: "local",
  apiBase: "",
  model: "",
  apiKey: ""
};

function getSettingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function normalizeSettings(settings = {}) {
  return {
    provider: settings.provider === "deepseek" ? "deepseek" : "local",
    apiBase: String(settings.apiBase || "").trim(),
    model: String(settings.model || "").trim(),
    apiKey: String(settings.apiKey || "").trim()
  };
}

async function loadSettings() {
  try {
    const raw = await fs.readFile(getSettingsPath(), "utf8");
    return {
      ...defaultSettings,
      ...normalizeSettings(JSON.parse(raw))
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      return { ...defaultSettings };
    }

    throw error;
  }
}

async function saveSettings(settings) {
  const normalized = normalizeSettings(settings);
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(getSettingsPath(), JSON.stringify(normalized, null, 2), "utf8");
  return normalized;
}

function buildChatEndpoint(apiBase) {
  const cleanBase = apiBase.trim().replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(cleanBase)) {
    return cleanBase;
  }

  return `${cleanBase}/chat/completions`;
}

function validateApiSettings(settings) {
  if (!settings.apiBase || !settings.model) {
    throw new Error("尚未配置 API Base URL 和模型名称。");
  }

  if (settings.provider === "deepseek" && !settings.apiKey) {
    throw new Error("DeepSeek API 需要填写 API Key。");
  }
}

ipcMain.handle("settings:load", async () => {
  const settings = await loadSettings();
  return {
    settings,
    settingsPath: getSettingsPath()
  };
});

ipcMain.handle("settings:save", async (_event, settings) => {
  const savedSettings = await saveSettings(settings);
  return {
    settings: savedSettings,
    settingsPath: getSettingsPath()
  };
});

ipcMain.handle("llm:chat", async (_event, payload = {}) => {
  const settings = await loadSettings();
  validateApiSettings(settings);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), payload.timeoutMs || 120000);

  try {
    const headers = {
      "Content-Type": "application/json"
    };

    if (settings.apiKey) {
      headers.Authorization = `Bearer ${settings.apiKey}`;
    }

    const response = await fetch(buildChatEndpoint(settings.apiBase), {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: settings.model,
        messages: payload.messages || [],
        temperature: payload.temperature ?? 0.72,
        max_tokens: payload.maxTokens ?? 900
      })
    });

    const bodyText = await response.text();
    if (!response.ok) {
      throw new Error(`模型接口返回 ${response.status}: ${bodyText.slice(0, 500)}`);
    }

    const data = JSON.parse(bodyText);
    const content = data.choices?.[0]?.message?.content || data.choices?.[0]?.text || "";
    if (!content.trim()) {
      throw new Error("模型接口没有返回可用文本。");
    }

    return {
      content: content.trim(),
      usage: data.usage || null
    };
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("模型接口请求超时。请检查本地 OpenCloud/龙虾服务或网络连接。");
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
});

function createWindow() {
  Menu.setApplicationMenu(null);

  const window = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 680,
    title: "Free Debate",
    backgroundColor: "#e9eef2",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  window.setMenuBarVisibility(false);
  window.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
