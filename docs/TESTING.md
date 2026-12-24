# 验证指南

## 当前可执行

在项目根目录运行 `make setup` 安装锁定环境。安装可能访问包索引，测试本身无需联网、
API Key、GPU 或外部数据库。无需手动激活虚拟环境。

| 命令 | 作用 |
| --- | --- |
| `make lint` | Ruff 静态检查，含导入排序 |
| `make format-check` | 只检查格式，不改文件 |
| `make format` | 写入 Ruff 格式化结果，之后检查 diff |
| `make test` | pytest 单元测试 |
| `make check` | 顺序运行 lint、格式检查、测试 |
| `uv run --locked pytest -v tests/test_chat_message.py` | 逐个查看契约用例 |

[单元测试](../tests/test_chat_message.py) 验证 JSON 字段名、Unicode 与首尾空格保留、
两字段的空白和类型错误以及消息不可修改。成功时检查命令退出码为 0，
pytest 摘要应显示 10 项通过（当前基线）。跳过、未收集或失败都应查明原因。
复现失败时记录基线 SHA、Python 与 uv 版本、命令和失败断言，修复后先重跑该用例再跑全套。

[GitHub Actions](../.github/workflows/ci.yml) 配置在 PR 和 main 推送时执行
`make setup`、`make check`，使用 Ubuntu 和 Python 3.11。远端结果需在对应提交的
Actions 日志中确认，本地成功不能证明远端已执行。

## 人工验收

新工作区依次执行上述安装和全套检查。再执行以下命令，确认终端打印包含原文的字典。

```sh
uv run --locked python -c 'from dataclasses import asdict; from openlive.contracts import ChatMessage; print(asdict(ChatMessage("小林", "你好")))'
```

## 后续测试计划

- 单元测试用假时钟和可手动完成的异步任务，覆盖超时、取消和迟到结果，避免依赖真实休眠。
- 集成测试串联 Runtime、Mock Agent、Mock Speech 与测试客户端。用共享样例核对事件顺序，
  验证异常、断开连接后无残留任务。
- 端到端测试在本地浏览器输入弹幕，检查文字、播放回执、嘴型、空闲发言、暂停和打断。
  人工确认声音可听、口型随实际播放变化，恢复后旧语音不会重播。
- 默认用确定性 Mock 替代模型和平台，音频使用可分发的本地样本。
  真实付费服务不进入默认测试或 CI。当前尚无集成、前端或端到端测试。
