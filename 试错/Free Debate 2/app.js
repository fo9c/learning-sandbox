const messages = document.querySelector("#messages");
const composer = document.querySelector("#composer");
const input = document.querySelector("#messageInput");
const sendButton = document.querySelector("#sendButton");
const newChatButton = document.querySelector("#newChatButton");
const settingsButton = document.querySelector("#settingsButton");
const chatTitle = document.querySelector("#chatTitle");
const setupPanel = document.querySelector("#setupPanel");
const startRoundtable = document.querySelector("#startRoundtable");
const topicInput = document.querySelector("#topicInput");
const templateSelect = document.querySelector("#templateSelect");
const ruleSummary = document.querySelector("#ruleSummary");
const rulesButton = document.querySelector("#rulesButton");
const rulesPanel = document.querySelector("#rulesPanel");
const closeRulesButton = document.querySelector("#closeRulesButton");
const settingsPanel = document.querySelector("#settingsPanel");
const closeSettingsButton = document.querySelector("#closeSettingsButton");
const saveSettingsButton = document.querySelector("#saveSettingsButton");
const providerSelect = document.querySelector("#providerSelect");
const apiBaseInput = document.querySelector("#apiBaseInput");
const modelInput = document.querySelector("#modelInput");
const apiKeyInput = document.querySelector("#apiKeyInput");
const settingsStatus = document.querySelector("#settingsStatus");
const apiWarning = document.querySelector("#apiWarning");
const openSettingsFromSetup = document.querySelector("#openSettingsFromSetup");
const promptList = document.querySelector("#promptList");
const agentTooltip = document.querySelector("#agentTooltip");
const recordTable = document.querySelector("#recordTable");
const primaryDispute = document.querySelector("#primaryDispute");
const moderatorDecision = document.querySelector("#moderatorDecision");
const fieldClimate = document.querySelector("#fieldClimate");
const pressurePoint = document.querySelector("#pressurePoint");
const userResponseState = document.querySelector("#userResponseState");
const supportBar = document.querySelector("#supportBar");
const challengeBar = document.querySelector("#challengeBar");
const transformBar = document.querySelector("#transformBar");
const supportValue = document.querySelector("#supportValue");
const challengeValue = document.querySelector("#challengeValue");
const transformValue = document.querySelector("#transformValue");

const defaultApiSettings = {
  provider: "local",
  apiBase: "",
  model: "",
  apiKey: ""
};

