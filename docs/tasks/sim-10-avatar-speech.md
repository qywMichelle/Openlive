# SIM-10 · OpenLive v0.7 本地数字人与语音选型

2026-12-25，供 Owner 评审。本文记录开源调研、本地验证和下一步实现范围。当前可运行的 SIM-09 仍为字幕版。

## 建议先验证什么

让小麦在本地浏览器里讲完一句中文，观众中途打断后，小麦停声、闭嘴，未答完的问题仍在队列里。
同一个问题由人工接手后，旧语音和旧回执都不能影响新回复。用这个场景同时验收形象、声音和自主直播调度。

建议首轮组合为 Three.js + three-vrm、浏览器 Web Audio、Qwen3-TTS CustomVoice 的中文预设音色。
用一名半身主播、一处固定机位、自然眨眼和呼吸做对照。先用实际播放音量驱动下颌，后续按需要细化元音。
先在本地单房间试播，保留原有字幕版。暂缓 WebIDE、直播推流、真人视频合成和声音克隆。
[ADR 0009](../decisions/0009-avatar-speech.md) 记录已确认的方向，具体模型和运行框架仍待试听和实测。

## 参考项目中哪些能力值得接入

| 项目与一手资料 | 核对结果 | 对 OpenLive 的选择 |
| --- | --- | --- |
| [LiveTalking](https://github.com/lipku/LiveTalking) 与 [API](https://github.com/lipku/LiveTalking/blob/main/docs/api.md) | 支持多种视频口型模型。文本可直接播报或交给 LLM，提供会话、打断、逐句事件以及 WebRTC 输出 | 借鉴播报与打断分离。若以后试真人视频，优先使用 echo，保留 OpenLive 的选题决策。服务端逐句事件只能辅助校准浏览器播放 |
| [metahuman_overview](https://github.com/YUANZHUO-BNU/metahuman_overview) | 分类覆盖真人录制、建模驱动、声音、交互。演示包含汇报视频后期合成，声音项目清单标注截至 2024 年 6 月 | 用来划分路线。回答延迟、直播打断和模型许可证单独查原项目，未采用汇报演示的主观分数 |
| [three-vrm](https://github.com/pixiv/three-vrm) 与 [VRM 1.0 表情规范](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/expressions.md) | Three.js 可通过加载插件读取 VRM。规范有口型、眨眼、视线和表情覆盖规则 | 首选浏览器渲染，检测模型具备的表情。优先测试 aa、blink 与微笑同时启用。缺表情时保持角色可见 |
| [AIRI 的语音事件](https://github.com/moeru-ai/airi/blob/main/packages/core-agent/README.md) | 合成和播放各有生命周期，音频处理节点可观察播放输出，结束带原因 | 最值得参考的语音实现。分别标记整段发言与分句，在播放端驱动嘴型，保持现有 Agent 和记忆归属 |
| [ChatVRM](https://github.com/pixiv/ChatVRM) 的 [口型实现](https://github.com/pixiv/ChatVRM/blob/main/src/features/lipSync/lipSync.ts) | 以 Web Audio 分析波形，计算嘴巴开合。仓库已归档 | 借鉴阈值和音量映射，给开口与闭口分别做平滑。其完整音频解码示例不能直接处理任意网络分块 |
| [wLipSync](https://github.com/mrxz/wLipSync) | 在 Web Audio 和 WASM 中分析声音，依赖校准文件，需 localhost 或 HTTPS | 备选。待确定音色后，用同一段中文比较简单开合和多元音表现，再决定是否增加校准成本 |

## 语音候选与本地设备

优先试听 [Qwen3-TTS 1.7B CustomVoice](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice)。
它能直接使用中文预设音色，可比较轻快的 Vivian 和温和的 Serena。这样可以先评价主播是否自然，无需收集真人参考录音。
用 [0.6B CustomVoice](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice) 做同音色资源对照。
两张模型卡都标注 Apache-2.0。此处的优先级依据接口和准备成本，未试听，音质与性能尚未排名。

| 目标机器或需求 | 建议试验 | 需要核实 |
| --- | --- | --- |
| Apple Silicon Mac | [MLX Audio 的 Qwen3-TTS 适配](https://github.com/Neywa-Labs/mlx-audio/blob/main/mlx_audio/tts/models/qwen3_tts/README.md) | 支持逐块返回音频，先读取完整输入文本。比较短句与长句首包、量化音质和内存 |
| Linux + NVIDIA | [vLLM-Omni 官方部署示例](https://github.com/vllm-project/vllm-omni/blob/main/recipes/Qwen/Qwen3-TTS.md) | 采用音频流模式和 PCM 格式，检查服务是否在合成结束前返回可播放帧，打断能否释放推理任务 |
| 普通 CPU 或资源紧张 | [sherpa-onnx 的 Kokoro 中英示例](https://k2-fsa.github.io/sherpa/onnx/tts/all/Chinese-English/kokoro-multi-lang-v1_1.html) | 独立评测分句合成、数字和中英混读。逐句播放与句内流式要分别记录。分发前核对模型包、词典和运行库 |
| 后续要边接收文本边合成 | [Fun-CosyVoice3 0.5B](https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512) | 模型卡标注 Apache-2.0 并支持双向流式。所查 [FastAPI 示例](https://github.com/QwenAudio/CosyVoice/blob/main/runtime/python/fastapi/server.py) 没给常用推理调用传 stream=True，而 [推理方法](https://github.com/QwenAudio/CosyVoice/blob/main/cosyvoice/cli/cosyvoice.py) 默认关闭流式，需按真实首块验证 |

现有 Agent 先返回完整工具提议，Runtime 校验后才可以说话。首版保持该边界，校验通过即开始流式输出音频。
把模型尚未校验的文本直接送给 TTS 会绕过现有权限、打断和编号检查。暂时没有理由为流式文本输入改造决策协议。
目标本地机器型号尚未确认。以上为按硬件分流的备选，每次只部署一种语音后端，普通用户无需安装全部环境。

## 一次本地验证发现的两个计时问题

对照 SIM-09 提交 208ce81 的 prototypes/studio/simulation.js 中 subtitle、speechRemaining 和 advance，
当前字幕每字 175 毫秒，末尾停留 900 毫秒。agent.js 的 finish('说完') 会提交已答编号、移出队列并更新计划。

在 Chromium 149 打开 SIM-09 离线单页，关闭自动弹幕并接管。关联一条弹幕说两个字，同时独立启动五秒全零缓冲。
约 1.66 秒时复盘已显示一次完答，缓冲仍在播放。主动调用 stop 后收到了 ended 事件。
这是两条独立时间线的对照实验，使用静音缓冲，无语音推理。现有字幕版符合其设计。
若将来只在字幕旁边播放声音，或把任何 ended 都算作说完，均可能提前清掉仍在待答的问题。

- 分开记录合成返回、开始播放、自然播完、打断和失败。[ended](https://developer.mozilla.org/en-US/docs/Web/API/AudioScheduledSourceNode/ended_event) 也可能由主动停止触发。
- [decodeAudioData](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData) 需要完整音频文件。对流式 PCM，考虑 [AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode) 和有容量限制的播放队列，处理半帧、采样率转换和短时欠载。
- 可用 [getOutputTimestamp](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/getOutputTimestamp) 估算输出位置。首包、首个有效语音帧与实际听感分别验证，不能用上游宣传的最低延迟推算整场等待。

## 本地实现顺序与验收建议

1. **先让现有 Runtime 能判断是否真的播完。** 保留 speak 工具及 reply_to。每次获准的发言有独立播放编号，分句携带序号。
   Speech 报告音频块、流结束或故障，播放器报告起播、已播进度与结束原因。只有有效编号、正常流结束且最后一帧播放完三个条件同时满足，Runtime 才提交已答。
   旧版字幕模式继续走原有时钟。预备稿先只备文本，避免撤稿还消耗推理。人工发言共用播放控制，文字小助手保持即时。
2. **本地接入一个语音源和一个模型。** Studio 从本地回环地址提供页面，开播手势启用音频。
   本地服务独立加载语音模型，向播放器提供采样率、通道数和有序音频。先只测 1 倍速。
   浏览器加载本地允许使用的 VRM，无需上传。嘴型读取正在播放的信号，停顿、欠载、打断时回零，渲染失败时保留字幕和声音。
3. **验收打断与恢复。** 暂停时冻结消费、嘴型和字幕，对上游限流，恢复后续播。
   打断或接管时先使旧编号失效再停声、清缓存、取消请求。若首帧前失败，可明确提示后以字幕继续。
   若半途断流，保留已播进度和待答，不自动从头播。没有字级时间戳就按已播完的分句记进度。
   旧架构草案把暂停视为终止，SIM-09 支持冻结恢复，本提案优先保持现有交互。断流和恢复策略须在实现前补回归。
4. **对比测量。** 同一台机器同一语料，分开记录冷启动与预热，报告样本数、中位和 P95。比较首包、首声、停声、断流次数、
   峰值内存或显存、角色帧率及实时率（合成时间除以音频时长）。保留 SIM-09 模拟时间指标，新增实际播放指标独立统计。
   按消息编号对照完答、漏答和重复数，文字合答单列。第一轮请 Owner 盲听自然度、报价读音、停顿和情绪，再决定默认模型。

| 固定输入或操作 | 检查点 |
| --- | --- |
| 「云雀 75 的模拟价是 269 元，预算 300 元还剩 31 元。」 | 型号、价格和单位不漏读，字幕与语音一致 |
| 「用 USB-C 连接电脑，再按 Fn 加 F2。」 | 中英切换、缩写、按键组合是否清楚 |
| 「先称 15 克咖啡粉，按 1 比 15 注水，总水量是 225 克。」 | 节奏自然，比例与小数类读法另加样本 |
| 「你好」配五秒静音缓冲，分别在合成中、首帧前、播放中打断 | 旧帧不能复活，已答为零，嘴型归零，交接后新回复只计一次 |
| 同一句发两次，第二次开始后收到第一次的结束通知 | 按播放编号隔离，不能按台词判重 |
| 暂停后恢复、丢失中间一块、正常结束但最后一块仍排队 | 不误报完答、不跨缺口跳播、不因合成结束提前闭嘴 |

## 许可与交付边界

- [VRM 元数据规范](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/meta.md)
  分开描述扮演、商用、修改和再分发。先用自有或有明确许可的形象，随仓库分发前逐个核对模型、贴图和动作条款。
- LiveTalking 代码标注 Apache-2.0。上游 [Wav2Lip](https://github.com/Rudrabha/Wav2Lip#non-commercial-open-source-version)
  的公开版明确限制商用。具体第三方权重需查来源，不能由框架许可证推定。本轮未引入代码、模型、音色或角色资产。
- 本轮文档任务分支 docs/v07-avatar-speech，工作区 .worktrees/v07-research，基线 main 7d1ca74fc4da8b9907e98928d98d746c38a1771b。
  只读对照 SIM-09 208ce8163147ad8b062aa73c3d500ed5c20dbb66、主目录 AGENTS.md、STATUS.md、ADR 0002/0004 和架构草案。
  写入范围为本单及 ADR 0009。主目录 STATUS.md 单独更新。后续实现另开任务，待明确集成基线后从包含 Studio 的版本开始。
- 已阅读上游文档与关键代码，在 Chromium 149 做了静音对照。文档基线 UV_OFFLINE=1 make check 通过，含 10 项契约测试。
  未调用付费 API、未运行语音模型、未加载 VRM，未验证目标电脑首声延迟、口型效果或长时间稳定性。
