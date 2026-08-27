const state = {
  task: null,
  health: null,
  templates: [],
  commonRules: "",
  selectedFile: null,
  fileMeta: null,
  sessionToken: "",
  platformDrafts: {},
  activePlatformId: "",
  seedFallbackEligible: false,
  demoOnlySession: false,
  ruleModalDismissible: false,
  parsedProfile: null,
  shootingBrief: null,
  sourceDirty: false,
};

const $ = (selector) => document.querySelector(selector);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function productDisplayName(product = {}) {
  const brand = String(product.brand || "").trim();
  const name = String(product.name || "").trim();
  if (!brand) return name || "未命名商品";
  if (!name) return brand;
  return name.toLocaleLowerCase().startsWith(brand.toLocaleLowerCase()) ? name : `${brand}${name}`;
}

function factValue(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value.value ?? "";
  return value ?? "";
}

function profileDisplayName(profile = {}) {
  return productDisplayName({ brand: factValue(profile.brand), name: factValue(profile.name) });
}

function activeProfileSnapshot(task = state.task) {
  const draft = task?.rule_generation_draft || {};
  return {
    profile: draft.product_profile || task?.product_profile || null,
    shootingBrief: draft.shooting_brief || task?.shooting_brief || null,
    unresolvedFields: draft.unresolved_fields || task?.unresolved_fields || [],
    conflicts: draft.conflicts || task?.conflicts || [],
    status: draft.generation_meta?.status || task?.rule_generation?.status || "",
  };
}