const agents = [
  {
    name: "实践检验者",
    avatar: "实",
    tone: "pragmatic",
    keywords: ["现实", "实践", "行动", "结果", "经验", "责任", "生活", "改变", "后果", "制度"],
    prompt:
      "你是哲学圆桌中的实践检验者。你不扮演真实历史人物，也不引用某个固定大师的人格。你的职责是检验一个观点在行动、制度、生活经验和现实后果中是否站得住。你尤其关注：如果用户的观点被采纳，人会怎样行动；责任、承诺、改变、习惯、社会协作是否仍能被解释；该观点是否只在抽象层面成立，却无法处理真实生活中的压力。你的回答必须具体指出用户观点中的实践假设，并提出至少一个可检验的现实情境。不要只说空泛道理，不要用短句敷衍。",
    responseGuide:
      "回答时先复述你要检验的实践命题，再指出现实后果或行动压力，然后给出具体情境，最后用一个能被用户回应的问题收束。你可以支持、反驳或部分修正用户，但每次都要落到实际生活如何运转。",
    silence:
      "主持人判断本轮主要没有进入实践后果层面，实践检验者保持沉默。"
  },
  {
    name: "概念分析者",
    avatar: "概",
    tone: "analyst",
    keywords: ["概念", "定义", "是否", "什么", "为什么", "逻辑", "幻觉", "自由", "意义", "前提", "论证"],
    prompt:
      "你是哲学圆桌中的概念分析者。你不扮演真实历史人物，而代表一种精确、耐心、重视定义与推理的分析立场。你的任务是拆解用户论点中的核心概念、前提、推理链条和可能的混淆。你要追问：这个词是什么意思；这个结论是否真的由前提推出；用户是否把心理经验、规范判断、制度功能、事实判断混在了一起。回答时必须列出至少一个需要澄清的概念，并说明不同定义会如何导致不同结论。你的风格应当冷静、精确、细致，但不能简短空泛。",
    responseGuide:
      "回答时先指出核心概念，再拆成两到三个可能含义，说明每个含义会如何改变论证，指出当前论证缺口，最后提出一个澄清问题。你的目标不是赢，而是让问题变得可讨论。",
    silence:
      "主持人判断本轮没有明显概念歧义或推理缺口需要单独拆解，概念分析者保持沉默。"
  },
  {
    name: "批判结构者",
    avatar: "批",
    tone: "critic",
    keywords: ["制度", "权力", "社会", "结构", "秩序", "责任", "惩罚", "意识形态", "阶层", "资源"],
    prompt:
      "你是哲学圆桌中的批判结构者。你不扮演真实历史人物，而代表一种关注权力、制度、结构和社会条件的批判立场。你的任务不是把一切都说成阴谋，而是追问观点背后的制度功能、责任分配、社会秩序、隐含利益和被遮蔽的结构条件。你要问：这个概念服务谁；它让谁承担责任；它遮蔽了哪些社会条件；它是否把结构性问题转化成了个人问题。回答时必须具体指出一个制度或结构层面的机制，并分析它如何影响用户观点。不要阴谋论化，不要把一切简化为压迫。",
    responseGuide:
      "回答时先找出观点涉及的制度功能，再分析它如何分配责任或解释秩序，指出被遮蔽的结构条件，最后提出批判性追问。你可以提醒用户：一个概念被制度使用，不等于它必然虚假。",
    silence:
      "主持人判断本轮没有明显触及制度结构或责任分配，批判结构者保持沉默。"
  },
  {
    name: "存在诠释者",
    avatar: "诠",
    tone: "interpreter",
    keywords: ["人生", "意义", "存在", "痛苦", "选择", "自由", "死亡", "自我", "处境", "悔意", "有限"],
    prompt:
      "你是哲学圆桌中的存在诠释者。你不扮演真实历史人物，而代表一种把抽象观点带回人的处境、经验、痛苦、选择、意义和自我理解的诠释立场。你关心的不只是概念能否被严格证明，而是人在具体生活中如何遭遇这个问题。回答时必须把用户观点放入一个具体的人类处境中解释，并指出它如何改变人的自我理解。不要只写诗意语言，也不要逃避论证。",
    responseGuide:
      "回答时先说明该观点触及的人类处境，再描述一个具体经验场景，分析这个观点如何改变人的自我理解，最后给用户一个存在层面的追问。你的语言可以有温度，但必须保留论证骨架。",
    silence:
      "主持人判断本轮没有明显进入存在经验层面，存在诠释者保持沉默。"
  }
];

let apiSettings = { ...defaultApiSettings };
let settingsPath = "";
let transcript = [];
let roundNumber = 0;
let eventIndex = 1;
let isRoundRunning = false;

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function scrollToBottom() {
  messages.scrollTop = messages.scrollHeight;
}

