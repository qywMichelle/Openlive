# OpenLive

OpenLive 是面向自主 AI 主播的模块化框架。**Studio v0.7.2** 支持在本机模拟直播间中安排讲解、
回应弹幕、人工接管和复盘。可用 Three.js 驱动 VRM 数字人，通过本地 Kokoro 合成中文口播。
当前版本不向直播平台推流。项目许可证待定，第三方模型各有使用条件。

## 快速试播

直接用桌面浏览器打开 [prototypes/studio/index.html](prototypes/studio/index.html) 即可试用离线字幕版。

要体验 3D 形象、口播和布景切换，请准备 Python 3.11、Node.js 22、npm 和支持 WebGL 2 的 Chromium 浏览器。
先阅读 [Studio 的安装与样例许可说明](prototypes/studio/README.md)。首次安装和模型下载需要联网。
在 macOS 或 Linux 的仓库根目录运行

```sh
cd prototypes/studio
python3.11 -m venv .venv
.venv/bin/python -m pip install -r voice/local.txt
npm ci
npm run build
.venv/bin/python download_models.py avatar kokoro cast
.venv/bin/python local.py --voice kokoro
```

打开 <http://127.0.0.1:8113/>，等「3D 已就绪」后点「开始试播」。输入「预算 300 元，想要一把安静的键盘」，
再试试暂停、继续和切换形象。按 Ctrl+C 停止服务。再次启动只需要在该目录运行最后一行。
可省略 `cast` 以跳过三款备选形象。默认离线决策无需 API 密钥，也无需 Blender。

## 框架开发环境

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

下列命令在仓库根目录运行。Studio 的独立测试见 [当前状态](STATUS.md)。

| 命令 | 作用 |
| --- | --- |
| `make lint` | 静态检查 |
| `make format-check` | 只检查格式 |
| `make format` | 自动格式化 Python 文件 |
| `make test` | 运行 pytest |
| `make check` | 静态检查、格式检查和测试 |

## 项目结构与文档

- [Studio](prototypes/studio/README.md) 包含本地试播、模型下载与常见问题。
- [项目状态](STATUS.md) 与 [架构决策](docs/decisions/) 记录交接信息和技术选型。
- [src/openlive/contracts/](src/openlive/contracts/) 存放共享数据结构，[tests/](tests/) 存放测试。
- [产品目标](docs/PRODUCT.md) 和 [架构设计](docs/ARCHITECTURE.md) 说明范围、模块与事件流。
- [贡献指南](CONTRIBUTING.md)、[开发流程](docs/DEVELOPMENT.md) 和 [测试指南](docs/TESTING.md) 说明如何参与。
- [AGENTS.md](AGENTS.md) 和 [协作模板](docs/templates/) 用于独立开发、审查和交接。
- [GitHub Actions](.github/workflows/ci.yml) 定义 PR 和 main 的检查流程。

## Roadmap

[路线图](ROADMAP.md) 记录框架的阶段目标。[Studio](prototypes/studio/) 是独立原型，
已完成部分交互与媒体能力的验证。下一步在目标电脑评估实时帧率、首声延迟和口型效果。
