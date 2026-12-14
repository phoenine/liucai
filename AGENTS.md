# AGENTS.md — 六彩 Liucai

Chrome 网页高亮、批注与辅助理解扩展（Manifest V3）。本地优先：核心功能不依赖登录；Supabase 同步与 AI 为可选能力。

## 常用命令

```bash
npm run typecheck     # tsc --noEmit
npm test              # node --test tests/*.test.ts
npm run build         # 产出 dist/，供 chrome://extensions 加载已解压的扩展程序
npm run package       # 打包扩展
```

提交前至少跑 `npm run typecheck && npm test && npm run build`。

## 目录

| 目录 | 职责 |
| --- | --- |
| `src/content/` | content script：选区意图、高亮 DOM、工具条、侧栏 UI |
| `src/storage/` | Dexie/IndexedDB 持久层与 storageClient |
| `src/sync/` | Supabase 同步与合并 |
| `src/ai/` | AI 解释、请求注册与流式响应 |
| `src/settings/` | LLM 设置、站点偏好 |
| `src/shared/` | 类型、消息协议、偏好（**跨端共享契约放这里**） |
| `src/background.ts`、`src/popup.tsx`、`src/options.tsx` | 入口页 |
| `tests/` | 与源码同名的 `*.test.ts` |
| `supabase/` | 本地 schema 与迁移 |

## 约定

- 跨端/C 端共享的契约（类型、接口签名、消息协议）写在源码里，通常是 `src/shared/types.ts` 和 `src/shared/messages.ts`。
- 本地优先：离线、AI 不可用时不能破坏已有的阅读、保存、恢复能力。
- 新的逻辑（选区、存储、同步、状态机）要补 `tests/*.test.ts`。
- 不提交 `dist/`、`artifacts/`、`node_modules/`、`.env*`。
- 改动保持单一职责，不要顺手重构无关模块；未经授权不要改动 schema/迁移或推送远端。
