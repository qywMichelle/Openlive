# AVA-08-CLOUD · 雪屋首章单条短片的推理前检查

**可进入审批，暂不启动推理。** LiveAvatar 五卡入口接受一张本地图和一个本地 WAV。约 3 秒的讲解建议按 48 帧跑两段，一次进程组只输出一个 MP4。对生成结果先数帧，再用未补齐的原声封装。CPU 实测发现，上游合成命令会把配给 2.44 秒画面的 3 秒音频截到 2.432 秒。模型生成、口型和浏览器绑定仍待验证。

基线 `test/ava-07-cabin-routing` 的 `73e6dc23df33014822b1e62cba52b7f28cea9dcc`，独立分支 `review/ava-08-liveavatar-preflight`。仅交付本单。读过 AGENTS、STATUS、[AVA-01](../tasks/ava-01-cabin-media.md)、[AVA-07](../tasks/ava-07-cabin-routing.md) 和雪屋播放器。只读上游公开源码、文件清单和指定位置的元数据，临时目录仅做 CPU 媒体实验与根检查。未执行上游代码、安装推理环境、下载权重、占卡、改变作业或启动服务。

## 先确定短片要替换的内容

[首章原文](../../prototypes/cabin/show.json#L2)的第一句是“窗外下雪了，今天来试一条驼色格纹围巾。”建议首试只用这句，自然语速录制或离线合成，按实际 WAV 长度计算。3 秒仅为封装样本。

[场景](../../prototypes/cabin/scene.mjs#L14-L21)把首章两句连成一段。[chapterFor 和 bindTakes](../../prototypes/cabin/takes.mjs#L1-L6)按非回复轮、章节和整段文本匹配，[绑定时](../../prototypes/cabin/takes.mjs#L64-L80)不比对文件里的台词。把单句绑定到正式首章会让后一句未说就被算作整章完成。Mac 可先在隔离试播中用同一句文本验证 RecordedTrack。若要直接替换现有整章，须用两句连读的一个 WAV，重新计算分段，保留同一播放路径。不要把单句冒充整章。

## 五卡入口与一次退出（静态核实）

固定 [Alibaba-Quark/LiveAvatar @ c3c47d031d8bf3247428333c1fe610579c71a551](https://github.com/Alibaba-Quark/LiveAvatar/tree/c3c47d031d8bf3247428333c1fe610579c71a551)。下列参数和控制流来自源码，实际推理尚未运行。

1. [五卡脚本](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/infinite_inference_multi_gpu.sh#L1-L27)固定了设备、端口、样例和 `--num_clip 10000`，也没有转发额外参数。获批后只取其中的 `torchrun --nproc_per_node=5` 启动 `minimal_inference/s2v_streaming_interact.py`，使用调度分配的五张卡和空闲端口，禁止直接执行该脚本。[分布式分支](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/minimal_inference/s2v_streaming_interact.py#L351-L392)要求至少五进程、`--num_gpus_dit 4 --enable_vae_parallel --ulysses_size 1`。固定五进程，rank 0–3 各执行一步，rank 4 接收并解码。保留 `--task s2v-14B --size '720*400' --sample_steps 4 --sample_solver euler --sample_guide_scale 0 --offload_model False --convert_model_dtype --base_seed 420`。尺寸是[面积约束](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L591-L604)，实际宽高还依赖原图。
2. [参数与默认样例](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/minimal_inference/s2v_streaming_interact.py#L45-L85)、[保存与图像](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/minimal_inference/s2v_streaming_interact.py#L142-L197)、[音频与分段](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/minimal_inference/s2v_streaming_interact.py#L213-L281)和[实际传参](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/minimal_inference/s2v_streaming_interact.py#L502-L529)相互对应。显式传 `--prompt`（动作描述）、`--image`（单张 RGB 图）、`--audio`（完整路径不含 `+` 的单个 WAV）、`--save_file`（新建私有目录中的唯一 MP4）。禁用 TTS、提示词扩写、多人物、姿态视频与在线解码，不传相关开关。[图像读取](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L750-L775)和[单音轨分支](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L876-L898)会自行建立参考历史，无需输入 73 帧真人视频。
3. [加载入口](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/minimal_inference/s2v_streaming_interact.py#L453-L497)使用 `--ckpt_dir` 指向完整的本地 Wan 子集，`--training_config liveavatar/configs/s2v_causal_sft.yaml` 提供 [LoRA 参数](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/configs/s2v_causal_sft.yaml#L59-L63)。保留 `--load_lora`，`--lora_path_dmd` 指向已核验的本地 `liveavatar.safetensors` 文件。[加载器](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/utils/load_weight_utils.py#L68-L91)遇到仓库 ID 会尝试联网。预先检查文件存在、设离线模式并关闭出网。首试按[短任务建议](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/README.md#L188-L195)显式设 `ENABLE_COMPILE=false`，关闭[条件编译](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/inference_utils.py#L1-L23)。README 提到 `ENABLE_FP8`，此入口实际[解析开关](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/minimal_inference/s2v_streaming_interact.py#L307-L334)为 `--fp8`，还检查 `torch._scaled_mm`。沿用五卡脚本的 FP8 前须验证算子和内存预算，记录实际精度，缺失时停止。
4. [单次调用与保存](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/minimal_inference/s2v_streaming_interact.py#L534-L600)只调用一次生成函数，rank 4 汇总后写一个文件，随后同步设备、销毁进程组并返回。指定 `--save_file` 跳过自动命名，提前建父目录。关闭启动器重试，要求五进程全退出且文件验收通过。没有按秒停止、保留完整原声或首帧回调的 CLI。超时由外层作业管理。

### 最少段数怎么算

- [输出帧率](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/configs/shared_config.py#L16-L19)为 25 fps。[S2V 配置](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/configs/wan_s2v_14B_modified.py#L51-L66)为 73 帧运动历史、每块 3 个潜帧。[生成循环](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L932-L950)和[分块](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L1029-L1068)对 `--infer_frames 48` 算出 `(48+3+73)//4 − (73+3)//4 = 12` 个潜帧，即四块，每块对应 12 帧。解析器帮助只说 4 的倍数，循环还会整除 3。一个完整块需 12 帧，多段时首段还要在末块[广播参考](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L1110-L1116)给[下一段](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L998-L1002)，单块会先命中首块分支而跳过广播，下一段有等待风险。不能认定任意 4 的倍数或更短配置可用。首试固定脚本的 48，不用 `--frame_num` 控制时长。
- [音频入口](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_audio_encoder.py#L1-L12)复用 [Wav2Vec2 提取](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/modules/s2v/audio_encoder.py#L55-L89)，重采样至 16 kHz，按 50→30 Hz 插值。若插值后有 M 步，[分桶](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/modules/s2v/audio_encoder.py#L164-L217)取 `nr=floor(M/(48×30/25))+1`，末尾越界补零特征。[调用](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L447-L460)后 [限制段数](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L876-L883)，再[循环](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L936-L940)。实际次数为 `min(nr, --num_clip, max_repeat)`，省略段数时先取 nr，内部 [max_repeat 默认一百万](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L670-L701)，没有同名入口参数。特征补零不会补长保存用的 WAV。
- [流式 VAE](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/modules/vae_streaming.py#L612-L650)先用运动潜帧预热，[首块另去 3 帧，后续拼接](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L1118-L1147)。按每块解出 12 帧推算，R 段预计共 `48R−3` 帧。1 段约 45 帧，2 段约 93 帧。这是源码推算，首块裁剪可能影响口型起点，需实测，不自动把音轨平移 120 毫秒。
- 保留授权原件，另制 48 kHz 单声道 PCM WAV，核听无截断后，记副本总采样数为 S。目标 `F=ceil(S/1920)` 帧，最少计划 `R=ceil((F+3)/48)` 段。另存驱动副本，尾部补静音至 `48R×1920` 个采样，降低分桶不足和自动合成提前裁画面的风险。传 `--infer_frames 48 --num_clip R`，把 R 替换为正整数。3 秒为 144000 采样、75 帧，传 `--num_clip 2`，驱动补到 3.84 秒。实际可读画面不足 75 帧则拒收。段数只限制一次生成内的循环，不能靠 `--num_clip 1` 指代一条任意长度的短片。

## 必要增量与条件

**已核实。** [权重构造](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/causal_s2v_pipeline_tpp.py#L121-L186)和[模型配置](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/configs/wan_s2v_14B_modified.py#L8-L20)对应下表。按 [Wan 文件清单](https://huggingface.co/Wan-AI/Wan2.2-S2V-14B/tree/dab4e9c55bbe4c8c4d03db1c2c98c7f0ac9c454b)和 [LoRA 清单](https://huggingface.co/Quark-Vision/Live-Avatar/tree/92cdccd12a91e8a63767a7c821b7c75e51d5a172)的固定版本逐项加总。仅定点检查默认 Hugging Face、ModelScope 缓存、项目及上游惯用的模型目录与指定文件元数据，未发现可直接复用的权重。未扫描共享盘，其他位置是否有可复用副本未知。

| 首试子集 | 清单字节数 |
| --- | ---: |
| Wan2.2-S2V-14B 的 config.json、四片 diffusion_pytorch_model 及索引 | 32,591,755,898 |
| models_t5_umt5-xxl-enc-bf16.pth 和 google/umt5-xxl 四个分词文件 | 11,383,374,499 |
| Wan2.1_VAE.pth | 507,609,880 |
| wav2vec2-large-xlsr-53-english 的 model.safetensors、config、preprocessor_config、tokenizer_config、special_tokens_map、vocab 五个 JSON | 1,261,944,910 |
| Live-Avatar 的 liveavatar.safetensors | 1,352,769,792 |
| 合计 | **47,097,454,979** |

不重复取音频模型的 bin、Flax 副本、语言模型、示例媒体或其他任务的权重。当前 Python 包目录的版本标记有 Torch 2.10.0、torchvision 0.25.0、FlashAttention 2.8.3、Transformers 5.3.0、PEFT 0.18.1、Diffusers 0.37.0、NumPy 1.26.4。前两项与[参考组合](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/README.md#L110-L143)不同，Transformers 和 PEFT 超出[上游约束](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/requirements.txt#L1-L16)。未见 decord、imageio、imageio-ffmpeg、easydict、ftfy、dashscope 和 FA3 的安装标记。仅核对目录名，未导入测试。FFmpeg 和 ffprobe 已可用。

**规划估算。** 若无复用，权重净下载约 47.10 GB（43.86 GiB）。另为依赖下载粗留 6–12 GiB，按实际锁定的 CUDA wheel 和缓存重新核算。建议一个私有持久卷至少能用 120 GiB，含 44 GiB 权重、约 30 GiB 环境与安装包、20 GiB 编译缓存，其余供临时文件和余量。只存一份权重，若缓存与工作副本需复制，再加 44 GiB。文件系统报告本地临时区约 501 GiB、候选持久卷约 237413 GiB 可用，均为检查时的卷级读数。个人配额、持久性保证及预留空间未确认。

批准后隔离 Python 3.10、Torch 2.8.0 + torchvision 0.23.0（cu128）、匹配的 NCCL/cuDNN，按 Hopper 推荐优先评估一个可信来源的 FA3 构建，核对 ABI。[注意力分支](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/modules/attention.py#L179-L216)还会选 cuDNN，不能由已装 FA2 推断运行路径。锁定 Transformers 4.49.0–4.51.3、兼容 tokenizers、PEFT 0.17.1、Diffusers ≥0.31、Accelerate ≥1.1、NumPy 1.23.5 至 <2，以及上列缺项和 safetensors、huggingface_hub、PyYAML、einops、Pillow、tqdm、regex、librosa 等导入依赖。验证 [dashscope 顶层导入](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/utils/prompt_extend.py#L13-L24)，不配置凭据或调用扩写。不拉训练、多人、Gradio 或 TTS 模型。此为静态依赖候选，未验证解析、编译或离线加载。

[代码声明](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/README.md#L229-L232)将大部分代码标为 Apache-2.0，注明研究预览。两份公开模型卡及[内含音频模型卡](https://huggingface.co/Wan-AI/Wan2.2-S2V-14B/blob/dab4e9c55bbe4c8c4d03db1c2c98c7f0ac9c454b/wav2vec2-large-xlsr-53-english/README.md)均标注 Apache-2.0，两库元数据均未设访问门槛。留存来源、版本、哈希和许可，若再分发按 [Apache-2.0 第 4 条](https://www.apache.org/licenses/LICENSE-2.0#redistribution)处理许可证、修改声明和适用的 NOTICE。第三方包及图像、声音、台词的使用和回传权限须另核。

## CPU 封装验收

[保存实现](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/utils/utils.py#L90-L121)先用 imageio/libx264 写视频，[配音实现](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/liveavatar/models/wan/wan_2_2/utils/utils.py#L26-L87)取视频和传入音频、编码 AAC，再用 `-shortest` 替换原文件。若编码或合成异常，部分路径只记日志。因此要检查文件、流和解码，不能凭进程正常退出确认成功。

实测 Linux FFmpeg、ffprobe、ffplay 6.1.1-3ubuntu5。以下均为合成信号。输入限定为起点 0、连续 25 fps 画面与首采样作为零点、时间基 1/48000 的 48 kHz 单声道 PCM WAV。先核输入时间基、采样数及时间戳，异常即停。只取第一个视频流和独立原声，丢弃中间文件已有的音频。按原声向上对齐整帧，只裁多余画面，尾音后补不足 40 毫秒静音。真实短片还须核实驱动副本与原声的同源性、首尾发音和原声完整性。没有获准的原声或发现音轨不明时拒收。

| 输入 | 视频帧 / AAC 解码帧 | 视频末帧 PTS | 音频末帧 PTS | 两流终点 / 容器时长 | 末端差 | 实测主音 | ffplay 耗时 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 无声 3 s + 3 s WAV | 75 / 141 | 2.960000 | 2.986667 | 3.000 s | 0 ms | 439.99 Hz | 3.209 s |
| 无声 3 s + 2.410 s WAV | 61 / 115 | 2.400000 | 2.432000 | 2.440 s | 0 ms | 660.00 Hz | 2.640 s |
| 已含 880 Hz 的 3.720 s 视频 + 3 s WAV | 75 / 141 | 2.960000 | 2.986667 | 3.000 s | 0 ms | 439.99 Hz | 3.201 s |

三例都只有 H.264 yuv420p 320×180 视频一条、有声 AAC 48 kHz 一条，完整解码无错。解码首帧 PTS 均为 0 秒，此后严格递增。表中 PTS 单位为秒，终点按末帧 PTS 加有效时长算。AAC 首包 −0.021333 秒是编码预留，解码 PCM 含尾部填充，不能用包数或裸 PCM 长度代替播放时长。两类输出分别解出 144384 和 117760 个采样，最后超过绝对幅值 500 的采样约在 2.99994 和 2.40998 秒。ffplay 用软件渲染和虚拟声画设备播至自动退出，墙钟包含启动和缓冲。媒体时钟分别为 3000、2440、3000 毫秒，未进行浏览器或真人听感验收。

**反例与补齐复核。** 将 3 秒 WAV 与 61 帧画面按上游选流和 `-shortest` 配对，AAC 仅余 2.432 秒，少 568 毫秒。下方 pack 返回 3 且未生成文件。另用 3.840 秒驱动副本配 93 帧模拟视频，上游方式得到 3.720 秒视频和 3.712 秒音频。改取原始 3 秒 WAV 重封装，解码通过，与表中第三例的输出逐字节相同。

### 封装与复核命令（Bash，仅用下方生成的固定格式输入）

```sh
set -eu
umask 077
export CUDA_VISIBLE_DEVICES=""
qa="$(mktemp -d)"
cd "$qa"
ff() { ffmpeg -nostdin -v error -xerror "$@"; }
ff -f lavfi -i color=c=teal:s=320x180:r=25:d=3 -an -c:v libx264 -pix_fmt yuv420p raw.mp4
ff -f lavfi -i sine=f=440:r=48000:d=3 -c:a pcm_s16le full.wav
ff -f lavfi -i sine=f=660:r=48000:d=2.41 -c:a pcm_s16le short.wav
ff -f lavfi -i color=c=blue:s=320x180:r=25:d=3.72 \
   -f lavfi -i sine=f=880:r=48000:d=3.72 -c:v libx264 -pix_fmt yuv420p -c:a aac mixed.mp4
pack() {
  test "$(ffprobe -v error -select_streams a:0 -show_entries stream=time_base -of csv=p=0 "$2")" = 1/48000 || return 2
  test "$(ffprobe -v error -select_streams v:0 -show_entries stream=avg_frame_rate -of csv=p=0 "$1")" = 25/1 || return 2
  samples=$(ffprobe -v error -select_streams a:0 -show_entries stream=duration_ts \
    -of csv=p=0 "$2")
  frames=$(( (samples + 1919) / 1920 ))
  available=$(ffprobe -v error -count_frames -select_streams v:0 \
    -show_entries stream=nb_read_frames -of csv=p=0 "$1")
  if [ "$frames" -lt 1 ] || [ "$available" -lt "$frames" ]; then return 3; fi
  ff -i "$1" -i "$2" -map 0:v:0 -map 1:a:0 \
    -vf "trim=end_frame=$frames,setpts=PTS-STARTPTS" \
    -af "apad=whole_len=$(( frames * 1920 )),asetpts=PTS-STARTPTS" \
    -c:v libx264 -pix_fmt yuv420p -c:a aac -ar 48000 \
    -map_metadata -1 -movflags +faststart "$3"
}
pack raw.mp4 full.wav full.mp4
pack raw.mp4 short.wav short.mp4
pack mixed.mp4 full.wav replace.mp4
if pack short.mp4 full.wav reject.mp4; then exit 1; else test "$?" = 3; fi
test ! -e reject.mp4
ff -i full.wav -af apad=whole_len=184320 -c:a pcm_s16le drive.wav
ff -i mixed.mp4 -i drive.wav -c:v copy -c:a aac -b:a 192k -map 0:v:0 -map 1:a:0 -shortest intermediate.mp4
pack intermediate.mp4 full.wav restored.mp4
ff -i short.mp4 -i full.wav -c:v copy -c:a aac -b:a 192k -map 0:v:0 -map 1:a:0 -shortest cutoff.mp4
for f in drive.wav intermediate.mp4 restored.mp4 cutoff.mp4; do
  ffprobe -v error -show_entries stream=codec_name,duration -of compact "$f"
done
for f in full.mp4 short.mp4 replace.mp4; do
  ffprobe -v error -show_entries format=duration:stream=codec_name,pix_fmt,sample_rate,start_time,duration,nb_frames -of compact "$f"
  ffprobe -v error -show_frames -show_entries frame=media_type,pts_time,duration_time -of csv=p=0 "$f" |
    awk -F, '/^(audio|video),/ {k=$1; if(!n[k]++) first[k]=$2; last[k]=$2; end[k]=$2+$3}
      END {for(k in n) print k,n[k],first[k],last[k],end[k]}'
  ff -i "$f" -map 0:v:0 -map 0:a:0 -f null -
  time env SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy SDL_RENDER_DRIVER=software \
    ffplay -loglevel error -nostats -autoexit "$f"
done
```

同一目录核对 16 位单声道 PCM。第 0.1 至 2.1 秒按正向过零估频，末端阈值仅用于上述合成音。

```python
from array import array
from itertools import pairwise
from subprocess import check_output

for name in ("full.mp4", "short.mp4", "replace.mp4"):
    cmd = ["ffmpeg", "-v", "error", "-xerror", "-i", name]
    pcm = check_output(cmd + ["-map", "0:a:0", "-ac", "1", "-f", "s16le", "-"])
    a = array("h", pcm)  # 小端主机
    edges = [i for i, (x, y) in enumerate(pairwise(a[4800:100800])) if x <= 0 < y]
    hz = 48000 * (len(edges) - 1) / (edges[-1] - edges[0])
    last = max(i for i, x in enumerate(a) if abs(x) > 500)
    print(name, len(a), hz, last / 48000)
```

## 批准后的一次性实验

**只需两项决策。** ① Owner 批准一张项目自制、非真人、无第三方角色的虚拟讲解员图和有书面使用许可的离线合成声，确认单句验证或整章替换及审阅范围。② Owner 批准指定来源下载、私有存储配额、隔离环境及一次五卡时间窗，安排资源交接与退出回收权限。未获准前维持现状。资料缺失、无空闲卡或配额未确认均阻塞实跑。

1. 图像选正面单人、嘴部无遮挡、无隐私元数据的横图。按批准文本制作一个无背景音乐的本地 WAV，留存来源及校验值。先完成文件检查与离线依赖验证，再申请独占五张已交接的 H800。独立放置只读权重、虚拟环境、编译缓存、临时目录和单次输出，禁止自动下载或访问外部服务。保留原作业。
2. 建议上限一张图、一条 WAV、一次启动、零重试。单句预留不超过 6 秒（最多 4 段），超过则先重算并确认预算，绝不裁讲解。冷启动含加载、编译、生成、封装共 30 分钟，最多 2.5 GPU·小时。任一进程失败、OOM、通信挂起、超时或剩余配额低于建议的 10 GiB 时停止，不发布 ready。按事先批准的退出方案只终止本作业组，核对五进程及显存回收，清理仅限本次临时片段和不完整输出。未获回收权限则不启动。完整成片只在授权私有目录留给指定审阅者，禁止上传到 Git。
3. [本地绑定](../../prototypes/cabin/takes.mjs#L89-L175)要求视频能加载、宽度有效、时长有限且正、≤180 秒、≤256 MiB，Web Audio 能解码并有绝对值 >0.001 的采样。Mac 在试播前选片，确认原声独占，无并发 TTS。[播放进度](../../prototypes/cabin/takes.mjs#L30-L80)以浏览器 currentTime、duration、ended 和错误状态为准。若按 AVA-01 记录，duration_ms 取最终实测时长，audio_owner 为 media。仅有效轮次无错自然结束且进度等于时长才算完成。首播前失败先移除再回退一次，有进度后失败停播提示，取消或迟到不记完成。不得沿用 AVA-06 的 1800 毫秒，不能用生成结束代替播放结束。

### 实跑后填写的指标

| 指标 | 采样与验收口径 |
| --- | --- |
| 首帧 | 单机单调时钟从启动进程组至 rank 4 首个去掉预热和裁剪帧的 RGB 块完成同步、可在 CPU 读取。需经批准增加私有计时点，无埋点就记未知。另记浏览器 play 到首次帧回调。 |
| 成片时间 | 同一起点至五进程正常退出、最终 MP4 关闭且全量解码与校验通过，另列重封装耗时。记录冷启动和输入时长。 |
| 峰值显存 | 从进程创建至退出按卡记录进程显存峰值及采样间隔（建议 100 ms），同时记各 rank 的 Torch 最大分配、保留量，报告最忙单卡与同步采样总峰值。离散采样可能漏峰。 |
| 音画偏差 | 分别报首帧差和有效终点差（音频减视频，毫秒），建议绝对值均 ≤40 ms，检查 PTS 连续、原话无缺字。流对齐无法证明口型同步。 |
| 人工口型 | Mac 与 Owner 正常速度听看，再逐帧对开头、中段、结尾至少三处可见唇动与对应声音，记录带方向的帧差、首块裁剪及跨段跳变。建议每处 ≤2 帧（80 ms），无持续漂移、断音、嘴部撕裂或形象跳变。无法辨认则记未判定。 |

上述门槛是建议值。实机时延、显存、模型实际输出帧数、中文口型、真人听感和 Mac 播放均未知。上游性能数字未作为本机结果。

**交付检查。** 在指定基线的独立克隆中，`make setup` 成功，`make check` 的 Ruff、格式检查及 67 项根测试通过，无跳过。`git diff --check` 与 `git diff --cached --check` 通过。独立只读审查核对了分段、输出与清单总量。没有修改运行代码、协议、锁文件、main 或调度分支。
