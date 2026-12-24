# OpenLive

An open-source framework for building autonomous AI streamers.

**Early Development · Phase 0** — 当前提供 Python 工程、弹幕消息契约、自动化检查和协作指南。
尚无可运行的直播间、网页或模型服务。开源许可证待定。

OpenLive 希望让创作者在普通电脑上搭建自己的 AI 主播，自由组合形象、声音、性格、
大语言模型、直播内容与工具。开发者可以独立替换各模块，使用 Mock 验证交互。

## 快速开始

在 macOS 或 Linux 上准备 Git、GNU Make、Python 3.11+ 和 [uv](https://docs.astral.sh/uv/)。
CI 使用 Python 3.11 与 uv 0.9.3。在检出的 OpenLive 根目录运行

```sh
make setup
make check
```

首次安装需要下载依赖。uv 根据 `uv.lock` 创建本地 `.venv`，无需激活、配置密钥或启动其他服务。
可以直接创建一条弹幕，检查本地包是否可用。

```sh
uv run --locked python -c 'from openlive.contracts import ChatMessage; print(ChatMessage("小林", "你好"))'
```

## 开发与测试

| 命令 | 作用 |
| --- | --- |
| `make lint` | 静态检查 |
| `make format-check` | 只检查格式 |
| `make format` | 自动格式化 Python 文件 |
| `make test` | 运行 pytest |
| `make check` | 静态检查、格式检查和测试 |

## 项目结构与文档

- [src/openlive/contracts/](src/openlive/contracts/) 存放共享数据结构，[tests/](tests/) 存放测试。
- [产品目标](docs/PRODUCT.md) 和 [架构设计](docs/ARCHITECTURE.md) 说明范围、模块与事件流。
- [贡献指南](CONTRIBUTING.md)、[开发流程](docs/DEVELOPMENT.md) 和 [测试指南](docs/TESTING.md) 说明如何参与。
- [AGENTS.md](AGENTS.md) 和 [协作模板](docs/templates/) 用于独立开发、审查和交接。
- [GitHub Actions](.github/workflows/ci.yml) 定义 PR 和 main 的检查流程。

## Roadmap

下一步是 [Phase 1 本地 Demo](docs/PHASE1_TASKS.md)。计划用模拟弹幕触发文字和语音回复，
让 2D 角色跟随播放开合嘴，支持空闲主动发言、暂停和打断。
之后逐步增加实时语音、自主调度、直播平台、插件和记忆。详见 [完整路线图](ROADMAP.md)。
