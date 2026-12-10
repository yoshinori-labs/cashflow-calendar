# 开发状态

当前版本 V0.0.5.1，月历新增自余额基准日起连续结转的月底预计余额。已知收支按收付款日期计算，待填和逾期事项另行提示。Firebase 云同步仍待配置。[正式版](https://yoshinori-labs.github.io/cashflow-calendar/) · [发布工作流](https://github.com/yoshinori-labs/cashflow-calendar/actions/workflows/pages.yml)

## V0.0.3.4 排班界面简化

保留完整 JSON 备份、离线及 PWA 更新。Firebase 云同步仍作为下一阶段，待确认项目配置及规则。

26 项自动化测试和生产构建通过。Chromium 与 WebKit 通过 V0.0.3.3 更新、多班次显示、排班增改、深夜工资及离线复开验证。测试宽度覆盖 320、375、390、430 和 820 CSS 像素。

## V0.0.3.3 独立备份

25 项自动化测试和生产构建通过。Chromium 和 WebKit 使用虚构账本验证了下载、全新会话恢复、损坏文件拒绝、重复导入和离线读取。Workout Log 默认分支没有发现 Firebase 配置或规则文件。云端迁移与同步待确认 Firebase 项目及安全规则。

## V0.0.3.2 工资加成

新增排班默认按新版估算。旧的未到账班次可预览并确认重算，已到账工资保留原快照。[规则及官方来源](requirements.md#日本法定工资加成)

22 项自动化测试及生产构建通过。Chromium 和 WebKit 从 V0.0.3.1 更新后验证了旧班确认重算、跨午夜扣休、分日休日、日薪换算、账本保留和离线重开。iPhone 主屏幕真机待验收。

## V0.0.3.1 PWA 更新

首页底部显示运行版本并支持自动与手动检查。更新通过校验后等待确认，表单和数据库写入期间阻止刷新。数据库仍为版本 3。V0.0.3 无更新界面，可联网打开后关闭所有该应用的页面，再从原入口启动。

Chromium 和 WebKit 已用 V0.0.3、V0.0.3.1 及仅供测试的 V0.0.3.2 构建验证迁移、待激活、手动确认、多标签草稿保护、离线与全部账本对象仓库保留。iPhone 主屏幕应用的前台检测及真机迁移待验收。

## V0.0.3 排班与工资

已加入场所设置、手动班次、工资周期、预计收入和到账更正。数据迁移保留原余额及手动收支。后续功能按路线图推进。

## V0.0.2.1 故障排查

- 全新的 Chromium 和 WebKit 会话可直接渲染 V0.0.2 正式站点。给 V0.0.2 缓存注入返回 HTML 的模块响应后，两个浏览器均复现 HTTP 200 但 React 未挂载的白屏。用户设备上的触发原因尚待确认。
- Service Worker 校验缓存 HTML 的版本和必需资源的 MIME。只有完整的新版本才会接管。缓存损坏时重新抓取，离线时提供恢复提示。只移除两个明确列出的旧现金流日历缓存。
- 启动提示独立于 React。V0.0.2.1 沿用数据库版本 2。
- 用户于 2026-12-06（东京时间）确认 Windows 浏览器及 iPhone Safari 正常打开，初始余额、收入和支出录入、状态切换后的余额及刷新保留通过。iPhone 主屏幕安装、启动及飞行模式启动通过。

## V0.0.2 验收

- 本地通过八项自动化测试及生产构建。
- Chrome 移动端自动化验证余额设置及编辑、收支增删改和状态切换、未来日期限制、跨年统计、月份切换及刷新恢复。布局覆盖 320、375、390、430 CSS 像素。
- 在同一浏览器、同一站点路径上从 V0.0.1 切换至 V0.0.2，实际验证 `preferences` 的旧值保留、`entries` 创建、旧应用缓存清理，以及离线重新打开后余额和收支记录仍可读取。
- iPhone Safari 真机安装及版本更新待验收。

## V0.0.1 正式发布

首次开发时未找到原始 Git bundle，因此重建了 V0.0.1。原云端提交为 50026d4 和 32db450。如补交原始 bundle，应在独立目录验证和比对历史后再决定合并方式。

2026-12-04（东京时间）以 `yoshinori-labs` 账号正常推送提交 `ab65e56` 至 `main`，启用 GitHub Actions 作为 Pages 发布源。[正式版](https://yoshinori-labs.github.io/cashflow-calendar/)

- CI 的依赖安装、四项测试和生产构建均通过。[CI 运行](https://github.com/yoshinori-labs/cashflow-calendar/actions/runs/47165223574)
- 首次部署未能读取已上传的 `github-pages` 产物。同一提交完整复跑成功。[Pages 第 2 次运行](https://github.com/yoshinori-labs/cashflow-calendar/actions/runs/47165213782/attempts/2)
- 线上入口、JavaScript、CSS、PWA 清单、两个图标和 Service Worker 脚本均返回 HTTP 200。Chrome 显示安装入口，清单指定独立窗口模式和站点子目录作用域。
- 线上桌面验证跨年切换月份、选择日期和返回今天。移动端模拟宽度为 320、375、390、430 CSS 像素，均无横向溢出、按钮中心遮挡或日期标签错位；390 像素下复测了日期交互。
- 隔离的 Chrome 自动化会话确认 IndexedDB 已创建 `cashflow-calendar`（版本 1，含 `preferences` 对象仓库），Service Worker 已激活并接管页面。390 像素触摸模式下的月份切换、返回今天及离线重载均通过。
- Chrome 自动请求的域名根目录 `/favicon.ico` 返回 HTTP 404。应用清单图标与页面资源加载正常。
- iPhone Safari 上的主屏幕安装和离线启动待真机验收。GitHub Pages 配置已完成。
