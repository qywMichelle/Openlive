# Task ID [编号] — Title [英文短标题]

请在 [仓库路径] 的 [任务分支] 上独立完成此任务。基线为 [已合并的 SHA]。
读取 AGENTS.md 并确认当前分支、工作区和基线。按下列范围实现、验证并交接。
本任务单应包含执行所需的全部背景，不能依赖其他聊天记录。

- **Background** — [用户场景、当前行为、要解决的问题]
- **Objective** — [完成后可观察到的结果]
- **Non-goals** — [明确排除项]
- **Dependencies** — [已合并的任务及 SHA、可用 Mock、阻塞条件]
- **Required Context** — [Spec 路径与章节、相关代码、测试、样例及运行环境]
- **Allowed Scope** — [可新增或修改的精确路径、只读路径、共享文件负责人]
- **Interface Constraints** — [输入输出样例、错误语义、兼容性、取消与资源释放约束]
- **Risk Level** — [高/中/低，原因及需 Owner 确认的决策]

## Requirements

1. [正常流程与行为要求]
2. [异常、边界和并发行为]

## Acceptance Criteria

- [ ] [给定输入和初始状态，执行动作后得到的可验证结果]
- [ ] [异常时应观察到的结果，以及不应发生的副作用]

## Test Plan

- [测试文件、命令、Mock 数据与预期结果]
- [人工验收步骤及通过条件]
- 运行 `make check`。如遇阻塞，记录复现方法并完成不依赖该条件的工作。

## Deliverables

[实现、测试、文档的预期路径]。按 docs/templates/handoff.md 交接。
范围或契约冲突时报告影响并协调，未经授权不向外部写入。
