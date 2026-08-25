# 试错记录 01a03815-3c37-7443-ba2a-bd4662d5fa23

## 目标

尝试设计一个面向 AI 与 Agent 的插件：接收结构化文本，将其转换为可交互的 React Flow 节点演示图。

## 初始设想

- 输入由 AI 或 Agent 生成的结构化文本。
- 将步骤、条件、分支和依赖关系解析为节点与连线。
- 使用 React Flow 渲染可缩放、拖拽和查看的流程图。
- 后续支持主题、自动布局、节点详情、导出图片与 JSON。

## 初步数据流

```text
Structured text
      ↓
Schema validation
      ↓
Node and edge mapping
      ↓
Automatic layout
      ↓
React Flow rendering
```

## 首轮需要验证的问题

1. 输入格式采用 JSON、YAML，还是对 Markdown 定义一套简单语法。
2. 如何让模型稳定生成符合约束的节点与连线。
3. 遇到缺失节点、重复 ID 或循环依赖时如何提示和修复。
4. 自动布局使用 Dagre、ELK，还是由插件自行计算。
5. 插件以 npm 包、独立网页、MCP 工具或 Codex 插件的形式交付。

## 当前结果

- 已创建正式项目仓库 `fo9c3a/agent-flow-studio`。
- 已确定项目定位：将结构化 AI 输出转换为交互式 React Flow 图。
- 尚未确定最终输入协议和插件载体，需要通过最小原型继续验证。

## 下一步

先制作一个最小可运行原型：读取本地 JSON，校验 `nodes` 与 `edges`，然后在 React Flow 中完成自动布局和渲染。
