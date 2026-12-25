# ADR 0008　Brain 主动结束本轮思考，Runtime 安排唤醒

## Status

Owner 已确认唤醒机制。具体时限与提前唤醒条件在模拟直播间验证。

## Context

主播发言时，直播间仍在变化。连续推理会增加模型负载，固定的调用间隔又很难适合所有环节。

## Options

1. Runtime 按固定间隔请求决策。
2. Brain 建议下次思考时间，Runtime 结合时间和现场事件安排唤醒。

## Decision

采用方案 2。Brain 可通过 `yield_control(wake_after=...)` 结束本轮思考，建议等待的秒数。
Runtime 限定等待时间的上下限，持续接收事件并执行已获准的动作，重要变化可提前唤醒 Brain。
人工控制遵循 [ADR 0002](0002-agent-runtime-authority.md)，无需等待唤醒。

## Rationale

主播可以给观众留出回答问题的时间。若观众提前给出反馈，Runtime 可以让主播及时接话。

## Consequences

模拟验证需覆盖到期唤醒、提前唤醒后旧定时器不重复触发，以及停播后不再唤醒。
