# LifeOS（v0.5.0）

**LifeOS** 是一款面向个人与创作者的本机优先、跨 AI 个人记忆与决策辅助系统。用户逐条确认记忆，并分别控制模型对话权限与本机 CLI / MCP 工具读取权限，支持发送前预览与一键撤销。

## 项目简介

- **解决什么问题**：个人在多款 AI 工具间切换时，长期信息割裂，AI 记不住用户的技能、目标、偏好以及时间与现金流约束，难以围绕真实个人状态持续辅助决策；同时将私人资料直接交给云端模型存在权限失控与隐私外泄风险。
- **怎么做的**：优先落地底层「模型无关的受控个人记忆底座」，让用户在本机 SQLite 中分类管理长期记忆并按条目精细授权，搭配本机自然语音交互入口，并内置独立虚构案例页演练完整的授权、更新、跨工具读取与撤销闭环；后续将在此底座上接入多 Agent 平行推演能力。
- **用了哪些技术**：Node.js 24 + TypeScript、本机 SQLite（个人库与调用审计库分离）、MCP（Model Context Protocol）与 CLI 双端协议、独立 PCM 本机语音识别与合成（Whisper small + VoxCPM2）；对话层采用模型无关设计，当前已接入 DeepSeek 官方对话与搜索 API，架构支持后续扩展接入任意主流大模型 API。
- **当前进度（v0.5.0）**：已完成个人长期记忆库、调用审计、CLI/MCP 双端同源验证、本机连续语音交互、联网检索与虚构案例比赛演示闭环；`npm run check` 与 33 项离线自动化测试全部通过。每周开发记录见 [每周进度（PROGRESS.md）](PROGRESS.md)。

## 仓库关键成果导航

| 模块 | 路径 | 说明 |
| --- | --- | --- |
| 个人长期记忆与调用审计 | [src/core/personal.ts](src/core/personal.ts) · [src/core/activity.ts](src/core/activity.ts) | 本机 SQLite 个人记忆库与最近 50 次调用审计记录（权限逐条管控、即时收回） |
| 记忆检索与预算控制 | [src/core/memory.ts](src/core/memory.ts) · [src/core/context.ts](src/core/context.ts) · [src/inference/runtime.ts](src/inference/runtime.ts) | 相关性排序、一跳关联隔离、上下文预算控制与防未授权回流 |
| 跨 AI 工具协议接口 | [src/adapters/cli.ts](src/adapters/cli.ts) · [src/adapters/mcp.ts](src/adapters/mcp.ts) | 标准 CLI 与 MCP（stdio）适配器，支持默认虚构样例与 `--personal` 授权个人库 |
| 本机语音与记忆管理前端 | [studio/server.mjs](studio/server.mjs) · [studio/profile.js](studio/profile.js) · [studio/README.md](studio/README.md) | 4319 主界面、分类记忆管理、发送前预览、连续语音对话与官方联网搜索 |
| 虚构案例比赛演示页 | [src/stage/handler.ts](src/stage/handler.ts) · [web/stage/index.html](web/stage/index.html) | 独立虚构数据库，离线演示授权、更新、双端读取与撤销全流程 |
| 固定音色与白名单打包 | [VOICE.md](VOICE.md) · [studio/package_release.mjs](studio/package_release.mjs) | 固定参考音色校验记录、音频依赖检查与白名单干净交付脚本 |
| 版权声明 | [LICENSE](LICENSE) | `CC-Diary` 保留所有权利（源码可见，未经书面许可禁止商用与再分发） |

## 快速启动

使用 Node.js 24.2 或更高版本。在仓库根目录运行以下命令：

```sh
npm ci
npm run local
```

打开 [LifeOS 本机页面](http://127.0.0.1:4319/)，可离线管理记忆和运行双端验证。退出时按 Ctrl+C。

需要云端对话时，复制 `.env.example` 为 `.env`，填入自己的 API 密钥（当前默认支持 DeepSeek），运行 `npm start`。发送问题会使用 API 额度。没有本机语音环境时使用文字与字幕。配音配置见 [固定音色记录](VOICE.md)，操作说明见 [使用指南](studio/README.md)。

## 本地验收

1. 在记忆面板新增一条虚构目标，默认仅本机可见。
2. 打开「AI 连接与授权」，验证 CLI 和 MCP 都无法读取。允许本机工具访问后再次验证，两端应返回同一条记忆。
3. 修改内容、确认保存，再验证两端读到了更新。收回授权后应拒绝新读取。
4. 运行 `npm run check` 与 `npm test` 验证类型检查与离线自动化测试。

当前快照仍包含独立的虚构案例页。个人库为明文 SQLite，切勿提交个人资料、运行环境、密钥或音频。仅适合本机使用。

## 团队协作

从 `main` 创建功能分支，一次提交只解决一个问题。提交前运行 `npm run check` 和 `npm test`，通过 Pull Request 说明改动和测试结果。使用虚构测试数据。
