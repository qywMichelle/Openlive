# AVA-19 · 雪屋短句实时画面

基线 231f21b0b4ffcc7031094cf643d3cabd6d8a6e4d。Mac 负责 prototypes/studio 的语音片段授权、回环转发和本地入口，prototypes/cabin 的画面同步、回退、相应测试及 STATUS。云端独立负责固定雪屋形象、短句推理与逐帧输出。AVA-01 的整片实验、AVA-14 的一次性成片读取和当前 C4 录播不迁移，使用独立端口及新版本。现有语音仍由本机 Web Audio 独占。

## 当前分工

[GitHub 只读盘点单](https://github.com/qywMichelle/Openlive/blob/5d5b38dee3f912074c84720fc78c9cca5c2d8df4/docs/tasks/cloud-current.md) 的 AVA-19-INV 优先。等 review/ava-19-inventory 的 docs/tasks/ava-19-inventory.md 和完整提交号，确认有无可复用实现、真实推理首帧、可取消性、私有转发和五卡窗口。后续 CPU 联调与 GPU 实验各自等待调度。未取得真实服务及授权转发，不把旧片读取能力视为可生成口型。

## Mac 候选与复验

- 使用 AVA-18 私有素材按原方式运行 build-studio.mjs。仅在获批的转发就绪后，以独立 Studio 端口启动 local.py，传入 `--cabin --voice kokoro --port "$STUDIO_PORT" --cabin-frame-port "$APPROVED_FORWARD_PORT"`。访问本机 `/?host=1`，开播前启用声音与「云端画面」。默认关闭，不自动建隧道。录播入口沿用原选项。不要将转发指向未核实的服务。
- 页面在主动讲解和回答时用短句合成，提前准备也会申请画面。语音可能包含回答中复述的观众内容。人工发言不申请画面。转发的只有片段标识、摘要、采样数及合成语音，不转发文字、商品照片、身份或密钥。开关在本页内保留，结束后可关闭。
- Studio 只接受同源请求。Kokoro 短句带 X-OpenLive-Frames 请求头时才签发一次性 frame_id，15 秒过期，最多保留 12 个。暂停过久可能使后续片段失效。POST /api/cabin/frames/{key} 仅消费本机已登记音频。OLV1 头与长度约定见盘点单后续草案。最多三条回环连接，12 秒上限。仅支持单声道 24 kHz PCM16、最长 6.4 秒。校验回显和 JPEG 基线帧头，再向浏览器逐帧传输。
- 画面按 Web Audio 当前时间选取 25 fps 对应帧，最多落后两个帧号。无匹配画面回退商品展示。确认特写仍在、手动镜头优先、暂停冻结、恢复跟随、弹幕后原句边界让出、人工接管和结束释放旧画面。无响应和错误回显均不能阻塞语音。

## 2026-12-30 验证

- make check 通过，包括 Ruff 与 67 项 pytest。node --test prototypes/cabin/*.test.mjs 通过 56 项。在 prototypes/studio 运行 node --test *.test.js 通过 144 项，语音环境 python -B -m unittest discover -q 通过 92 项。合计 359 项。私有雪屋构建通过。
- 隔离 Chrome 使用实际本地 Kokoro、规则讲解和回环 CPU 红蓝交替 JPEG。1.2 秒采到 31 个颜色状态（含首帧）。检查暂停、切镜、弹幕答完后恢复、人工发言不请求画面、结束、默认关闭无帧请求和错误回显后继续口播。复核后将画面刷新与 80 毫秒界面更新分开，补人工接管限制和并发过载检查。
- 未用云端推理、真实转发或新生成的人像。色帧测试无法判断端到端同步、面部表现、网络抖动或连续十分钟表现。原 AVA-18 试播和本机启动器保持原状。