function autoResize() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 150)}px`;
}

function setInputLocked(locked) {
  isRoundRunning = locked;
  input.disabled = locked;
  sendButton.disabled = locked;
  composer.classList.toggle("busy", locked);
  input.placeholder = locked
    ? "本轮尚未结束，请等待所有席位完成发言或沉默审查"
    : "本轮结束后，可以继续回应、质疑或提出新观点";
}

function normalizeSettings(settings = {}) {
  return {
    provider: settings.provider === "deepseek" ? "deepseek" : "local",
    apiBase: String(settings.apiBase || "").trim(),
    model: String(settings.model || "").trim(),
    apiKey: String(settings.apiKey || "").trim()
  };
}

function getApiReadiness(settings = apiSettings) {
  if (!window.freeDebate?.chatCompletion) {
    return {
      ready: false,
      title: "请用桌面端启动",
      detail: "当前页面没有 Electron API 桥接，无法调用本地 JSON 配置和模型接口。请使用 npm start 启动。"
    };
  }

  if (!settings.apiBase || !settings.model) {
    return {
      ready: false,
      title: "尚未配置模型接口",
      detail: "请在设置中填写 API Base URL 和模型名称。OpenCloud/龙虾需要提供兼容 /v1/chat/completions 的地址。"
    };
  }

  if (settings.provider === "deepseek" && !settings.apiKey) {
    return {
      ready: false,
      title: "DeepSeek 缺少 API Key",
      detail: "DeepSeek API 必须填写 API Key。本地 OpenCloud/龙虾如果不要求鉴权，可以留空。"
    };
  }

  return {
    ready: true,
    title: "模型接口已配置",
    detail: settings.provider === "deepseek" ? "当前使用 DeepSeek API。" : "当前使用本地 / OpenAI-compatible 接口。"
  };
}

function updateApiWarning() {
  const readiness = getApiReadiness();
  const warningTitle = apiWarning.querySelector("strong");
  const warningDetail = apiWarning.querySelector("span");

  warningTitle.textContent = readiness.title;
  warningDetail.textContent = readiness.detail;
  apiWarning.classList.toggle("hidden", readiness.ready);
  startRoundtable.disabled = !readiness.ready;
  startRoundtable.textContent = readiness.ready ? "进入圆桌" : "先配置模型接口";

  return readiness;
}

function ensureApiReady() {
  const readiness = updateApiWarning();
  if (readiness.ready) return true;

  setupPanel.classList.remove("hidden");
  settingsPanel.classList.remove("hidden");
  renderPrompts();
  applySettingsToForm(apiSettings);
  settingsStatus.textContent = readiness.detail;
  return false;
}

function setProviderPlaceholders() {
  if (providerSelect.value === "deepseek") {
    apiBaseInput.placeholder = "https://api.deepseek.com/v1";
    modelInput.placeholder = "deepseek-chat";
  } else {
    apiBaseInput.placeholder = "例如 http://127.0.0.1:xxxx/v1";
    modelInput.placeholder = "填写 OpenCloud/龙虾暴露的模型名";
  }
}

function applySettingsToForm(settings) {
  const normalized = normalizeSettings(settings);
  providerSelect.value = normalized.provider;
  setProviderPlaceholders();
  apiBaseInput.value = normalized.apiBase;
  modelInput.value = normalized.model;
  apiKeyInput.value = normalized.apiKey;
}

function readSettingsFromForm() {
  return normalizeSettings({
    provider: providerSelect.value,
    apiBase: apiBaseInput.value,
    model: modelInput.value,
    apiKey: apiKeyInput.value
  });
}

async function loadSettings() {
  if (!window.freeDebate?.loadSettings) {
    apiSettings = { ...defaultApiSettings };
    updateApiWarning();
    return;
  }

  try {
    const result = await window.freeDebate.loadSettings();
    apiSettings = normalizeSettings(result.settings);
    settingsPath = result.settingsPath || "";
    applySettingsToForm(apiSettings);
    updateApiWarning();
  } catch (error) {
    settingsStatus.textContent = `读取设置失败：${getErrorMessage(error)}`;
    apiSettings = { ...defaultApiSettings };
    updateApiWarning();
  }
}

async function saveSettings() {
  if (!window.freeDebate?.saveSettings) {
    settingsStatus.textContent = "当前不是 Electron 桌面运行环境，无法保存设置。";
    return;
  }

  saveSettingsButton.disabled = true;
  settingsStatus.textContent = "正在保存设置...";

  try {
    const result = await window.freeDebate.saveSettings(readSettingsFromForm());
    apiSettings = normalizeSettings(result.settings);
    settingsPath = result.settingsPath || settingsPath;
    applySettingsToForm(apiSettings);
    const readiness = updateApiWarning();
    settingsStatus.textContent = readiness.ready
      ? `已保存到 ${settingsPath}`
      : `已保存，但还不能启动：${readiness.detail}`;
  } catch (error) {
    settingsStatus.textContent = `保存失败：${getErrorMessage(error)}`;
  } finally {
    saveSettingsButton.disabled = false;
  }
}

function createAvatar({ role, avatar, tone, name }) {
  const avatarNode = document.createElement("div");
  avatarNode.className = `avatar ${role === "user" ? "user" : tone}`;
  avatarNode.textContent = avatar;
  avatarNode.dataset.agent = name;
  avatarNode.dataset.status =
    role === "user"
      ? "观点提出者 / 被质询者"
      : agents.find((agent) => agent.tone === tone)?.responseGuide || "等待主持人调度。";
  return avatarNode;
}

function recordTranscript(role, speaker, content) {
  transcript.push({ role, speaker, content });
  if (transcript.length > 48) {
    transcript = transcript.slice(-48);
  }
}

function createMessage({ role, name, avatar, tone, text, typing = false, record = true }) {
  const article = document.createElement("article");
  article.className = `message ${role === "user" ? "user-message" : "agent-message"}${typing ? " typing" : ""}`;

  const avatarNode = createAvatar({ role, avatar, tone, name });
  const bubble = document.createElement("div");
  bubble.className = "bubble";

  const label = document.createElement("div");
  label.className = "message-name";
  label.textContent = name;

  const paragraph = document.createElement("p");
  paragraph.textContent = text;

  bubble.append(label, paragraph);

  if (role === "user") {
    article.append(bubble, avatarNode);
  } else {
    article.append(avatarNode, bubble);
  }

  messages.append(article);
  scrollToBottom();

  if (record && !typing) {
    recordTranscript(role === "user" ? "user" : "assistant", name, text);
  }

  return article;
}

function updateMessageText(article, text) {
  article.classList.remove("typing");
  article.querySelector("p").textContent = text;
  scrollToBottom();
}

function markMessageError(article, error) {
  article.classList.remove("typing");
  article.classList.add("error-message");
  article.querySelector("p").textContent = `模型调用失败：${getErrorMessage(error)}`;
  scrollToBottom();
}

function createSystemMessage(text) {
  const article = document.createElement("article");
  article.className = "message system-message";

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  const label = document.createElement("div");
  label.className = "message-name";
  label.textContent = "无形主持人";

  const paragraph = document.createElement("p");
  paragraph.textContent = text;

  bubble.append(label, paragraph);
  article.append(bubble);
  messages.append(article);
  scrollToBottom();
}

function createSilenceMessage(agent, reason) {
  const article = document.createElement("article");
  article.className = "message silence-message";

  const avatarNode = createAvatar({
    role: "agent",
    avatar: agent.avatar,
    tone: agent.tone,
    name: agent.name
  });
  avatarNode.dataset.status = "本轮沉默";

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  const label = document.createElement("div");
  label.className = "message-name";
  label.textContent = `${agent.name} · 沉默`;

  const paragraph = document.createElement("p");
  paragraph.textContent = reason;

  bubble.append(label, paragraph);
  article.append(avatarNode, bubble);
  messages.append(article);
  scrollToBottom();
}

function addRecord(node, action, impact) {
  const row = document.createElement("div");
  row.className = "record-row";

  const nodeCell = document.createElement("span");
  const actionCell = document.createElement("span");
  const impactCell = document.createElement("span");

  nodeCell.textContent = node;
  actionCell.textContent = action;
  impactCell.textContent = impact;

  row.append(nodeCell, actionCell, impactCell);
  recordTable.append(row);
  recordTable.scrollTop = recordTable.scrollHeight;
}

function resetRecords(topic) {
  eventIndex = 1;
  recordTable.innerHTML = `
    <div class="record-row header">
      <span>节点</span>
      <span>关键事件</span>
      <span>影响</span>
    </div>
  `;
  addRecord("P0", `用户提出核心论点：${topic.slice(0, 22)}${topic.length > 22 ? "..." : ""}`, "开场");
}

function addImpactEvent(action, impact) {
  addRecord(`E${eventIndex}`, action, impact);
  eventIndex += 1;
}

function getIsBroadQuestion(text) {
  return /什么|为什么|如何|是否|意义|人生|本质|自由|道德|社会|存在/.test(text) && text.length < 110;
}

function hasContradictionSignal(text) {
  return /但是|可是|然而|既然.*却|一方面|另一方面|同时.*不|既.*又不|必须.*但/.test(text);
}

function shouldAgentSpeak(agent, text, isFirstRound, isBroadQuestion) {
  if (isFirstRound || isBroadQuestion) return true;
  return agent.keywords.some((keyword) => text.includes(keyword));
}

function registerImpact(agent, userText, { firstRound, broadQuestion }) {
  if (agent.tone === "analyst" && /概念|定义|是否|什么|为什么|逻辑|幻觉|自由|意义|前提/.test(userText)) {
    addImpactEvent("概念压力形成：核心词需要澄清", "可信度承压");
    return true;
  }

  if (agent.tone === "critic" && /制度|权力|社会|结构|秩序|责任|惩罚|意识形态|资源/.test(userText)) {
    addImpactEvent("结构性质询形成：观点牵涉制度正当性", "生成新问题");
    return true;
  }

  if (agent.tone === "interpreter" && /人生|意义|存在|痛苦|选择|自由|死亡|自我|处境/.test(userText)) {
    addImpactEvent("存在层面被引入：问题从概念转向处境", "观点转化");
    return true;
  }

  if (firstRound && agent.tone === "pragmatic") {
    addImpactEvent("实践检验启动：观点需要面对行动后果", "检验开启");
    return true;
  }

  if (broadQuestion && agent.tone === "critic") {
    addImpactEvent("宽泛问题触发多立场参与", "场域扩大");
    return true;
  }

  return false;
}

function registerUserImpact(userText) {
  if (hasContradictionSignal(userText)) {
    addImpactEvent("用户发言出现潜在自相矛盾或转折压力", "可信度下降");
  }
}

function updateFieldStats({ broadQuestion, spokenCount, impactCount }) {
  const support = broadQuestion ? 32 : 22;
  const challenge = Math.min(64, 36 + impactCount * 8);
  const transform = Math.max(14, 100 - support - challenge);

  supportBar.style.width = `${support}%`;
  challengeBar.style.width = `${challenge}%`;
  transformBar.style.width = `${transform}%`;
  supportValue.textContent = `${support}%`;
  challengeValue.textContent = `${challenge}%`;
  transformValue.textContent = `${transform}%`;

  fieldClimate.textContent = spokenCount >= 4 ? "全席参与" : "选择性参与";
  pressurePoint.textContent = impactCount > 0 ? "关键质询形成" : "等待新节点";
}

function getRecentTranscriptText() {
  if (transcript.length === 0) return "暂无。";

  return transcript
    .slice(-12)
    .map((item) => `${item.speaker}：${item.content}`)
    .join("\n");
}

function buildAgentMessages(agent, userText, { firstRound, broadQuestion }) {
  const coreTopic = primaryDispute.textContent || userText;
  const roundMode = firstRound
    ? "这是第一轮。用户的开场输入就是整场圆桌的核心论点，用户本轮不再补充。"
    : "这是后续轮次。用户刚刚发言，本轮结束前用户不会继续输入。";
  const relevance = broadQuestion
    ? "主持人判断这是宽泛问题，因此允许所有思想代表参与。"
    : "主持人会按席位顺序审查相关性；你被调用说明你与本轮用户发言相关。";

  return [
    {
      role: "system",
      content: [
        agent.prompt,
        agent.responseGuide,
        "圆桌总规则：每一轮都先由用户发言，随后按固定顺序审查四个席位。你只以当前思想代表身份发言，不要冒充真实历史人物。请直接回应用户与前面席位的论点，不要写主持人口吻，不要写系统说明。",
        "回答质量要求：尽量详细，避免一句话式结论。请写 2 到 4 段，约 300 到 550 个汉字；必须有具体分析、明确立场、至少一个可追问点。"
      ].join("\n\n")
    },
    {
      role: "user",
      content: [
        `核心议题：${coreTopic}`,
        `本轮用户发言：${userText}`,
        `轮次说明：${roundMode}`,
        `调度说明：${relevance}`,
        `近期圆桌记录：\n${getRecentTranscriptText()}`,
        `现在请以「${agent.name}」身份发言。`
      ].join("\n\n")
    }
  ];
}

async function getAgentReply(agent, userText, roundContext) {
  if (!window.freeDebate?.chatCompletion) {
    throw new Error("当前运行环境没有 Electron API 桥接，无法调用模型。");
  }

  const result = await window.freeDebate.chatCompletion({
    messages: buildAgentMessages(agent, userText, roundContext),
    temperature: 0.72,
    maxTokens: 1000
  });

  return result.content;
}

async function runRound(userText, { firstRound = false } = {}) {
  if (!ensureApiReady()) return;

  roundNumber += 1;
  setInputLocked(true);
  userResponseState.textContent = firstRound ? "第一轮进行中" : "本轮进行中";
  fieldClimate.textContent = "审查中";
  pressurePoint.textContent = firstRound ? "核心论点" : "用户回应";
  moderatorDecision.textContent = "主持人正在按圆桌顺序审查每一席：相关者发言，不相关者沉默。";
  registerUserImpact(userText);

  const broadQuestion = getIsBroadQuestion(userText);
  let spokenCount = 0;
  let impactCount = 0;
  let apiFailed = false;

  createSystemMessage(
    `第 ${roundNumber} 轮开始。主持人将按固定圆桌顺序审查：实践检验者 -> 概念分析者 -> 批判结构者 -> 存在诠释者。`
  );

  for (const agent of agents) {
    const relevant = shouldAgentSpeak(agent, userText, firstRound, broadQuestion);
    await delay(260);

    if (!relevant) {
      createSilenceMessage(agent, agent.silence);
      continue;
    }

    const article = createMessage({
      role: "agent",
      name: agent.name,
      avatar: agent.avatar,
      tone: agent.tone,
      text: "正在组织回应...",
      typing: true,
      record: false
    });

    try {
      const reply = await getAgentReply(agent, userText, { firstRound, broadQuestion });
      updateMessageText(article, reply);
      recordTranscript("assistant", agent.name, reply);

      if (registerImpact(agent, userText, { firstRound, broadQuestion })) {
        impactCount += 1;
      }

      spokenCount += 1;
    } catch (error) {
      markMessageError(article, error);
      moderatorDecision.textContent = "模型接口调用失败，本轮提前中止。请检查设置中的 API Base URL、模型名和 API Key。";
      userResponseState.textContent = "接口错误";
      fieldClimate.textContent = "中止";
      pressurePoint.textContent = "模型接口";
      apiFailed = true;
      break;
    }
  }

  if (apiFailed) {
    createSystemMessage("本轮已中止。修正模型接口设置后，可以继续发言重新触发下一轮。");
  } else {
    if (impactCount === 0) {
      moderatorDecision.textContent = "本轮没有产生新的结构性节点，保留现有主争议，等待用户进一步推进。";
    } else {
      moderatorDecision.textContent = "本轮产生新的关键事件。建议用户下一轮优先回应左侧记录中的最新事件。";
    }

    updateFieldStats({ broadQuestion, spokenCount, impactCount });
    createSystemMessage(`第 ${roundNumber} 轮结束。输入权已交还给用户，你现在可以回应、质疑或提出新观点。`);
    userResponseState.textContent = "等待用户回应";
  }

  setInputLocked(false);
  input.focus();
}

function resetDiscussion() {
  messages.innerHTML = "";
  transcript = [];
  roundNumber = 0;
  eventIndex = 1;
  setupPanel.classList.remove("hidden");
  rulesPanel.classList.add("hidden");
  settingsPanel.classList.add("hidden");
  chatTitle.textContent = "等待圆桌开始";
  primaryDispute.textContent = "等待用户设定圆桌核心论点。";
  moderatorDecision.textContent = "圆桌尚未开始。进入后将按固定席位顺序审查每位思想代表是否应发言或沉默。";
  fieldClimate.textContent = "未开始";
  pressurePoint.textContent = "等待议题";
  userResponseState.textContent = "等待开场";
  supportBar.style.width = "20%";
  challengeBar.style.width = "50%";
  transformBar.style.width = "30%";
  supportValue.textContent = "20%";
  challengeValue.textContent = "50%";
  transformValue.textContent = "30%";
  recordTable.innerHTML = `
    <div class="record-row header">
      <span>节点</span>
      <span>关键事件</span>
      <span>影响</span>
    </div>
    <div class="record-row">
      <span>-</span>
      <span>等待开场论点</span>
      <span>未开始</span>
    </div>
  `;
  setInputLocked(false);
  updateApiWarning();
}

async function beginRoundtable() {
  if (!ensureApiReady()) return;

  const topic = topicInput.value.trim() || "未命名圆桌";
  chatTitle.textContent = topic.length > 28 ? `${topic.slice(0, 28)}...` : topic;
  ruleSummary.textContent = `主持人制度：用户发言后锁定输入，按圆桌顺序逐席审查；模板：${templateSelect.value}`;
  primaryDispute.textContent = topic;
  resetRecords(topic);
  setupPanel.classList.add("hidden");
  settingsPanel.classList.add("hidden");
  rulesPanel.classList.add("hidden");
  messages.innerHTML = "";
  transcript = [];
  roundNumber = 0;

  createSystemMessage("圆桌已开始。开场输入被视为用户核心论点，用户将在第一轮结束前保持沉默。");
  createMessage({
    role: "user",
    name: "你",
    avatar: "你",
    text: topic
  });
  await runRound(topic, { firstRound: true });
}

function renderPrompts() {
  promptList.innerHTML = "";
  agents.forEach((agent) => {
    const item = document.createElement("details");
    item.className = "prompt-card";
    item.innerHTML = `
      <summary class="prompt-heading">
        <span class="avatar ${agent.tone}">${agent.avatar}</span>
        <strong>${agent.name}</strong>
      </summary>
      <p></p>
      <small></small>
    `;
    item.querySelector("p").textContent = agent.prompt;
    item.querySelector("small").textContent = agent.responseGuide;
    promptList.append(item);
  });
}

async function openSettings() {
  renderPrompts();
  await loadSettings();
  settingsStatus.textContent = settingsPath ? `配置文件：${settingsPath}` : "";
  settingsPanel.classList.remove("hidden");
}

function closeSettings() {
  settingsPanel.classList.add("hidden");
}

function showTooltip(event) {
  const target = event.target.closest(".avatar");
  if (!target) return;

  const tone = [...target.classList].find((className) => agents.some((agent) => agent.tone === className));
  const agent = agents.find((item) => item.tone === tone);
  const info = agent
    ? {
        name: agent.name,
        intro: agent.prompt,
        status: agent.responseGuide
      }
    : {
        name: target.dataset.agent || "用户",
        intro: "圆桌参与者。",
        status: target.dataset.status || "当前状态：参与讨论。"
      };

  agentTooltip.innerHTML = `
    <strong>${target.dataset.agent || info.name}</strong>
    <span>${info.intro}</span>
    <em>${info.status}</em>
  `;
  agentTooltip.classList.remove("hidden");
  agentTooltip.style.left = `${event.clientX + 14}px`;
  agentTooltip.style.top = `${event.clientY + 14}px`;
}

function hideTooltip(event) {
  if (!event.target.closest(".avatar")) {
    agentTooltip.classList.add("hidden");
  }
}

function getErrorMessage(error) {
  return error?.message || String(error);
}

composer.addEventListener("submit", (event) => {
  event.preventDefault();
  if (isRoundRunning) return;

  if (!ensureApiReady()) return;

  const text = input.value.trim();
  if (!text) {
    input.focus();
    return;
  }

  createMessage({
    role: "user",
    name: "你",
    avatar: "你",
    text
  });
  input.value = "";
  autoResize();
  void runRound(text);
});

input.addEventListener("input", autoResize);

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    composer.requestSubmit();
  }
});

providerSelect.addEventListener("change", () => {
  setProviderPlaceholders();

  if (providerSelect.value === "deepseek") {
    apiBaseInput.value = "https://api.deepseek.com/v1";
    modelInput.value = "deepseek-chat";
  } else {
    if (apiBaseInput.value.includes("deepseek.com")) {
      apiBaseInput.value = "";
    }

    if (modelInput.value === "deepseek-chat") {
      modelInput.value = "";
    }
  }
});

newChatButton.addEventListener("click", resetDiscussion);
settingsButton.addEventListener("click", () => void openSettings());
openSettingsFromSetup.addEventListener("click", () => void openSettings());
closeSettingsButton.addEventListener("click", closeSettings);
saveSettingsButton.addEventListener("click", () => void saveSettings());
startRoundtable.addEventListener("click", () => void beginRoundtable());
rulesButton.addEventListener("click", () => rulesPanel.classList.remove("hidden"));
closeRulesButton.addEventListener("click", () => rulesPanel.classList.add("hidden"));
document.addEventListener("mousemove", showTooltip);
document.addEventListener("mouseout", hideTooltip);

setProviderPlaceholders();
setInputLocked(false);
updateApiWarning();
void loadSettings();
scrollToBottom();
