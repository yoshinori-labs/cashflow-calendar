# 开发规范

- 开始前阅读 README、docs/development-status.md、docs/requirements.md 和 docs/roadmap.md。
- 以当前版本范围为准。财务领域逻辑使用独立 TypeScript 模块，保持与 React、IndexedDB 解耦。
- 使用整数日元和东京民用日期。实际余额由已完成的交易决定，预测和负债各自建模。
- 财务信息由用户手动输入并保存在浏览器。提交中仅使用虚构测试数据。
- 每次交付运行 pnpm test 和 pnpm build，更新 CHANGELOG.md 与开发状态，提交 Git。
- 使用普通 Git 历史迁移到 Codex Cloud 或 Local。保护原始 bundle 和已有分支。
- PWA 版本以 package.json 为准，四段修订号使用 npm 构建元数据表示。构建同步生成应用版本、HTML、发布清单和 Service Worker。保留版本与资源 MIME 校验、恢复入口和离线回退。
- 打开表单、存在未保存内容或 IndexedDB 正在写入时禁止刷新更新。新版本完整缓存后等待激活，只重新加载主动确认且仍可安全更新的页面。保护其他标签页所需的旧资源。
- 仅清理确定属于现金流日历、可安全删除的程序缓存。更新不得清除 IndexedDB 财务数据。发布前用不同的生产构建验证更新、离线和数据保留。
- 新增持久化数据时同步更新备份格式、验证规则和回归测试。导入先预览并确认，写入必须原子提交。真实账本不得进入 Git、测试、日志或分析服务。
