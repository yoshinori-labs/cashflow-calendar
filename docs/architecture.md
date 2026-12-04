# 技术架构

- src/main.tsx 渲染余额设置、月历、月度统计和日期详情，持有选中日期、可见月份和表单状态。
- src/calendar.ts 提供纯日期函数。当前东京日期通过 Intl 获取，历格运算使用 UTC 避免依赖设备设置。
- src/finance.ts 提供纯输入校验、实际余额和收支汇总。单笔金额持久化为安全整数，汇总使用 BigInt。实际余额统计包含基准日和今天，只计入已完成记录。月度统计按收付款日期归月。
- src/database.ts 打开版本为 2 的 IndexedDB。版本升级保留 preferences，新增以 id 为主键的 entries。偏好键 baseline 保存余额基准，写入等待事务提交后才更新界面。
- public 提供 PWA 清单、图标和 Service Worker。生产构建在安全上下文注册工作线程。新工作线程在 HTML 的 app-version 与自身版本相符、页面和静态资源缓存完成后激活，并清理旧的应用外壳缓存。更新应用版本时同步更新 package.json、index.html 和 public/sw.js。Vite 使用相对路径以适配 Pages 子目录。
- tests 使用 Node 测试运行器及 IndexedDB 模拟实现。GitHub Actions 验证测试和构建，发布需手动触发。
