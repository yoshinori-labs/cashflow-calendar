# 开发规范

- 开始前阅读 README、docs/development-status.md、docs/requirements.md 和 docs/roadmap.md。
- 以当前版本范围为准。财务领域逻辑使用独立 TypeScript 模块，保持与 React、IndexedDB 解耦。
- 使用整数日元和东京民用日期。实际余额由已完成的交易决定，预测和负债各自建模。
- 财务信息由用户手动输入并保存在浏览器。提交中仅使用虚构测试数据。
- 每次交付运行 pnpm test 和 pnpm build，更新 CHANGELOG.md 与开发状态，提交 Git。
- 使用普通 Git 历史迁移到 Codex Cloud 或 Local。保护原始 bundle 和已有分支。
