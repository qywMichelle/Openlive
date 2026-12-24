# 参与 OpenLive

请先阅读 [产品目标](docs/PRODUCT.md)、[模块边界](docs/ARCHITECTURE.md) 与
[协作约定](AGENTS.md)。当前仅完成工程初始化，许可证待定。

1. 选取 [路线图](ROADMAP.md) 中范围明确的改动。涉及接口、依赖或架构选择时，先与 Owner 对齐。
2. 填写 [任务模板](docs/templates/task.md)，按 [开发流程](docs/DEVELOPMENT.md) 从稳定基线创建独立分支。
3. 运行 `make setup`，实现最小变更并补充测试。按需执行 `make format`，提交前执行 `make check`。
4. 使用英文提交信息。PR 说明原始需求、影响、验证证据和未验证项，不包含凭据和真实用户数据。
5. 按 [交接模板](docs/templates/handoff.md) 提供人工验收步骤，完成独立 [Review](docs/templates/review.md)
   和 Owner 验收后合并。
