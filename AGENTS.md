# OpenLive 协作约定

## Project Context

OpenLive 是面向自主 AI 主播的模块化开源框架。当前为 Phase 0，只有工程基础和
`ChatMessage` 契约。下一步是在本地网页用模拟弹幕验证 2D 主播闭环。

- 先读 [产品范围](docs/PRODUCT.md)、[架构与边界](docs/ARCHITECTURE.md)，再对照
  [阶段任务](docs/PHASE1_TASKS.md)、任务说明、相关代码与测试。
- 当前使用 Python 3.11+、uv、pytest、Ruff 和 Make。后续按需引入 asyncio、
  FastAPI、React/TypeScript 等，勿假定已有服务或前端。

## Development Rules

- 开始前运行 `git status -sb`，确认基线与已有修改。保留用户工作，不覆盖、清理或回退无关变更。
- 遵守模块边界，在任务允许的范围内做最小改动。复用现有实现，避免顺手重构和为未来功能预建抽象。
- 选择易读、易测试、便于人工审查的实现。新增依赖须解释现有方案为何不足，并同步锁文件。
- 标识符、分支名、提交信息用英文，开发文档以中文为主。行为或接口改变时更新相关文档。

## Parallel Development Rules

- 按 [开发流程](docs/DEVELOPMENT.md) 为每个任务使用独立分支和工作区。
  在 [任务单](docs/templates/task.md) 写明基线 SHA、读写范围与依赖，勿跨模块顺手修改。
- 共享协议变更先列出受影响的生产者、消费者和迁移方案，与相关负责人协调。
  共享配置、协议和锁文件由指定的一人串行修改。冲突时先协调范围。
- 只依赖已合并的代码与约定，外部服务和未就绪的模块优先用 Mock。不同对话不共享历史。

## Testing Rules

- 新功能补测试，修复缺陷尽量先写回归用例。核心逻辑使用确定性输入、可控时钟和本地替身。
- 提交前运行相关测试及 `make check`，按 [测试指南](docs/TESTING.md) 记录结果。
  不删除或弱化测试来绕过失败。无法验证时说明原因。

## Security and Cost

- 禁止提交密钥、Token、密码等凭据，日志和交接材料也要脱敏。变量示例写入 `.env.example`，真实值留在本地。
- 自动化测试不访问真实付费 API。不得自动调用付费服务，未经明确授权不得部署、发布、推送或执行其他外部写入。

## Completion and Handoff

按 [交接模板](docs/templates/handoff.md) 报告完成功能、变更文件、关键决策、接口与跨模块影响、
实际检查命令与结果、未验证项、风险、后续依赖和人工验收步骤。标出 Owner 最值得阅读的位置与原因。
独立 [Reviewer](docs/templates/review.md) 默认只读，区分已确认问题和潜在风险。