async function fetchJson(url, options = {}) {
  const { timeoutMs = 15000, ...fetchOptions } = options;
  const method = String(fetchOptions.method || "GET").toUpperCase();
  const headers = new Headers(fetchOptions.headers || {});
  if (!["GET", "HEAD"].includes(method)) {
    if (!state.sessionToken) throw new Error("本地会话尚未就绪，请刷新页面后重试。");
    headers.set("X-Audit-Session", state.sessionToken);
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...fetchOptions, headers, signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok === false) {
      throw new Error(payload.error || `本地服务返回 ${response.status}`);
    }
    return payload;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("处理超时，请检查网络或缩短视频后重试。");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function initialize() {
  bindEvents();
  openRuleModal();
  setRuleModalLoading(true);
  setGenerationFeedback("正在载入任务", "正在读取本机任务、平台模板与当前规则。", "loading");
  try {
    const [health, taskList, templatePayload] = await Promise.all([
      fetchJson("/api/health"),
      fetchJson("/api/tasks"),
      fetchJson("/api/platform-rule-templates"),
    ]);
    state.health = health;
    state.sessionToken = health.session_token || "";
    state.templates = templatePayload.templates || [];
    state.commonRules = templatePayload.common_rules || "";
    renderRuntimeStatus();
    populatePlatformTemplates();
    if (!taskList.tasks.length) throw new Error("本地任务库为空");
    const requestedTaskId = new URLSearchParams(window.location.search).get("task");
    const selectedTask = taskList.tasks.find((item) => item.task_id === requestedTaskId)
      || taskList.tasks.find((item) => item.is_default_demo === true)
      || taskList.tasks[0];
    const taskId = selectedTask.task_id;
    const payload = await fetchJson(`/api/tasks/${encodeURIComponent(taskId)}`);
    state.task = payload.task;
    state.demoOnlySession = localStorage.getItem(demoOnlyKey(taskId)) === "1";
    renderTask(payload.task);
    syncRealUploadAvailability();
    const forcedSetup = new URLSearchParams(window.location.search).has("setup");
    const hasReadyRules = payload.task.rule_generation?.status === "ready" && Boolean(currentRuleRevision(payload.task));
    // 每次进入都先展示任务规则，避免浏览器持久缓存让员工跳过本次确认。
    // 已有可用规则时允许直接继续；显式 ?setup 或规则未就绪时必须重新生成。
    setRuleModalLoading(false);
    openRuleModal({ dismissible: hasReadyRules && !forcedSetup });
  } catch (error) {
    const status = $("#runtime-status");
    status.textContent = "本地服务未就绪";
    status.className = "runtime-status is-error";
    state.ruleModalDismissible = false;
    $("#cancel-rule-config").hidden = true;
    setRuleModalLoading(true);
    setGenerationFeedback("任务载入失败", `${error.message}。请确认本地服务已启动后刷新页面。`, "error");
    showError(error.message);
  }
}

function setRuleModalLoading(isLoading) {
  $("#rule-modal").setAttribute("aria-busy", String(Boolean(isLoading)));
  $("#generate-rules-button").disabled = Boolean(isLoading);
  $("#rule-demo-button").disabled = Boolean(isLoading);
}

function renderRuntimeStatus() {
  const status = $("#runtime-status");
  const ffmpegReady = Boolean(state.health?.ffmpeg_ready);
  const aiReady = Boolean(state.health?.ai_configured);
  status.textContent = ffmpegReady
    ? aiReady ? "本地视频预检已就绪 · DeepSeek 已配置" : "本地预检已就绪 · DeepSeek 待配置"
    : "服务已启动，视频分析组件缺失";
  status.className = ffmpegReady ? "runtime-status is-ready" : "runtime-status is-error";

  const badge = $("#ai-config-badge");
  badge.textContent = aiReady
    ? `${state.health.ai_model || "deepseek-v4-flash"} · 非思考模式 · 已配置`
    : "DeepSeek API 未配置";
  badge.className = aiReady ? "ai-badge is-ready" : "ai-badge is-warning";
}

function ruleConfigurationKey(taskId) {
  return `audit-rule-configured:${taskId}`;
}

function demoOnlyKey(taskId) {
  return `audit-demo-only:${taskId}`;
}

function currentRuleRevision(task) {
  return task?.rule_generation?.ruleset_version || task?.rule_generation?.generated_at || "";
}

function populatePlatformTemplates() {
  const select = $("#platform-select");
  select.innerHTML = state.templates
    .map((template) => `<option value="${escapeHtml(template.id)}">${escapeHtml(template.name)} · ${escapeHtml(template.description)}</option>`)
    .join("");
  $("#common-rules").value = state.commonRules;
  state.activePlatformId = select.value;
  applySelectedPlatformTemplate();
}

function applySelectedPlatformTemplate() {
  const selected = state.templates.find((item) => item.id === $("#platform-select").value) || state.templates[0];
  if (selected) {
    $("#platform-rules").value = state.platformDrafts[selected.id] ?? selected.prompt ?? "";
    state.activePlatformId = selected.id;
  }
}

function openRuleModal({ dismissible = false } = {}) {
  $("#rule-modal").hidden = false;
  document.body.classList.add("modal-open");
  state.ruleModalDismissible = Boolean(
    dismissible && state.task?.rule_generation?.status === "ready" && currentRuleRevision(state.task)
  );
  const continueButton = $("#cancel-rule-config");
  continueButton.hidden = !state.ruleModalDismissible;
  continueButton.textContent = "确认信息并进入审核";
  state.sourceDirty = false;
  state.seedFallbackEligible = false;
  $("#use-seed-rules-button").hidden = true;
  const prefillText = state.task?.source_input?.raw_product_text || state.task?.example_input?.raw_product_text || "";
  if (!$("#product-raw-text").value.trim() && prefillText) {
    $("#product-raw-text").value = prefillText;
  }
  const platformId = state.task?.platform_config?.id;
  if (platformId && state.templates.some((item) => item.id === platformId)) {
    $("#platform-select").value = platformId;
    $("#platform-rules").value = state.task.platform_config.platform_rules || "";
    state.activePlatformId = platformId;
    state.platformDrafts[platformId] = $("#platform-rules").value;
    $("#common-rules").value = state.task.platform_config.common_rules || state.commonRules;
    $("#custom-rules").value = state.task.platform_config.custom_rules || "";
  }
  const snapshot = activeProfileSnapshot();
  renderProductProfilePreview({
    ...snapshot,
    sourceLabel: snapshot.profile ? "已保存的 AI 识别结果" : "AI 识别结果",
  });
  if (state.ruleModalDismissible) {
    const ruleCount = state.task?.rules?.length || 0;
    setGenerationFeedback("商品与规则已载入", `左侧已自动填充识别结果，并载入 ${ruleCount} 条审核规则；确认无误后进入审核。`, "success");
  } else {
    setGenerationFeedback("等待提交", "提交后依次执行：解析商品资料 → 编排规则 → 校验并保存。", "");
  }
  window.setTimeout(() => {
    const rawInput = $("#product-raw-text");
    rawInput.focus({ preventScroll: true });
    rawInput.setSelectionRange(0, 0);
    rawInput.scrollTo({ top: 0 });
    $("#rule-modal").scrollTo({ top: 0 });
  }, 30);
}

function closeRuleModal() {
  $("#rule-modal").hidden = true;
  document.body.classList.remove("modal-open");
  $("#reconfigure-rules").focus();
}

function setGenerationFeedback(stage, message, type = "") {
  const target = $("#generation-stage");
  target.textContent = stage;
  target.className = type ? `is-${type}` : "";
  $("#generation-message").textContent = message;
}

function joinFactParts(...parts) {
  return parts.map((item) => String(item ?? "").trim()).filter(Boolean).join(" · ");
}

const PROFILE_FIELD_LABELS = {
  brand: "品牌",
  name: "商品名称",
  category: "商品类目",
  sku: "内部编码",
  specifications: "规格",
  net_content: "净含量",
  ingredients: "配料",
  packaging: "包装方式",
  shooting_quantity: "拍摄数量",
  gifts: "赠品",
  shelf_life: "保质期",
  storage: "储存方式",
  origin: "产地",
  task_title: "任务标题",
  task_code: "任务编号",
  expected_filename: "交付文件名",
};

function profileFieldLabel(value) {
  const key = String(value || "").trim();
  return PROFILE_FIELD_LABELS[key] || key || "未命名字段";
}

function renderProductProfilePreview({
  profile,
  shootingBrief = {},
  unresolvedFields = [],
  conflicts = [],
  status = "",
  sourceLabel = "AI 识别结果",
} = {}) {
  const preview = $("#product-profile-preview");
  if (!profile || typeof profile !== "object") {
    preview.hidden = true;
    state.parsedProfile = null;
    state.shootingBrief = null;
    return;
  }

  state.parsedProfile = profile;
  state.shootingBrief = shootingBrief || {};
  const title = shootingBrief?.task_title || `${profileDisplayName(profile)}｜${$("#platform-select").selectedOptions[0]?.textContent?.split(" · ")[0] || "短视频"}成片审核`;
  const specification = (profile.specifications || [])
    .map((item) => joinFactParts(item.name, `${item.value || ""}${item.unit || ""}`))
    .filter(Boolean)
    .join("；");
  const packaging = joinFactParts(profile.packaging?.form, profile.packaging?.quantity);
  const shootingQuantity = profile.shooting_quantity?.value
    ? `${profile.shooting_quantity.value}${profile.shooting_quantity.unit || ""}`
    : "";
  const gifts = (profile.gifts || [])
    .map((item) => `${item.name}${item.quantity ? ` ×${item.quantity}` : ""}`)
    .join("；");
  const facts = [
    ["品牌", factValue(profile.brand) || "待确认"],
    ["商品名称", factValue(profile.name) || "待确认"],
    ["商品类目", factValue(profile.category) || "待确认"],
    ["内部编码", profile.sku || shootingBrief?.task_code || "未提供"],
    ["规格 / 含量", specification || factValue(profile.net_content) || "资料未提供"],
    ["包装方式", packaging || "资料未提供"],
    ["拍摄数量", shootingQuantity || "资料未提供"],
    ["配料", (profile.ingredients || []).join("、") || "资料未提供"],
    ["赠品", gifts || "无资料证明"],
    ["交付文件名", shootingBrief?.expected_filename || state.task?.submission?.expected_filename || "待确认"],
  ];

  $("#profile-source").textContent = sourceLabel;
  $("#profile-title").textContent = title;
  $("#profile-summary").textContent = profile.short_description || "已从任务原文提取商品事实和拍摄要求。";
  $("#profile-facts").innerHTML = facts
    .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join("");

  const sellingPoints = Array.isArray(profile.selling_points) ? profile.selling_points.filter(Boolean) : [];
  $("#profile-selling-points").innerHTML = sellingPoints.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("#profile-selling-section").hidden = !sellingPoints.length;

  const requirementGroups = [
    ["镜头", shootingBrief?.required_shots],
    ["动作", shootingBrief?.required_actions],
    ["字幕", shootingBrief?.required_copy],
    ["字幕规范", shootingBrief?.subtitle_requirements],
    ["声音", shootingBrief?.audio_requirements],
    ["剪辑", shootingBrief?.editing_requirements],
    ["文件", shootingBrief?.file_requirements],
  ];
  const requirements = requirementGroups.flatMap(([label, items]) =>
    (Array.isArray(items) ? items : []).filter(Boolean).map((item) => `${label}：${item}`)
  );
  if (!requirements.length && Array.isArray(profile.other_facts)) requirements.push(...profile.other_facts);
  const visibleRequirements = requirements.slice(0, 12);
  if (requirements.length > visibleRequirements.length) visibleRequirements.push(`另有 ${requirements.length - visibleRequirements.length} 项已写入全部任务规则`);
  $("#shooting-brief").innerHTML = visibleRequirements.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("#shooting-brief-section").hidden = !visibleRequirements.length;

  const requiredMissing = (unresolvedFields || []).filter((item) => item.required_before_audit === true);
  const optionalMissing = (unresolvedFields || []).filter((item) => item.required_before_audit !== true);
  const issueItems = [
    ...requiredMissing.map((item) => `${profileFieldLabel(item.field)}：${item.reason}`),
    ...conflicts.map((item) => `${profileFieldLabel(item.field)}：资料存在冲突（${(item.values || []).join(" / ")}）`),
    ...optionalMissing.map((item) => `${profileFieldLabel(item.field)}：${item.reason}；本次不作为硬性失败项`),
  ];
  $("#profile-issue-list").innerHTML = issueItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("#profile-issues").hidden = !issueItems.length;

  const ready = status === "ready" && !requiredMissing.length && !conflicts.length;
  const statusChip = $("#profile-status");
  statusChip.textContent = ready ? "规则可用" : "待核对";
  statusChip.className = `profile-status-chip${ready ? "" : " is-warning"}`;
  $("#profile-source-note").textContent = `${sourceLabel}；资料未提供的字段保持“待确认”，不会被模型编造成商品事实。`;
  preview.hidden = false;
}

function markRuleConfigurationDirty() {
  if (!state.task) return;
  state.sourceDirty = true;
  state.ruleModalDismissible = false;
  $("#cancel-rule-config").hidden = true;
  const preview = $("#product-profile-preview");
  if (!preview.hidden) {
    const chip = $("#profile-status");
    chip.textContent = "资料已修改";
    chip.className = "profile-status-chip is-stale";
    $("#profile-source-note").textContent = "当前展示的是上一次识别结果；请重新运行 AI 识别后再进入审核。";
  }
}

function handleDemoRuleConfiguration() {
  const example = state.task?.example_input || {};
  const rawExample = example.raw_product_text || state.task?.source_input?.raw_product_text || "";
  if (!rawExample) {
    setGenerationFeedback("当前任务没有示例资料", "请粘贴经理下发的商品信息与拍摄要求后再识别。", "warning");
    return;
  }
  $("#product-file").value = "";
  $("#product-file-name").textContent = "未选择附件";
  $("#product-raw-text").value = rawExample;
  $("#platform-select").value = example.platform_id || state.task?.platform_config?.id || "douyin";
  applySelectedPlatformTemplate();
  $("#custom-rules").value = example.custom_rules || state.task?.platform_config?.custom_rules || "";
  $("#product-raw-error").textContent = "";
  markRuleConfigurationDirty();
  state.seedFallbackEligible = true;
  $("#use-seed-rules-button").hidden = true;
  if (state.health?.ai_configured) {
    setGenerationFeedback("示例已载入", "正在使用真实 DeepSeek API 生成这条示例任务的规则。", "success");
    $("#rule-config-form").requestSubmit();
  } else {
    useSeedRulesAndContinue();
  }
}

function useSeedRulesAndContinue() {
  localStorage.setItem(ruleConfigurationKey(state.task.task_id), currentRuleRevision(state.task) || "seed-demo");
  localStorage.setItem(demoOnlyKey(state.task.task_id), "1");
  state.demoOnlySession = true;
  state.sourceDirty = false;
  syncRealUploadAvailability();
  const snapshot = activeProfileSnapshot();
  renderProductProfilePreview({ ...snapshot, sourceLabel: "项目内示例资料（非本次 AI 解析）" });
  state.ruleModalDismissible = Boolean(currentRuleRevision(state.task));
  const continueButton = $("#cancel-rule-config");
  continueButton.hidden = !state.ruleModalDismissible;
  continueButton.textContent = "确认示例信息并进入审核";
  setGenerationFeedback("已载入项目内示例规则", "左侧展示的是任务包预置资料；可继续一键演示，真实上传仍需完成真实 AI 规则生成。", "warning");
}

async function handleRuleGeneration(event) {
  event.preventDefault();
  const rawText = $("#product-raw-text").value.trim();
  if (rawText.length < 12) {
    $("#product-raw-error").textContent = "请至少填写商品名称、规格、数量或赠品等基础信息。";
    $("#product-raw-text").focus();
    return;
  }
  $("#product-raw-error").textContent = "";
  const button = $("#generate-rules-button");
  const demoButton = $("#rule-demo-button");
  button.disabled = true;
  demoButton.disabled = true;
  setGenerationFeedback("正在执行 AI 链路", "商品事实解析 → 平台与通用 Prompt 合并 → 规则编排 → JSON 校验与保存。", "loading");
  try {
    const formData = new FormData($("#rule-config-form"));
    const payload = await fetchJson(`/api/tasks/${encodeURIComponent(state.task.task_id)}/generate-rules`, {
      method: "POST",
      body: formData,
      timeoutMs: 210000,
    });
    state.task = payload.task;
    state.sourceDirty = false;
    renderTask(payload.task);
    renderProductProfilePreview({
      profile: payload.product_profile,
      shootingBrief: payload.shooting_brief,
      unresolvedFields: payload.unresolved_fields || [],
      conflicts: payload.conflicts || [],
      status: payload.generation?.status || "",
      sourceLabel: `${payload.generation?.model || "DeepSeek"} AI 识别结果`,
    });
    const requiredMissing = (payload.unresolved_fields || []).filter((item) => item.required_before_audit === true);
    const conflicts = payload.conflicts || [];
    if (payload.generation?.status !== "ready" || requiredMissing.length || conflicts.length) {
      state.ruleModalDismissible = false;
      $("#cancel-rule-config").hidden = true;
      const fields = requiredMissing.slice(0, 4).map((item) => item.field).join("、");
      const conflictCopy = conflicts.length ? `另有 ${conflicts.length} 处资料冲突需要核对。` : "";
      setGenerationFeedback("规则草稿已生成，暂未启用", `${fields ? `请在左侧补充：${fields}。` : ""}${conflictCopy}系统没有为缺失内容编造事实。`, "warning");
      return;
    }
    localStorage.setItem(ruleConfigurationKey(state.task.task_id), currentRuleRevision(payload.task));
    localStorage.removeItem(demoOnlyKey(state.task.task_id));
    state.demoOnlySession = false;
    state.sourceDirty = false;
    state.ruleModalDismissible = true;
    syncRealUploadAvailability();
    const continueButton = $("#cancel-rule-config");
    continueButton.hidden = false;
    continueButton.textContent = "确认信息并进入审核";
    setGenerationFeedback("AI 识别与规则生成已完成", `左侧已自动填充商品标题、基础信息和拍摄要求，共保存 ${payload.task.rules?.length || 0} 条规则；请核对后进入审核。`, "success");
  } catch (error) {
    setGenerationFeedback("规则生成失败", error.message, "error");
    $("#use-seed-rules-button").hidden = !state.seedFallbackEligible;
  } finally {
    button.disabled = false;
    demoButton.disabled = false;
  }
}

function renderTask(task) {
  const product = task.product || {};
  const submission = task.submission || {};
  const displayName = productDisplayName(product);
  $("#task-title").textContent = displayName;
  $("#task-id").textContent = task.task_id;
  $("#task-id-input").value = task.task_id;
  const coverUrl = task.media_urls?.product_images?.[0] || "";
  const cover = $("#task-cover");
  if (coverUrl) cover.src = coverUrl;
  else cover.removeAttribute("src");
  cover.alt = coverUrl ? `${displayName}商品参考图` : "当前商品未提供参考图";
  cover.closest(".task-cover-wrap").hidden = !coverUrl;
  $("#filename-helper").textContent = `要求文件名：${submission.expected_filename || "请按任务单命名"}`;

  const facts = [
    ["规格", product.unit_spec?.value || "待确认"],
    [
      "拍摄数量",
      product.shooting_quantity?.value
        ? `${product.shooting_quantity.value}${product.shooting_quantity.unit || ""}`
        : "待确认",
    ],
    ["赠品", product.gift?.name ? `${product.gift.name} x${product.gift.quantity || 1}` : "无"],
    ["合规提示", product.mandatory_disclaimer || "按任务单"],
  ];
  if (task.reference_media_state?.active === false) {
    facts.push(["视觉参考", "旧商品参考图已停用"]);
  }
  $("#task-facts").innerHTML = facts
    .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join("");

  const rules = task.rules || [];
  $("#rule-count").textContent = `${rules.length} 项规则`;
  const priorities = task.rule_summary?.top_priorities || [];
  const priorityItems = priorities.length
    ? priorities.slice(0, 6).map((item) => ({ title: item.title, reason: item.reason }))
    : rules.filter((rule) => rule.severity === "blocker").slice(0, 6).map((rule) => ({ title: rule.title || rule.description, reason: rule.source }));
  $("#task-rules").innerHTML = priorityItems
    .map((item, index) => `
      <div class="rule-item">
        <span class="rule-index">${String(index + 1).padStart(2, "0")}</span>
        <span><strong>${escapeHtml(item.title)}</strong>${item.reason ? `<small>${escapeHtml(item.reason)}</small>` : ""}</span>
      </div>`)
    .join("");
  const groups = { platform: "平台专属", common: "通用规则", product_fact: "商品事实", custom: "任务补充" };
  $("#all-task-rules").innerHTML = rules
    .map((rule) => `<p><span>${escapeHtml(groups[rule.group] || rule.category || "规则")}</span><strong>${escapeHtml(rule.title || rule.description)}</strong></p>`)
    .join("");
}

function bindEvents() {
  $("#video-file").addEventListener("change", (event) => setSelectedFile(event.target.files?.[0] || null));
  $("#product-file").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    $("#product-file-name").textContent = file ? `${file.name} · ${formatBytes(file.size)}` : "未选择附件";
    markRuleConfigurationDirty();
  });
  $("#platform-select").addEventListener("change", () => {
    if (state.activePlatformId) state.platformDrafts[state.activePlatformId] = $("#platform-rules").value;
    applySelectedPlatformTemplate();
    markRuleConfigurationDirty();
  });
  for (const selector of ["#product-raw-text", "#platform-rules", "#common-rules", "#custom-rules"]) {
    $(selector).addEventListener("input", markRuleConfigurationDirty);
  }
  $("#rule-config-form").addEventListener("submit", handleRuleGeneration);
  $("#rule-demo-button").addEventListener("click", handleDemoRuleConfiguration);
  $("#use-seed-rules-button").addEventListener("click", useSeedRulesAndContinue);
  $("#reconfigure-rules").addEventListener("click", () => openRuleModal({ dismissible: true }));
  $("#cancel-rule-config").addEventListener("click", () => {
    if (state.ruleModalDismissible && !state.sourceDirty) closeRuleModal();
  });
  $("#remove-file").addEventListener("click", () => setSelectedFile(null));
  $("#audit-form").addEventListener("submit", handleUploadAudit);
  $("#demo-button").addEventListener("click", handleDemoAudit);
  $("#back-button").addEventListener("click", showSubmissionView);
  $("#print-button").addEventListener("click", () => window.print());
  $("#dismiss-error").addEventListener("click", () => { $("#error-banner").hidden = true; });
  document.addEventListener("keydown", trapRuleModalFocus);

  const zone = $("#upload-zone");
  for (const eventName of ["dragenter", "dragover"]) {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.add("is-dragging");
    });
  }
  for (const eventName of ["dragleave", "drop"]) {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.remove("is-dragging");
    });
  }
  zone.addEventListener("drop", (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) setSelectedFile(file);
  });
}

