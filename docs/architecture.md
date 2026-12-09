# 技术架构

- src/main.tsx 渲染余额设置、月历、月度统计和日期详情，持有选中日期、可见月份和表单状态。
- src/calendar.ts 提供纯日期函数。当前东京日期通过 Intl 获取，历格运算使用 UTC 避免依赖设备设置。
- src/finance.ts 提供纯输入校验、实际余额和收支汇总。单笔金额持久化为安全整数，汇总使用 BigInt。实际余额统计包含基准日和今天，只计入已完成记录。月度统计按收付款日期归月。
- src/database.ts 打开版本为 3 的 IndexedDB，保留 preferences 和 entries，新增 workplaces、shifts 和 receipts。批量排班在单个 IndexedDB 事务中验证和保存。偏好键 baseline 保存余额基准。
- src/payroll.ts 负责按场所 ID 和结算日汇总，按上班日期归属周期。已完成班次保留完整规则快照。同一结算日混用新旧规则时，以该周期最早班次的规则确定预计发薪日，各班报酬各自计算。收款确认保留预计快照和原班次 ID，已到账班次跨期移动也不会再次生成收入。
- 预计及已到账工资分别投影为带稳定 ID 的收入，和手动收支共享余额计算。工资收入由工资模块管理。src/work.tsx 提供场所、日期排班及结算界面。
- Vite 从 package.json 生成运行版本、HTML 元数据、version.json 和 Service Worker。四段显示版本如 0.0.3.1 在 npm 表示为 0.0.3+fix.1。构建哈希区分同一版本号下的不同发布，缓存按应用、作用域及发布 ID 隔离。
- src/app-update.ts 合并前台检查请求，查询已下载的工作线程，用户确认后发送激活消息，并等待目标线程接管。应用在激活前和刷新前检查编辑表单以及异步写入。其他标签页保留旧页面和对应的哈希资源，旧发布缓存暂留供这些页面使用。
- Service Worker 验证 HTML 版本、发布 ID 及 JavaScript/CSS 的 MIME 类型。缓存不完整时尝试从独立发布 HTML 恢复，离线时显示恢复页。旧版关闭所有页面时依靠浏览器自然接管，也可使用 update.html 触发下载和查看迁移提示。
- tests 使用 Node 测试运行器及 IndexedDB 模拟实现。GitHub Actions 验证测试和构建，发布需手动触发。
