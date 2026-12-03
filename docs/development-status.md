# 开发状态

当前版本 V0.0.1。Windows 工作区此前为空，在项目目录、下载目录和桌面未找到 cashflow-calendar-v0.0.1.bundle。目标远端的 Git 引用查询返回空结果，因此重建了 V0.0.1。此前云端提交为 50026d4 和 32db450。如补交原始 bundle，应在独立目录验证和比对历史后再决定合并方式。

已实现中文月历、月份导航、日期选择、回到今天、IndexedDB 初始化及 PWA 基础。正式财务功能按路线图开发。下一版先定义余额基准及单次收支的数据结构，实现录入、修改、删除、完成状态和刷新恢复，并测试实际余额只纳入已完成收支。

## V0.0.1 正式发布

2026-12-04（东京时间）以 `yoshinori-labs` 账号正常推送提交 `ab65e56` 至 `main`，启用 GitHub Actions 作为 Pages 发布源。[正式版](https://yoshinori-labs.github.io/cashflow-calendar/)

- CI 的依赖安装、四项测试和生产构建均通过。[CI 运行](https://github.com/yoshinori-labs/cashflow-calendar/actions/runs/47165223574)
- 首次部署未能读取已上传的 `github-pages` 产物。同一提交完整复跑成功。[Pages 第 2 次运行](https://github.com/yoshinori-labs/cashflow-calendar/actions/runs/47165213782/attempts/2)
- 线上入口、JavaScript、CSS、PWA 清单、两个图标和 Service Worker 脚本均返回 HTTP 200。Chrome 显示安装入口，清单指定独立窗口模式和站点子目录作用域。
- 线上桌面验证跨年切换月份、选择日期和返回今天。移动端模拟宽度为 320、375、390、430 CSS 像素，均无横向溢出、按钮中心遮挡或日期标签错位；390 像素下复测了日期交互。
- 隔离的 Chrome 自动化会话确认 IndexedDB 已创建 `cashflow-calendar`（版本 1，含 `preferences` 对象仓库），Service Worker 已激活并接管页面。390 像素触摸模式下的月份切换、返回今天及离线重载均通过。
- Chrome 自动请求的域名根目录 `/favicon.ico` 返回 HTTP 404。应用清单图标与页面资源加载正常。
- iPhone Safari 上的主屏幕安装和离线启动待真机验收。GitHub Pages 配置已完成。
