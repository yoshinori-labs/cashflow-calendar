# 技术架构

- src/main.tsx 渲染余额设置、月历、月度统计和日期详情，持有选中日期、可见月份和表单状态。
- src/calendar.ts 提供纯日期函数。当前东京日期通过 Intl 获取，历格运算使用 UTC 避免依赖设备设置。
- src/finance.ts 提供纯输入校验、实际余额和收支汇总。单笔金额持久化为安全整数，汇总使用 BigInt。实际余额统计包含基准日和今天，只计入已完成记录。月度统计按收付款日期归月。
- src/database.ts 打开版本为 3 的 IndexedDB，保留 preferences 和 entries，新增 workplaces、shifts 和 receipts。批量排班在单个 IndexedDB 事务中验证和保存。偏好键 baseline 保存余额基准。
- src/payroll.ts 负责按场所 ID 和结算日汇总，按上班日期归属周期。已完成班次保留完整规则快照。同一结算日混用新旧规则时，以该周期最早班次的规则确定预计发薪日，各班报酬各自计算。收款确认保留预计快照和原班次 ID，已到账班次跨期移动也不会再次生成收入。
- 预计及已到账工资分别投影为带稳定 ID 的收入，和手动收支共享余额计算。工资收入由工资模块管理。src/work.tsx 提供场所、日期排班及结算界面。
- public 提供 PWA 清单、图标和 Service Worker。生产构建在安全上下文从入口 HTML 注册工作线程。新工作线程验证 HTML 版本及 JavaScript/CSS 响应类型并缓存完整后激活，只删除明确列出的旧应用缓存。导航命中不完整的缓存时重新获取完整版本，离线时显示恢复页。入口 HTML 在 React 挂载前显示加载状态。更新应用版本时同步更新 package.json、index.html 和 public/sw.js，npm 版本用构建元数据表示四段发布号的修订位。Vite 使用相对路径以适配 Pages 子目录。
- tests 使用 Node 测试运行器及 IndexedDB 模拟实现。GitHub Actions 验证测试和构建，发布需手动触发。
