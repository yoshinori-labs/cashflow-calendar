# 技术架构

- src/main.tsx 渲染月历与日期详情，持有选中日期和可见月份。
- src/calendar.ts 提供纯日期函数。当前东京日期通过 Intl 获取，历格运算使用 UTC 避免依赖设备设置。
- src/database.ts 打开版本为 1 的 IndexedDB，预留 preferences 对象仓库。原型的日期选择是会话状态。
- public 提供 PWA 清单、图标和 Service Worker。仅生产构建在安全上下文注册缓存工作线程。Vite 使用相对路径以适配 Pages 子目录。
- tests 使用 Node 测试运行器及 IndexedDB 模拟实现。GitHub Actions 验证测试和构建，发布需手动触发。
- 后续财务规则置于独立领域模块，通过持久化层读写，以基准日期、整数日元、实际完成状态和预期日期为计算输入。