function trapRuleModalFocus(event) {
  const modal = $("#rule-modal");
  if (modal.hidden) return;
  if (event.key === "Escape" && state.ruleModalDismissible) {
    event.preventDefault();
    closeRuleModal();
    return;
  }
  if (event.key !== "Tab") return;
  const focusable = [...modal.querySelectorAll("button:not([disabled]):not([hidden]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary")]
    .filter((element) => element.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function setSelectedFile(file) {
  state.selectedFile = file;
  state.fileMeta = null;
  $("#video-error").textContent = "";
  if (!file) {
    $("#video-file").value = "";
    $("#file-preview").hidden = true;
    return;
  }
  $("#file-preview").hidden = false;
  $("#file-name").textContent = file.name;
  $("#file-meta").textContent = `${formatBytes(file.size)}，正在读取画面信息`;
  inspectBrowserMetadata(file);
}

function inspectBrowserMetadata(file) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  video.preload = "metadata";
  video.onloadedmetadata = () => {
    state.fileMeta = {
      duration: Number.isFinite(video.duration) ? video.duration : null,
      width: video.videoWidth,
      height: video.videoHeight,
    };
    const duration = state.fileMeta.duration ? `${state.fileMeta.duration.toFixed(1)} 秒` : "时长未知";
    $("#file-meta").textContent = `${formatBytes(file.size)}，${duration}，${video.videoWidth}x${video.videoHeight}`;
    URL.revokeObjectURL(url);
  };
  video.onerror = () => {
    $("#file-meta").textContent = `${formatBytes(file.size)}，浏览器无法预读，后台仍会尝试分析`;
    URL.revokeObjectURL(url);
  };
  video.src = url;
}

function validateForm(requireFile) {
  let valid = true;
  if (requireFile && !state.selectedFile) {
    $("#video-error").textContent = "请选择一个 MP4 成片。";
    valid = false;
  } else if (state.selectedFile && !state.selectedFile.name.toLowerCase().endsWith(".mp4")) {
    $("#video-error").textContent = "当前 Demo 只接受 MP4 文件。";
    valid = false;
  } else {
    $("#video-error").textContent = "";
  }
  if (!valid) $("#video-file").focus();
  return valid;
}

async function handleUploadAudit(event) {
  event.preventDefault();
  if (state.demoOnlySession) {
    openRuleModal();
    setGenerationFeedback("真实上传已暂停", "当前会话使用项目内示例规则。请重新生成本次任务规则后再上传员工成片。", "warning");
    return;
  }
  if (!validateForm(true)) return;
  const formData = new FormData($("#audit-form"));
  formData.set("video", state.selectedFile, state.selectedFile.name);
  await runAudit("/api/audit", { method: "POST", body: formData, timeoutMs: 600000 }, false);
}

async function handleDemoAudit() {
  if (!state.task) return;
  const params = new URLSearchParams({
    task_id: state.task.task_id,
    employee_note: $("#employee-note").value.trim(),
  });
  await runAudit(
    "/api/audit/demo",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: params,
      timeoutMs: 180000,
    },
    true,
  );
}

