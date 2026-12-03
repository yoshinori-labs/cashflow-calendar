# Cashflow Calendar

现金流日历是一款面向 iPhone 和电脑浏览器的本地现金流预测应用。当前版本 V0.0.1 已发布，提供中文月历原型。

[打开正式版](https://yoshinori-labs.github.io/cashflow-calendar/)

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
