# OPS-05 · 本机 Kokoro 时延基准

基线 d578d5d865e7cfa7d50726acdef0f0a98a526237，分支 feat/ops-05-mac-studio，工作区 .worktrees/ops-05。
按 STATUS.md 在 M3 Pro 评估中文口播。只读 Studio 的 speech.py、local.py 及模型目录。
只改 prototypes/studio 下的 benchmark_voice.py、test_benchmark_voice.py、README.md、本单和 STATUS.md。
不改协议、依赖或语音参数。使用本地 Kokoro，不访问外部服务。

- 测量加载耗时、首个可用 PCM 分句、总生成时间与音频时长的比值。分别报告首次和预热后请求。
- 用可控时钟测试多分句、不完整数据及合成失败。缺模型或合成失败时返回非零，不能报告为成功。
- 在 Studio 运行 Python 单测、Node 测试和真实模型基准，在根目录运行 make check。
  合成数据不含浏览器播放延迟。人工在试播页核对口型、打断和续播。

## 本机交接

- macOS 26.6.2、M3 Pro、18 GB、Python 3.11.16、sherpa-onnx 2.0.4。离线安装的 FastAPI 0.141.1、
  NumPy 2.4.6 等与 voice/local.txt 有差异。两个环境 pip check 通过。主检出用锁文件 SHA-512 校验
  three、three-vrm、@esbuild/darwin-arm64 后执行 npm run build，没有完成 npm ci。
- 在本分支 prototypes/studio 运行 `.venv/bin/python benchmark_voice.py --models ../../../../../models`。
  引擎加载 4385.6 ms。首次首段 1471.8 ms，整篇 4634.8 ms，音频 9105.7 ms，RTF 0.509。
  第二次首段 952.0 ms，整篇 4959.6 ms，音频 9105.1 ms，RTF 0.545。仅一组样本，不能推断长期稳定性。
- `node --test *.test.js` 全部 135 项通过，`.venv/bin/python -B -m unittest discover -q` 全部 38 项通过。
  现有 Ruff 0.12.0 检查和格式通过。锁定的 make check 因无网络和缓存缺失未完成。
  系统 pytest 11 项通过，7 项 WebIDE 测试因不能监听回环端口报错。
- 主检出用 TestClient 和真实 Kokoro 走 /api/speech，18 段均收到结束标记。四个 VRM 和前端资源可读，
  /api/brain 确认外部决策关闭。压缩包和四个形象均通过下载器的校验。
- 本地生成的 dist/Studio3D.html 在 Chrome 验证播放、暂停、B 切 A、继续、切回 B 和自动弹幕问答。
  预览只对精确匹配的示例台词播放预先生成的音频，其他台词回退到字幕。其 FPS 数值为页面动画回调频率，
  不代表显示器实际呈现帧率。主检出的 dist/、工作区 models/ 和启动器只保留在本机。
- 用户在本机启动服务，确认 Python 仅监听 127.0.0.1:8113。Chrome 另开实时测试页，默认小麦 B，
  离线 Agent、Kokoro、1 倍速，关闭自动弹幕和弹幕小助手。开场期间发送「预算 286 元，办公室需要安静的键盘，有什么推荐？」。
  观察到口播字幕包含 286 元与云雀 75，浏览器正在播放音频，弹幕从待答到主播回复中再到主播已答。
  独立测试页已关闭，用户原场次保留。
- 复盘仅此一条完整回复。模拟时钟首字 9.40 秒，答完 19.90 秒，分项为排队 3.20 秒、决策 0.00 秒、
  候播 6.20 秒和播放 10.50 秒。首字包含开场等待，不可用于推断实际首声。音画同步、换模峰值内存和实体手机表现未验证。
