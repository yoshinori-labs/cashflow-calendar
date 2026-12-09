# Cashflow Calendar

现金流日历是一款面向 iPhone 和电脑浏览器的本地现金流应用。V0.0.3 支持打工排班、工资自动结算和实际到账确认。

[打开正式版](https://yoshinori-labs.github.io/cashflow-calendar/)

如果旧页面仍然空白，请联网后[打开恢复入口](https://yoshinori-labs.github.io/cashflow-calendar/index.html?cashflow-retry=1)，再重新打开正式版。此操作保留浏览器中的财务记录。

## 使用方法

1. 填写余额基准日开始时的实际可用资金，支持正数、零和负数。基准日当天起的已完成收支会另行计算。
2. 在月历选中日期，点击「添加收支」。可记录多笔收入或支出，在日期详情编辑、删除或确认完成。未来日期只能保存为未完成。
3. 首页查看当前实际余额和所选月的四类收支统计。数据保存在当前浏览器的 IndexedDB 中。切换月份只改变月度统计。
4. 展开「打工场所管理」设置时薪或日薪、默认班次、结算日和发薪日。回到日期详情添加排班，可用「再选一天」批量录入。
5. 在「工资结算」查看各周期，实际收到工资后输入到账金额及日期。已到账工资可通过「更正到账」调整。

## 本地运行

需要 Node.js 24 和 pnpm 11。

```sh
pnpm install --frozen-lockfile
pnpm dev --host 0.0.0.0
pnpm test
pnpm build
pnpm preview
```

电脑打开终端显示的 Local 地址。手机接入同一局域网后，打开终端显示的 Network 地址。PWA 注册使用生产构建和安全上下文。iPhone 可在 HTTPS 页面中通过 Safari 的分享菜单添加到主屏幕。

GitHub Pages 已启用，发布源为 GitHub Actions。CI 在推送及拉取请求时执行测试和构建。发布时在 Actions 中选择 Publish GitHub Pages，从 main 手动运行工作流。

继续开发前请阅读 [开发状态](docs/development-status.md) 和 [开发规范](AGENTS.md)。