async function runAudit(url, options, demoMode) {
  setLoading(true, demoMode);
  try {
    const payload = await fetchJson(url, options);
    renderResult(payload.result);
  } catch (error) {
    setLoading(false);
    showSubmissionView();
    showError(error.message);
  }
}

function setLoading(isLoading, demoMode = false) {
  if (isLoading) $("#error-banner").hidden = true;
  $("#submission-view").hidden = isLoading;
  $("#result-view").hidden = true;
  $("#loading-view").hidden = !isLoading;
  $("#submit-button").disabled = isLoading;
  $("#demo-button").disabled = isLoading;
  $("#loading-copy").textContent = demoMode
    ? "正在读取内置成片：本地预检、动态抽帧、参考图证据和规则判定均实时执行。"
    : "先执行文件与媒体预检，再生成分散证据帧并按任务规则汇总结论。";
}

function showSubmissionView() {
  $("#submission-view").hidden = false;
  $("#loading-view").hidden = true;
  $("#result-view").hidden = true;
  $("#submit-button").disabled = false;
  $("#demo-button").disabled = false;
  syncRealUploadAvailability();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function syncRealUploadAvailability() {
  const submitButton = $("#submit-button");
  const hint = $("#submission-mode-hint");
  if (!submitButton || !hint) return;
  submitButton.disabled = state.demoOnlySession;
  submitButton.title = state.demoOnlySession ? "请先重新生成本次任务规则" : "";
  hint.textContent = state.demoOnlySession
    ? "当前使用项目内示例规则，仅开放一键演示；重新生成本次任务规则后可上传员工成片。"
    : "一键演示会使用任务包内置成片，运行同一套本地预检、动态抽帧和判定链路。";
  hint.classList.toggle("is-warning", state.demoOnlySession);
}

function showError(message) {
  $("#error-message").textContent = message;
  const banner = $("#error-banner");
  banner.hidden = false;
  banner.scrollIntoView({ block: "center", behavior: "smooth" });
  banner.focus({ preventScroll: true });
}

function renderResult(result) {
  $("#submission-view").hidden = true;
  $("#loading-view").hidden = true;
  $("#result-view").hidden = false;
  $("#submit-button").disabled = false;
  $("#demo-button").disabled = false;
  syncRealUploadAvailability();

  const decision = $("#decision-panel");
  decision.className = "decision-panel";
  if (result.overall_status === "ready") decision.classList.add("is-ready");
  if (result.overall_status === "needs_review") decision.classList.add("is-review");
  $("#result-title").textContent = result.decision.title;
  $("#decision-note").textContent = result.decision.note;

  const failed = result.checks.filter((item) => item.status === "fail");
  const review = result.checks.filter((item) => item.status === "review");
  const evidenceReview = review.filter((item) => reviewKind(item) === "evidence_assisted");
  const manualReview = review.filter((item) => reviewKind(item) !== "evidence_assisted");
  const evidenceReviewGroups = groupReviewChecks(evidenceReview, "evidence_assisted");
  const manualReviewGroups = groupReviewChecks(manualReview, "manual");
  const reviewGroups = [...evidenceReviewGroups, ...manualReviewGroups];
  const passed = result.checks.filter((item) => item.status === "pass");
  $("#fail-count").textContent = failed.length;
  $("#review-count").textContent = review.length;
  const reviewBreakdown = result.summary.review_breakdown || {};
  $("#review-count-detail").textContent = Number.isFinite(reviewBreakdown.evidence_assisted)
    ? `${reviewBreakdown.evidence_assisted} 证据 · ${reviewBreakdown.unavailable || 0} 能力缺口 · ${reviewBreakdown.manual_subjective || 0} 主观 · 合并 ${reviewGroups.length} 组`
    : `${evidenceReviewGroups.length} 证据组 · ${manualReviewGroups.length} 人工组`;
  $("#review-count").title = reviewGroups.length === review.length ? "" : `${review.length} 条原始规则已合并为 ${reviewGroups.length} 个复核组`;
  $("#pass-count").textContent = passed.length;
  $("#pass-summary-count").textContent = `${passed.length} 项`;

  const media = result.media || {};
  const ruleScope = result.rule_scope || {};
  renderResultSource(result);
  const assistedCopy = result.summary.evidence_assisted
    ? `，另 ${result.summary.evidence_assisted} 项获本地证据辅助`
    : "";
  $("#result-context").innerHTML = [
    `<span><strong>任务：</strong>${escapeHtml(result.product_title)}</span>`,
    `<span><strong>文件：</strong>${escapeHtml(result.original_filename)}</span>`,
    `<span><strong>规格：</strong>${escapeHtml(formatMediaSummary(media))}</span>`,
    `<span><strong>检查范围：</strong>${escapeHtml(ruleScope.task_rules ?? "-")} 条任务规则 + ${escapeHtml(ruleScope.local_preflight_checks ?? "-")} 项本地预检</span>`,
    `<span><strong>自动结论：</strong>${escapeHtml(result.summary.automatic)}/${escapeHtml(result.checks.length)} 项（${escapeHtml(result.summary.automation_rate)}%）${escapeHtml(assistedCopy)}</span>`,
  ].join("");

  renderPreflight(result.preflight || {});
  renderChecks("#fail-list", failed, "当前没有需要立即修改的确定性问题。");
  renderChecks("#evidence-review-list", evidenceReviewGroups, "当前没有需要证据辅助复核的项目。");
  renderChecks("#manual-review-list", manualReviewGroups, "当前没有必须由人工判断的项目。");
  $("#evidence-review-section").hidden = evidenceReviewGroups.length === 0;
  $("#manual-review-section").hidden = manualReviewGroups.length === 0;
  renderChecks("#pass-list", passed, "暂无已通过项目。");

  const frames = media.frames || [];
  $("#frame-strip").innerHTML = frames.length
    ? frames.map((frame, index) => {
        const url = typeof frame === "string" ? frame : frame.url;
        const timestamp = typeof frame === "string" || frame.timestamp_seconds == null ? `关键帧 ${index + 1}` : formatTimestamp(frame.timestamp_seconds);
        const loading = index < 6 ? "eager" : "lazy";
        return `<figure><a class="frame-media" href="${escapeHtml(url)}" target="_blank" rel="noopener" aria-label="查看 ${escapeHtml(timestamp)} 的原始证据帧"><img src="${escapeHtml(url)}" alt="成片证据帧 ${index + 1}，时间 ${escapeHtml(timestamp)}" loading="${loading}" decoding="async"></a><figcaption>${escapeHtml(timestamp)}</figcaption></figure>`;
      }).join("")
    : '<p class="empty-result">未能生成关键帧，请展开原视频查看。</p>';
  $("#result-video").src = media.video_url || "";
  $("#honesty-note").textContent = result.honesty_note;
  const limits = result.technical_limits || [];
  $("#technical-limit-list").innerHTML = limits.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("#technical-limits").hidden = !limits.length;
  window.scrollTo({ top: 0, behavior: "smooth" });
  $("#result-title").setAttribute("tabindex", "-1");
  $("#result-title").focus();
}

function renderResultSource(result) {
  const source = result.rule_source || {};
  const badge = $("#result-source-badge");
  const usesSeed = source.seed_fallback === true || source.mode === "verified_seed_fallback";
  if (result.sample_mode) {
    badge.textContent = usesSeed ? "一键演示 · 项目示例规则" : "一键演示 · 当前 AI 规则";
    badge.className = `result-source-badge ${usesSeed ? "is-seed" : "is-demo"}`;
    return;
  }
  if (usesSeed) {
    badge.textContent = "员工真实上传 · 项目示例规则";
    badge.className = "result-source-badge is-seed";
    return;
  }
  badge.textContent = "员工真实上传 · 当前 AI 规则";
  badge.className = "result-source-badge is-real";
}

function renderPreflight(preflight) {
  const panel = $("#preflight-panel");
  panel.className = `preflight-panel is-${escapeHtml(preflight.status || "review")}`;
  $("#preflight-title").textContent = preflight.title || "本地预检已完成";
  $("#preflight-items").innerHTML = (preflight.items || [])
    .map((item) => `
      <div class="preflight-item is-${escapeHtml(item.status)}">
        <span>${escapeHtml(item.label)}</span>
        <strong>${escapeHtml(item.status === "pass" ? "通过" : item.status === "fail" ? "未通过" : "需关注")}</strong>
        <small>${escapeHtml(item.detail)}</small>
      </div>`)
    .join("");
}

function reviewKind(item) {
  if (item.review_kind === "evidence_assisted") return "evidence_assisted";
  if (["manual_subjective", "unavailable", "manual"].includes(item.review_kind)) return item.review_kind;
  return item.method && item.method !== "需人工确认" ? "evidence_assisted" : "unavailable";
}

function groupReviewChecks(items, groupKind) {
  const bucketFor = (item) => {
    if (["product", "shot_action"].includes(item.category)) return "画面与商品";
    if (["subtitle", "subtitle_audio"].includes(item.category)) return "字幕与内容表达";
    if (["audio", "editing"].includes(item.category)) return "声音与剪辑";
    return item.category_label || item.category || "其他";
  };
  const groups = new Map();
  for (const item of items) {
    const key = bucketFor(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.entries()].map(([category, group]) => {
    if (group.length === 1) return group[0];
    const evidence = `${group.length} 项仍需复看：${group.map((item) => item.title).join("、")}`;
    const suggestions = "展开下方明细，按每一项证据完成一次集中复看。";
    return {
      ...group[0],
      id: group.map((item) => item.id).join(","),
      title: `${category}复核（${group.length}项）`,
      evidence,
      suggestion: suggestions,
      category_label: category,
      review_kind: groupKind,
      grouped: true,
      grouped_items: group,
    };
  });
}

function renderChecks(listSelector, items, emptyMessage) {
  const list = $(listSelector);
  list.innerHTML = items.length ? items.map(renderCheckCard).join("") : `<p class="empty-result">${escapeHtml(emptyMessage)}</p>`;
}

function renderCheckCard(item) {
  const kind = item.status === "review" ? reviewKind(item) : "";
  const labels = {
    fail: "需要修改",
    review: kind === "evidence_assisted" ? "证据待确认" : "人工判断",
    pass: "已通过",
  };
  const suggestion = item.status === "pass" ? "" : `
    <div class="check-detail-row is-action">
      <span>修改</span>
      <p>${escapeHtml(item.suggestion)}</p>
    </div>`;
  const groupedDetails = item.grouped && item.grouped_items?.length ? `
    <details class="grouped-check-details">
      <summary>展开 ${item.grouped_items.length} 项复核明细</summary>
      <div>
        ${item.grouped_items.map((detail) => `
          <section>
            <strong>${escapeHtml(detail.title)}</strong>
            <p>${escapeHtml(detail.evidence)}</p>
            <small>${escapeHtml(detail.suggestion)}</small>
          </section>`).join("")}
      </div>
    </details>` : "";
  return `
    <article class="check-card is-${escapeHtml(item.status)}${kind ? ` is-${escapeHtml(kind)}` : ""}">
      <div class="check-body">
        <h4>${escapeHtml(item.title)}</h4>
        <div class="check-detail-row">
          <span>证据</span>
          <p>${escapeHtml(item.evidence)}</p>
        </div>
        ${suggestion}
        ${groupedDetails}
      </div>
      <aside class="check-status" aria-label="审核状态">
        <strong>${escapeHtml(labels[item.status] || item.status)}</strong>
        <small>${escapeHtml(item.category_label)}</small>
      </aside>
    </article>`;
}

function formatTimestamp(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "大小未知";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function formatMediaSummary(media) {
  const duration = media.duration_seconds == null ? "时长未知" : `${media.duration_seconds}秒`;
  const dimensions = media.width && media.height ? `${media.width}x${media.height}` : "尺寸未知";
  const audio = media.audio_present ? `有音轨（${media.audio_codec || "未知编码"}）` : "未检测到音轨";
  return `${duration}，${dimensions}，${audio}`;
}

document.addEventListener("DOMContentLoaded", initialize);
