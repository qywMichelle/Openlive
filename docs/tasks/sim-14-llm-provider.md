# SIM-14 · Independent LLM provider

基线 d578d5d865e7cfa7d50726acdef0f0a98a526237。工作区 .worktrees/sim-14，分支 feat/sim-14-llm-provider。
依赖已合并的 Studio v0.7.2 和 ADR 0002。主检出有正在试播的 8113 服务，OPS-05 另有未提交基准，均保持独立。

- 目标为分离模型请求与主播决策。首批支持现有 QS、OpenAI 兼容 Chat Completions 和离线模式。
  支持可选的本机端口和模型目录以便与原场次并行。不新增 SDK，不改语音、VRM、模型工具权限、限流或调度，不部署或调用付费模型。
- Main 独占 .env.example、STATUS.md、本单、prototypes/studio 下 llm.py、worker.py、local.py、research.py、
  app.js、index.html、README.md 和相关测试。scripts/webide.py 仅同步 UI 文字。只读其余文件。
- 主播和资料助理接受启动时注入的同一模型。旧 QS 启动参数和 Cowork 中转保持兼容。
  浏览器只读 /api/brain 能力和可选模型标识，无权配置地址或密钥。旧前端忽略新字段，新前端兼容旧响应。
- 外部请求仅接受显式配置，兼容服务与 QS 的密钥分离，保留同源校验、禁止重定向、异常脱敏和无模型回退。
  不在测试中发起网络请求。验收覆盖地址与鉴权、离线隔离、模型选择、智能筛选、异常处理和旧路径。
- 检查 make check、Studio Python 单测、Node 测试、前端构建与单页导出。交接记录未验证项。

## 本机交接

- llm.py 封装请求构造、鉴权、读取最终文本和脱敏。worker.py 保留主播提示和动作协议，research.py
  复用注入的模型。旧 QS 只接受原域名和路径。兼容接口的配置见 [Studio 指南](../../prototypes/studio/README.md#切换主播模型)。
- 直连 /api/brain 增加可选 model 字段，仅显示模型名。访客无权更换地址、模型及密钥。
  同源校验、失败回退、资料助理开关和 Cowork QS 入口保留。没有新增依赖。
- 本机主检出上级的 启动OpenLive-LLM.command 调用本分支，提示输入兼容接口地址、模型 ID 和可选密钥，
  使用独立的 8114 端口及工作区 models/。原有 8113 与启动器不变。该 Mac 快捷方式在 Git 外。
- 验证 npm run build、node --check app.js、node --test *.test.js（135 项）、
  .venv/bin/python -B -m unittest discover -q（44 项）、pip check、单页导出、本机 Ruff 静态与格式检查。
  以 TestClient 装载真实 Kokoro 和 VRM，将模型响应替换为受控 JSON，核对 8114 的能力、资源、决策与语音。
  独立审查未发现阻塞问题，已补 CLI 测试并注明短占位密钥风险。
- make check 受包源 DNS 限制。使用本机 Python 跑根目录 pytest，11 项通过，7 项 WebIDE 测试受回环绑定权限限制。
  当前虚拟环境部分依赖来自本机兼容缓存。未在浏览器启动 8114，未调用真实大模型或验证各厂商实际输出。
- 人工验收时启动 8114，确认默认离线、选项显示模型 ID。确认服务授权和费用后选模型并开播，
  发送自定义弹幕，检查回复和复盘。结束后在对应终端 Ctrl+C。变更未合并，原入口可继续独立使用。
