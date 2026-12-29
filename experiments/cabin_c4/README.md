# 雪屋 C4 离线实验

目标是保留原图人物的面部特征，让肩膀、围巾和手有小幅动作，同时固定雪屋背景。
[实验记录与验收范围](../../docs/tasks/ava-09-cabin-c4-experiment.md)包含回放结果。这里的参数只适用于这一个机位和八句口播。

## 先选复现起点

- 已有同一轮的 C2 和 C3 时，直接执行最后的背景合成和测量。两条视频必须逐帧对齐且音轨相同。
- 已有授权原图和原始母带时，跳过语音生成。原图为 1672×941 PNG，母带为 32.4 秒单声道 48 kHz PCM16 WAV，共 1555200 个采样点。
- 只有授权原图时，可用 Studio 的本地 Kokoro 生成时间对齐的新母带。新音频的音色细节和重新推理的画面可能不同。

Git 中只保留代码、实验说明、版本和公开权重校验值。素材、授权资料、模型、运动模板和输出均需在仓库外自行保管。只在授权范围内运行，发布或商用前须另行核对各项目及权重许可，尤其是 InsightFace 的预训练模型。

## 环境与权重

记录环境为 Linux、Python 3.11.13、FFmpeg 和 ffprobe 6.1.1、PyTorch 2.10.0 与 CUDA 12.8。需要 libx264。使用 Python 3.11 或更高版本校验 RVM 权重。五卡阶段使用 FP8 和 FlashAttention，先核对计算能力、显存和调度授权。

三个 lock 文件记录原实验镜像中的版本。`runtime.lock` 列出基础环境的关键包，另外两个文件分别列出两个虚拟环境的增量包。原环境继承了系统包，OpenCV 4.13 的 NumPy 声明与实装的 1.26.4 有冲突，MediaPipe 也沿用镜像现有的 cv2。这些快照无法保证从空环境解析成功。下面的增量安装仅适用于同款已准备好的镜像，其他机器需先解决基础依赖并复验。保持主仓库和 Studio 环境独立。

```bash
cd experiments/cabin_c4
umask 077
# BASE_PY 指向预装基础依赖的 Python，ENV_DIR 指向仓库外的私有目录。
for name in liveavatar portrait; do
  uv venv --python "$BASE_PY" --system-site-packages "$ENV_DIR/$name"
  uv pip install --python "$ENV_DIR/$name/bin/python" --no-deps -r "$name.lock"
done
LA_PY="$ENV_DIR/liveavatar/bin/python"
LP_PY="$ENV_DIR/portrait/bin/python"
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 NO_ALBUMENTATIONS_UPDATE=1
export IMAGEIO_FFMPEG_EXE="$(command -v ffmpeg)"
CUDA_VISIBLE_DEVICES="" "$LP_PY" -m unittest -q test_cabin
```

分别准备以下源码目录和已核对的权重。变量均使用绝对路径。

| 变量或目录 | 来源及版本 |
| --- | --- |
| LA | [LiveAvatar 源码](https://github.com/Alibaba-Quark/LiveAvatar/tree/c3c47d031d8bf3247428333c1fe610579c71a551) |
| LP | [LivePortrait 源码](https://github.com/KlingAIResearch/LivePortrait/tree/9b294b3d0536135442ea73cb01e6cb3ca7029dd3) |
| ckpt/Wan2.2-S2V-14B | Wan-AI/Wan2.2-S2V-14B @ dab4e9c55bbe4c8c4d03db1c2c98c7f0ac9c454b |
| ckpt/LiveAvatar | Quark-Vision/Live-Avatar @ 92cdccd12a91e8a63767a7c821b7c75e51d5a172 |
| ckpt/liveportrait 与 ckpt/insightface | KlingTeam/LivePortrait @ 82a4fa6735ca58432b6ce39301b4b9ee066dea47，两个目录也要在 LP/pretrained_weights 下可见 |
| ckpt/rvm_resnet50_fp32.torchscript | [RobustVideoMatting v1.0.0](https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_resnet50_fp32.torchscript) |
| TTS_MODELS | 可选，包含 Studio 用的 kokoro-multi-lang-v1_1 目录，见 prototypes/studio/speech.py |

将 WEIGHTS 指向 ckpt 的父目录。在本目录执行以下校验，范围为上表的推理权重和配置，语音包另备。

```bash
manifest="$PWD/models.sha256"
(cd "$WEIGHTS" && sha256sum -c "$manifest")
```

## 执行顺序

JOB 为仓库外私有工作目录，IMAGE 为已授权 PNG。各阶段要求新的输出子目录，失败后换新目录重跑。中间文件包含人脸数据，两个 810 帧蒙版合计约 1.5 GB。只使用可信的上游源码和模型，避免加载外来 pickle。示例卡号需按实际可用资源调整。

```bash
# 可选。已有原母带时，直接将 MASTER 设为其绝对路径。
"$LA_PY" voice.py --models "$TTS_MODELS" --out "$JOB/audio"
MASTER="$JOB/audio/master.wav"

CUDA_VISIBLE_DEVICES=0,1,2,3,4 "$LA_PY" drivers.py \
  --liveavatar "$LA" --ckpt "$WEIGHTS/ckpt" --image "$IMAGE" \
  --master "$MASTER" --out "$JOB/drivers"

CUDA_VISIBLE_DEVICES=0 "$LP_PY" portraits.py --liveportrait "$LP" \
  --drivers "$JOB/drivers" --image "$IMAGE" --master "$MASTER" --out "$JOB/faces"

"$LP_PY" background.py --c2 "$JOB/faces/C2.mp4" --c3 "$JOB/faces/C3.mp4" \
  --rvm "$WEIGHTS/ckpt/rvm_resnet50_fp32.torchscript" --device cpu --out "$JOB/C4"
"$LP_PY" measure.py "$JOB/faces/C3.mp4" "$JOB/C4/cabin.mp4"
```

1. `voice.py` 使用 Kokoro 的 0 号音色和 1.0 语速。开头留 280 ms，每句后留 180 ms。句长差在 40 ms 内时线性重采样以匹配原停顿，超过就停止。
2. `drivers.py` 顺序生成平静和有身体动作的两条驱动。使用种子 420、4 步 Euler、4 卡 DiT 加 1 卡 VAE、17 段各 48 帧。补静音后生成，截取 810 帧，得到 704×384 的静音驱动。
3. `portraits.py` 提取动作并用原图重绘脸部。`motion.py` 取平静片段第 793 帧（从零计）校正口型，处理眨眼和停顿。每批 162 帧另加同一个起始参考帧，拼接时去掉参考帧。整理后的入口按单卡顺序处理五批。
4. `body.py` 用面部关键点对齐脸与身体，C2 保留较大动作，C3 减小头肩位移并缓和手势。`background.py` 从 C2 的不同帧提取无遮挡背景，叠加 C3 的人物并补回右侧浅色袖口，保留 C3 原音轨。
5. `measure.py` 对比八处背景与首帧的位移，依次输出横向和纵向的 P95−P05、横向和纵向最大绝对值，单位为像素。请同时检查发丝、肩线、手指、围巾和右袖边缘。

更换构图、服装或台词后，先重定语音停顿、动作时段、袖口区域和测量框。当前脚本没有实时服务接口。
