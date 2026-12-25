# ADR 0001 用仓库恢复 Main Agent 的项目上下文

- **Status** — 已确认
- **Context** — 项目跨越多次对话，历史消息和子任务实例可能无法继续访问。
- **Options** — 延续单一长对话、用仓库文档与 Git 恢复，或另建外部记忆服务。
- **Decision** — Main Agent 是长期角色，每次会话按仓库恢复，按需创建动态 Subagents。
  [AGENTS.md](../../AGENTS.md) 保存规则，[STATUS.md](../../STATUS.md) 只保留当前状态，重要决定由 ADR 解释。
- **Rationale** — 文档可随代码一起审查和交接，按需读取能减少重复上下文，无需额外服务。
- **Consequences** — Main Agent 负责维护检查点。快照可能滞后，接手时须核对 Git 与代码。
  未提交的内容只存在于对应工作区，交接到其他环境前需另行同步。
