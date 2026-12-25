# OPS-04 · 本地开发交接

- 基线 2499536f4f76bdc517e6518eecef1df8221f7751（SIM-13），分支 chore/local-handoff，工作区 .worktrees/local-handoff。
- Main Agent 整合根目录协作约定、ADR 0001–0008，以及文档分支 1f02165 的 ADR 0009 和 SIM-10。
  更新 README.md、STATUS.md 和本任务单。沿用 Studio、工具、测试和 CI，无运行时接口或依赖变更。
- 目标为 qywMichelle/Openlive 的空 main。只推送本次集成线，保留本地其他工作区，排除模型、虚拟环境和本机运行状态。
- 复核提交范围和敏感文件，重新构建前端，运行 Studio 测试和 make check，推送后核对远端提交与可克隆性。

## 交接验证

- 隔离工作区执行 `npm ci --offline`、`npm run build` 和 `node --test *.test.js`，构建成功，135 项通过。
- 使用 SIM-13 已安装依赖的 Python 3.11 虚拟环境，在本工作区执行 `python -B -m unittest discover -q`，36 项通过。
- 根目录 `UV_OFFLINE=1 UV_LINK_MODE=copy make check` 通过 Ruff、格式检查及 18 项 pytest。
- 启动及验收见 [README](../../README.md)。交接未改运行时代码，未在目标电脑重装或测量 GPU 性能。
