# 我的 Atoms

在浏览器里描述需求，OpenCode 在独立容器中开发 Demo。创建者可以预览、查看源码和工具记录、继续修改。体验者通过分享链接使用同一个运行服务。

## 本地启动

需要运行 Linux 容器的 Docker Engine、Compose v2 和可用的 /var/run/docker.sock。首次构建需要联网下载镜像、软件包和浏览器。仅在可信的本机环境运行，容器管理服务有权操作宿主机 Docker。

1. 若尚未配置，运行 `cp .env.example .env`。填写 `MODEL_BASE_URL`、`MODEL_API_KEY` 和 `MODEL_ID`。上游需支持 OpenAI 兼容的 Chat Completions、流式响应和工具调用。地址示例为 `https://example.invalid/v1`，只填域名时平台自动追加 /v1。请勿提交 .env、浏览器资料或运行日志。
2. 在仓库根目录运行 `docker compose -p atoms up -d --build`。用 `docker compose -p atoms ps` 确认 web、api、manager 和 verifier 正在运行。sandbox 只提供基础镜像，正常退出。
3. 打开 [工作台](http://127.0.0.1:8080)。默认只监听本机回环地址。创建者身份保存在当前浏览器的 Cookie 中，清除后无法通过分享链接找回管理权。

## 演示

- 生成和追加修改都会使用模型，需求、开发上下文及工具结果可能发送给上游。仅使用虚构数据。已有作品可直接从首页打开。
- 例如创建“团队午餐投票，允许添加餐厅、投票，按票数排序，用 SQLite 持久保存”。查看生成进度，等到任务显示“已完成”。预览能显示页面时，平台可能仍在验证。
- 创建者添加餐厅，体验者在另一浏览器打开“分享链接”投票。创建者刷新确认票数和排名。停止运行后重新访问分享页可唤醒 Demo，重启运行环境会重建容器。再刷新同一分享链接检查业务数据。
- 修改期间分享页也会变化或短暂中断。删除作品会删除工作空间并使链接失效。关闭平台前先在工作台停止运行中的 Demo，再执行 `docker compose -p atoms stop`。

## 测试与限制

本地开发使用 Node.js 24 和 pnpm 10.34.10。安装依赖后运行以下检查，无需真实模型。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm exec playwright install --with-deps chromium firefox
pnpm test:e2e
```

默认浏览器测试跳过需要独立容器环境的用例。可用单独的 Compose 项目测试模拟模型。请勿将模拟测试地址设为真实实例。

```sh
docker compose --env-file /dev/null -p atoms-test -f compose.yaml -f tests/compose.agent.yaml up -d --build
TEST_URL=http://127.0.0.1:8305 TEST_MOCK_AGENT=1 pnpm exec playwright test workbench
```

- 每次生成默认 10 分钟，等待澄清时暂停，自动修复至多两轮。一次任务可能包含多次上游调用。用量依赖上游返回的统计，预算在调用结束后检查，可能超出设定值。
- 默认最多同时运行 3 个 Demo，每个 1 CPU、1 GB 内存、256 个进程。空闲 30 分钟且没有活跃任务时停止。Demo 无公网访问，使用预装依赖。工作空间中的 app/ 存代码，data/ 存业务数据，持久化依赖本机 Docker 卷。
- 分享链接面向持有链接的体验者。同域路径本身不提供隔离，尚未完成公网部署审计。请勿用于敏感数据或不可信的多租户环境。

## 团队午餐投票实测

一次真实生成任务最终为 `succeeded`，平台计时 188.26 秒。网关记录 18 次开发调用，输入 792,758 tokens，输出 60,110 tokens。前两次验证因启动文件不完整失败，第二轮自动修复分段写入服务代码后通过。期间多次输出达到 8,192 tokens，出现无效工具调用。实测后增加了分段写入提示，未再生成来评估费用变化。上述数据只代表这一次任务。

Chromium 创建者看到青禾面馆和暖阳小厨，添加山茶食堂。Firefox 体验者从分享页投票，山茶食堂升至第一。创建者刷新、停止后体验者刷新唤醒、重建容器后再刷新，均保留票数和排名。复测沿用原作品，未再次生成。此次真实验收复用了本地缓存的验证器镜像，已核对两个验证器源文件的 SHA-256。未实测公网访问、长时间空闲或并发压力。

独立脚本 `tests/lunch.mjs` 只连接本机默认端口，普通测试不会运行。仅在全新环境明确接受模型费用时执行 `node tests/lunch.mjs --generate-once`。它在 `~/.local/share/atoms-lunch` 创建私有 Chromium 资料目录，目录已存在时拒绝再次生成。请勿共享该目录。复测使用 `node tests/lunch.mjs --check`，会给山茶食堂再投一票并停止、唤醒和重建同一个 Demo。脚本假设保留初始布局且其他餐厅尚未得票。生成结果可能因模型而异。
