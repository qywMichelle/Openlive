# AVA-01 · 雪屋第一章的离线媒体约定 v0.1

基线为 46abbcc44cd26e60dd74942fcef6a824f5358bbb。Mac 负责本任务文档、相邻 JSON 样例和状态。云端独立验证，不改 Studio。当前是进程内实验约定，未接入生产代码。本轮仅模拟雪屋首章的授权带声短片，样例时长 1800 毫秒。

## 谁控制什么

- Mac Runtime 决定当前有效轮次。浏览器只按实际媒体时钟报告进度。媒体服务只管理生成、资源和取消，不决定是否已播完、是否回答了观众。现有本地视频路径继续使用 prototypes/cabin/takes.mjs，不更改 voice.play(text, turn)。
- Runtime 发送 turn.start、turn.cancel。服务发送 turn.ready、turn.cancelled、turn.error。播放器发送 playback.progress、playback.paused、playback.resumed、playback.ended。服务接收结束回执后释放资源。所有时间都是非负整数毫秒。
- 每条消息必须包含 version、type、session_id、turn_id、seq。版本字符串为 0.1，两个 ID 为非空字符串。seq 从 1 起，按发送方与两个 ID 的组合单独递增，不跨发送方比较。消费端拒绝过期序号。重发同一请求可返回缓存结果，不能创建新任务或触发第二次播放。相同轮次更换请求内容应返回冲突，原任务保持不变。
- start 仅接收样例中登记的 avatar_id 和 speech.audio_id，禁止实际路径、外部 URL、凭据和未知资源。ready 携带 media_id、正整数 duration_ms 和固定 audio_owner=media。一个轮次最多一个有效音源，播放视频时不得另起 TTS。ready 只代表可播放。
- 播放事件携带 played_ms，不可倒退或超过 duration_ms。暂停时停止推进，恢复从同一位置开始。仅有效轮次在播放中收到实际结束回执，且 played_ms 等于时长，才可记为完成。服务端计时到期不能充当结束回执。
- 暂停与取消分别处理。普通暂停保留本地视频，短暂插问可复用现有本地播放位置。若替换或废弃生成任务，Mac 先立即静音、移除并使旧轮次失效，再发送取消，不等待网络确认。已取消轮次不得复活。任何新的生成请求使用新 turn_id。不要用生成时长估算可续播的字幕。
- 排队中、生成中、已就绪、播放中和暂停中均可取消。服务清理后回 turn.cancelled。重复取消只确认原结果。取消先于 start 到达时也记为已取消，拒绝后来的旧 start。终态保留去重记录至会话清理。断线在测试中等同本会话全部未结束轮次取消，重连使用新 session_id。
- 服务错误 turn.error 包含 code 和 retryable。missing_asset 不可重试，timeout、internal 可在新轮次重试，取消使用 turn.cancelled。首声前失败允许本地回退一次且先释放旧音源。已有实际进度后失败必须停播并提示，不从头补读、不记完成。终态收到迟到的 ready、progress 或 ended 不产生新副作用。

## 如何验收

相邻 ava-01-cabin-media.json 提供两条独立时间线。每步第一列是接收方应采取的动作，第二列是投递的消息。ignore 模拟网络中已经在途的旧消息，服务完成取消后不得重新生成该消息。复验时使用可控时钟、合成数据，断言活跃任务、音源数量、完成次数与最终释放。传输方式、线上时延、硬件选择和通用场景接口留待后续决定。
