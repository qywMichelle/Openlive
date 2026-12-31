# 架构与模块边界

## 当前实现

Phase 0 只有可安装的 Python 包和 [ChatMessage](../src/openlive/contracts/__init__.py)。
`author` 和 `text` 均为非空白字符串，保留原文，创建后不可修改。
`dataclasses.asdict` 得到同名字段，可用标准库 JSON 往返。消息不含平台、模型或调度信息。

## Studio 原型的共用主持流程

浏览器原型与上面的 Python 包分开运行。[ProgramHost](../prototypes/studio/program.js) 处理主题排序、播完计数、
提问后的过渡和未讲完的余句。AgentSimulation 以实际播放进度推进，提前准备下一段时只操作副本。
接管和问答不消耗讲稿段落。每场新建主持状态，沿用 speak、update_plan 和 yield_control。

[本地节目单](../prototypes/studio/rundown.js) 把校验后的纯数据变成场景，提供逐段讲稿、预设回答和提示卡。
[编辑器](../prototypes/studio/editor.js) 只在用户选择时保存节目数据，打开本机副本与导入文件走同一校验。
[雪屋](../prototypes/cabin/host.mjs) 继续独立处理围巾卖点记忆、镜头、录制开场和模型请求。
节目单不能指定服务地址、工具或媒体路径。普通商品场继续使用原有决策路径。
详见 [STUDIO-01](tasks/studio-01-programs.md)。

[STUDIO-03](tasks/studio-03-program-maas.md) 增加可选的节目单文字服务。MaaS 流式适配在 llm.py，与雪屋共用。
服务端通过 --program-maas 显式开放 /api/program/line，浏览器由运营者开启后才给本场主持绑定请求函数。
[节目单处理器](../prototypes/studio/program_host.py) 只接受当前段改写或问答编号匹配，不能控制工具、播放、计划或小助手。
弹幕匹配结果只有编号，浏览器根据本地题库还原答案。提前合成仍通过原有预备副本，续句沿用实际播出的稿件。

[STUDIO-04](tasks/studio-04-product-shots.md) 允许节目主题附加可选的 shots。浏览器的 [商品图导播](../prototypes/studio/shots.js)
只观察当前场景、实际播放的字幕和模拟时间，使用图片提示词决定切换及放大。导播不推进讲稿，不读取预备轨道。
图片在浏览器本地生成显示副本，模型和语音接口不增加图片参数。

[STUDIO-05](tasks/studio-05-vision.md) 提供可选的本机看图编排。浏览器显式选择 1 至 6 张图后，逐张把压缩 JPEG 交给本机 /api/program/vision。
[适配器](../prototypes/studio/vision.py) 限制类型、体积和并发，将图片通过标准输入交给 [Apple Vision](../prototypes/studio/vision.swift)。
浏览器对显著区域取色、换算焦点，再将文字建议交给原有节目单编辑器。识别文字只用于核对，现有模型请求和节目单协议不变。

## 目标结构（以下均为计划）

采用模块化单体。一个 Python 进程负责单房间业务，通过进程内调用和 asyncio 任务协作。
浏览器负责交互、播放与绘制，能直接观察用户实际听到的音频。先用内存保存当前轮次，
避免把分布式部署、网络重试和中间件引入本地 Demo。

下图箭头表示调用或数据传递。回传事件通过约定的回调或消息交付，不要求模块互相导入。

```mermaid
flowchart LR
    subgraph Browser["浏览器"]
        UI["Web 控制台"] --> Player["播放器"]
        Player -->|播放状态与音量| Avatar["Avatar"]
        Avatar -.-> Renderer["Renderer / OBS"]
    end
    subgraph Backend["Python 单体"]
        API["本地 API"] -->|输入与播放回执| Runtime
        Platform -->|标准化弹幕| Runtime
        Runtime -->|请求决策| Agent
        Agent -->|调用| Model["模型 Provider"]
        Agent -.-> Memory
        Agent -.-> Skills
        Runtime -->|回复文本| Speech
        Speech --> Voice["语音 Provider"]
        Runtime -->|状态与播放指令| API
    end
    UI -->|模拟弹幕与控制| API
    API -->|状态与音频引用| UI
    Player -->|实际播放回执| API
```

