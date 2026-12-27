# LifeOS（v0.5.0）· 个人决策推演沙盘与受控记忆底座

**LifeOS** 是面向个人与创作者的 **AI × Business 决策推演沙盘**：用本机数字分身承载用户的技能、现金流与时间约束，通过 **多 Agent 平行推演** 对比不同商业选择的收益与风险，并由 **真实结果回流** 持续校准结论；底层以**模型无关的受控跨 AI 个人记忆库**（逐条授权、发送前预览、CLI/MCP 双端共享与一键撤销）作为隐私与数据支撑。

## 项目简介

- **解决什么问题**：个人与自由职业者在面对“要不要全职创业/扩品/换赛道”等高风险决策时，缺乏基于自身真实约束（技能、现金流、时间预算）的量化推演工具；同时多款 AI 工具间记忆割裂，直接把私人经营数据交给云端模型存在权限失控风险。
- **怎么做的**：
  1. **主线 · 决策推演沙盘**：以授权后的个人约束作为数字分身输入，运行「稳健现金流 / 产品杠杆 / 激进扩张」多 Agent 平行推演，输出可展开对比的收益预期、时间与现金流占用、风险红线与建议动作；当真实订单/转化数据回流更新后，三条分支结论实时联动重算。
  2. **底座 · 受控个人记忆库**：本机 SQLite 存储个人记忆与独立调用审计日志，支持逐条确认、按工具分权（模型对话 vs 本机 CLI/MCP）、发送前预览与一键收回。
- **用了哪些技术**：Node.js 24 + TypeScript、本机 SQLite（个人库与调用审计库隔离）、多 Agent 规则推演引擎、MCP（Model Context Protocol）与 CLI 双端协议、独立 PCM 本机语音识别与合成（Whisper small + VoxCPM2）；模型层采用模型无关设计，现已接入 DeepSeek 官方对话与搜索 API，支持扩展接入任意主流大模型 API。
- **当前进度（v0.5.0）**：已完成**多 Agent 平行推演器（`src/simulation/`）与案例页平行分支对比雏形**、个人长期记忆库与调用审计、CLI/MCP 双端同源验证与本机语音前端；`npm run check` 与全部离线自动化测试全通过。每周进展见 [每周进度（PROGRESS.md）](PROGRESS.md)。

## 仓库关键成果导航

| 模块 | 路径 | 说明 |
| --- | --- | --- |
| 多 Agent 平行推演器 | [src/simulation/engine.ts](src/simulation/engine.ts) · [src/simulation/engine.test.ts](src/simulation/engine.test.ts) | 输入已授权个人约束，并行输出 3 条商业分支的收益/风险/时间与现金流对比，支持真实结果回流重算 |
| 决策沙盘案例演示页 | [src/stage/handler.ts](src/stage/handler.ts) · [web/stage/index.html](web/stage/index.html) · [web/stage/stage.js](web/stage/stage.js) | 独立虚构数据库，完整演示「记忆授权 → 多 Agent 平行推演 → 回填真实数据重算 → 双端验证 → 一键撤销」 |
| 个人长期记忆与调用审计 | [src/core/personal.ts](src/core/personal.ts) · [src/core/activity.ts](src/core/activity.ts) | 本机 SQLite 个人记忆库与最近 50 次调用审计记录（权限逐条管控、即时收回） |
| 记忆检索与预算控制 | [src/core/memory.ts](src/core/memory.ts) · [src/core/context.ts](src/core/context.ts) · [src/inference/runtime.ts](src/inference/runtime.ts) | 相关性排序、一跳关联隔离、上下文预算控制与防未授权回流 |
| 跨 AI 工具协议接口 | [src/adapters/cli.ts](src/adapters/cli.ts) · [src/adapters/mcp.ts](src/adapters/mcp.ts) | 标准 CLI 与 MCP（stdio）适配器，支持默认虚构样例与 `--personal` 授权个人库 |
| 本机语音与记忆管理前端 | [studio/server.mjs](studio/server.mjs) · [studio/profile.js](studio/profile.js) · [studio/README.md](studio/README.md) | 4319 主界面、分类记忆管理、发送前预览、连续语音对话与官方联网搜索 |
| 固定音色与白名单打包 | [VOICE.md](VOICE.md) · [studio/package_release.mjs](studio/package_release.mjs) | 固定参考音色校验记录、音频依赖检查与白名单干净交付脚本 |
| 版权声明 | [LICENSE](LICENSE) | `CC-Diary` 保留所有权利（源码可见，未经书面许可禁止商用与再分发） |

## 快速启动

使用 Node.js 24.2 或更高版本。在仓库根目录运行以下命令：

```sh
npm ci
npm run local
```

- 打开 [LifeOS 本机页面](http://127.0.0.1:4319/)：离线管理个人记忆、运行 CLI/MCP 双端验证。
- 打开 [决策推演沙盘演示页](http://127.0.0.1:4319/stage/)：体验授权记忆 → 3 条多 Agent 平行分支对比 → 更新付费人数（真实结果回流）→ 一键撤销。退出时按 Ctrl+C。

需要云端对话时，复制 `.env.example` 为 `.env`，填入自己的 API 密钥（当前默认支持 DeepSeek），运行 `npm start`。发送问题会使用 API 额度。没有本机语音环境时使用文字与字幕。配音配置见 [固定音色记录](VOICE.md)，操作说明见 [使用指南](studio/README.md)。

## 本地验收

1. 打开 `/stage/` 案例页，未授权时查看 3 条平行分支均提示约束缺失；点击「授权使用这三条记忆」后，3 个 Agent 分支立刻给出收益与风险对比。
2. 点击「核实付费人数」输入 8 或 14（模拟真实结果回流），观察 3 条平行分支的收益预期、红线预警与推荐分支实时联动变化。
3. 点击「运行双端验证」，核对 CLI 与 MCP 读到同一版本记录；点击「撤销授权」后，两端立即拒绝读取且分支回退。
4. 运行 `npm run check` 与 `npm test` 验证类型检查与全部离线自动化测试。

当前快照仍包含独立的虚构案例页。个人库为明文 SQLite，切勿提交个人资料、运行环境、密钥或音频。仅适合本机使用。

## 团队协作

从 `main` 创建功能分支，一次提交只解决一个问题。提交前运行 `npm run check` 和 `npm test`，通过 Pull Request 说明改动和测试结果。使用虚构测试数据。