| 模块 | 负责 | 依赖与边界 |
| --- | --- | --- |
| Contracts | 共享消息、行为和事件语义 | 仅依赖基础类型，不导入业务模块或 SDK |
| Runtime | 生命周期、空闲计时、轮次、串行调度、取消和恢复 | 调用注入的决策与语音接口，独占主播状态写入权 |
| Agent | 决定是否说话、说什么，管理上下文 | 使用模型 Provider，未来按需读 Memory、调用 Skills，不操作播放器 |
| Speech | 文本到音频，未来接入 ASR 和流式音频队列 | 封装语音 Provider，报告就绪或失败，不宣告已播完 |
| Platform | 把平台输入转换为标准消息 | 与模拟入口复用输入契约，无权直接触发合成 |
| Web / API | 浏览器控制、传输、实际播放与回执 | API 只做校验、转换和转发，启动入口装配具体实现 |
| Avatar | 待机、表情和嘴型 | 消费播放器的实际状态与音量，不依赖 TTS 耗时估计 |
| Renderer | 将画面和声音合成为输出 | 后续接入 OBS，不参与决策 |
| Memory / Skills | 分别提供记忆检索与工具调用 | 通过窄接口供 Agent 使用，隔离存储和外部副作用 |

## 一轮回复的数据与事件

```mermaid
sequenceDiagram
    actor Viewer as 观众
    participant Web as 网页与播放器
    participant API as 本地 API
    participant R as Runtime
    participant A as Agent
    participant S as Speech
    participant V as Avatar
    Viewer->>Web: 输入模拟弹幕
    Web->>API: author, text
    API->>R: ChatMessage
    R->>R: 分配 turn_id，取消空闲定时器
    R->>A: 根据弹幕决策
    A-->>R: 回复文本
    R->>S: 合成回复
    S-->>R: 可播放音频引用
    R->>API: 下发 turn_id、文本、音频引用
    API->>Web: 请求播放
    Web-->>API: 实际开始播放
    API-->>R: started(turn_id)
    loop 正在播放
        Web->>V: 当前音量驱动开合
    end
    Web->>V: 结束并闭嘴
    Web-->>API: 播放结束
    API-->>R: ended(turn_id)
    R->>R: 释放本轮资源，重新计时
```

这是正常路径。空闲超时由 Runtime 触发同一决策链路，Agent 可以选择不发言。
播放请求被浏览器拒绝时应回报失败、提示用户启用声音，不能停留在等待状态。

## 主播状态草案

```mermaid
stateDiagram-v2
    [*] --> Stopped
    Stopped --> Active: 启动
    state Active {
        [*] --> Idle
        Idle --> Thinking: 弹幕或空闲到期
        Thinking --> Idle: 无需回复
        Thinking --> Synthesizing: 决定回复
        Synthesizing --> Ready: 音频就绪
        Ready --> Speaking: 实际开始播放
        Speaking --> Idle: 播放结束
    }
    Active --> Cleaning: 打断或本轮失败
    Cleaning --> Active: 清理完成
    Active --> Paused: 暂停并终止当前轮
    Paused --> Active: 恢复
    Active --> Stopped: 关闭
    Paused --> Stopped: 关闭
```

- 每次只允许一个有效轮次。打断、暂停或关闭先使旧轮次失效，再取消并等待后台任务清理，
  通知播放器停止和 Avatar 闭嘴。晚到的结果与回执必须按 `turn_id` 丢弃。
- 暂停期间不发起新轮次。恢复回到待机，不续播旧音频。打断后可直接接受新弹幕。
  合成、播放等待应有超时。缓冲时嘴型归零，实际恢复播放后再驱动。
- 后续在轮次边界记录事件名、耗时和错误类别，以 `turn_id` 关联 Trace，避免记录凭据和原始对话。

## 接口与并行开发

先在 [Phase 1](PHASE1_TASKS.md) 约定事件载荷、时序、失败语义、忙时输入策略和示例。
Python 共享类型放在 `src/openlive/contracts/`，浏览器用同一组 JSON 样例验证字段。
模型与语音的具体适配器由各自模块维护，启动时注入 Mock，业务代码不引用厂商 SDK。
共享变更由一名维护者提交，列出受影响调用方，同步样例、测试和迁移顺序。

Runtime、Agent、Speech、Web 可分别用假时钟、固定回复、本地样本和模拟事件开发。
Avatar 可在播放器事件约定稳定后独立验证。高风险区域是共享协议、Runtime 的取消竞态、
播放器回执与跨端集成，人工审查重点是旧结果能否污染新轮次、异常能否释放资源。
