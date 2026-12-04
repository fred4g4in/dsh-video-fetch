# dsh-video-fetch

在 DeepSeek Harness 的左侧边栏粘一条视频链接，点「下载」，最高画质直接落盘。同一个能力也以 `video_download` 工具交给 agent——一套 Host 操作，两个入口。

[English](README.md) | 中文

```
视频下载
粘贴链接，自动识别平台并取最高画质存档。
┌────────────────────────────────────────────────────────┐
│ [ https://v.douyin.com/xxxx/                         ] │
│ 保存到 [C:\Users\me\Videos                        ] [浏览…][保存] │
│ 画质 [最高画质 ▾]  (抖音)                            [下载] │
└────────────────────────────────────────────────────────┘
● 电视剧重庆号_2160p.mp4            已完成 · 12s
  4590×2160 · hevc · 874kbps · 25fps · 4.7 MB · 0:44
  [打开位置] [复制路径]
```

## 为什么需要它

抖音网页端现在要签名 cookie（`s_v_web_id`、`uifid` 等），`yt-dlp` 直连一律报 `403 Blocked by ArgusSecurityPlugin Uifid Not Found`；而分享按钮给你的流也不是无水印的那条。

所以这个插件在一个界面后面放了两条引擎：

| 输入 | 引擎 |
| --- | --- |
| `douyin.com`、`iesdouyin.com`、`v.douyin.com` 短链 | 无头浏览器打开页面，截获 `aweme/detail`，读出全部 `bit_rate` 档位，下载最优档的无水印 `play_addr` |
| B站、YouTube、TikTok、快手、小红书、微博、X、Instagram、Vimeo 以及 yt-dlp 支持的其它站点 | `yt-dlp`，格式串 `bv*+ba/b`，合并 mp4，质量上限加 `height<=N`，`audio` 转 mp3 |

「最高画质」= **分辨率优先，同分辨率取最高码率**。当低分辨率档的码率超过两倍——抖音那种 1080 上采样的「4K」很常见——结果里的 `notes` 会提示，而不会替你偷偷换档，`quality="1080"` 始终是一个明确的选择。

## 安装

需要 DeepSeek Harness `0.2.1-rc.2` 或更新版本。

```sh
git clone https://github.com/fred4g4in/dsh-video-fetch.git
```

然后在 **插件 → 添加插件** 里选中 clone 下来的目录；或用 `plugin_manager install_bundle` 传绝对路径。安装是按 profile 生效、重启后保留。

Python 侧（同一个解释器里装齐两个包）：

```sh
python -m pip install -U yt-dlp
python -m pip install -U playwright      # 只有抖音需要；本机有 Edge/Chrome 也能直接用
```

`ffmpeg` / `ffprobe` 要在 `PATH` 里：合并音视频、抽 mp3、以及界面上那些实测规格都依赖它。

## 用法

**侧边栏页面。** 全局面板图标那一排会多出「视频下载」一项。粘链接，平台标签随输入实时识别，选质量上限，点「下载」或直接回车。下载中显示进度条、阶段文案、已用秒数，可随时取消；完成后显示实测规格，外加 **打开位置** 和 **复制路径**。

**Agent。** 在对话里甩链接，模型会调用 `video_download`：

| 参数 | 说明 |
| --- | --- |
| `url` | 必填，视频页地址或分享短链 |
| `quality` | `best`（默认）/ `2160` / `1440` / `1080` / `720` / `540` / `audio` |
| `dir` | 可选输出目录，相对路径按工作区解析 |

两条入口返回同一份 JSON：保存路径、平台、标题、作者、实测分辨率/编码/码率/帧率/时长/体积、使用的引擎、`notes`。

**保存位置。** 「保存到」这一行既能手输路径，也能点「浏览…」选文件夹。选择记在 `$DSH_HOME/dsh-video-fetch/settings.json`，优先于插件配置里的 `outputDir`。宿主装的是 `native` 目录选择器就弹系统对话框；装的是 `browse`（远程/无显示场景）就在页面里展开文件夹浏览器。

## 配置

插件行配置（`cordis.patch.yml`）：

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `pythonPath` | `''` | 解释器路径；留空依次探测 `python`、`py -3`、`python3` |
| `outputDir` | `''` | 默认保存目录；留空用 `<工作区>/downloads` |
| `cookies` | `''` | yt-dlp 的 `--cookies-from-browser`：`chrome` / `edge` / `firefox` / `brave` |
| `timeoutMinutes` | `120` | 单次下载总时长上限（`0` 表示不限） |
| `stallMinutes` | `5` | 多久没有任何进度才判定卡死并终止 |
| `defaultQuality` | `best` | 调用方没给质量时使用 |

## HTTP 桥接

页面通过同源接口驱动同一个操作，只接受本机请求，跨源带 `Origin` 会被拒：

| 接口 | 作用 |
| --- | --- |
| `GET /api/video-fetch/info` | 默认值、可选质量、保存目录、选择器类型（`native`/`browse`/`false`） |
| `POST /api/video-fetch/download` | `{ url, quality? }` → 建任务 |
| `GET /api/video-fetch/jobs` | 最近任务（状态、进度、结果） |
| `POST /api/video-fetch/cancel` | `{ id }` → 中断子进程 |
| `POST /api/video-fetch/reveal` | `{ path }` → 在系统文件管理器里选中文件 |
| `POST /api/video-fetch/dir` | `{ path }` → 建目录并记为保存位置 |
| `POST /api/video-fetch/pick-dir` | native 后端的系统选择框 |
| `GET /api/video-fetch/list-dir?path=` | browse 后端列一层子目录 |
| `POST /api/video-fetch/mkdir` | `{ path, name }` → browse 后端建子目录 |

## 已知边界

- 抖音图文帖、直播间没有可下载的视频流，会明确报错而不是产出空文件。
- 需要登录才有高码率的站点（B站大会员、微博、Instagram）要配 `cookies`，否则只拿公开档。
- 抖音「4K」档有时是低码率上采样，`notes` 会提示，不会静默替换。
- 直链有时效签名，所以每次都是「解析完立刻下」，没有离线队列。
- 并发上限 3 个任务，列表保留最近 30 条。

## 开发

```sh
node --check index.js && node --check client.js
node test/client-smoke.mjs    # 客户端模块：字典、主面板、侧边栏入口、id 一致性
python -m py_compile py/mediadl.py
node test/tool-smoke.mjs      # 工具：参数校验、目录解析、真实下载
```

自检不需要浏览器。

## 许可

MIT，见 [LICENSE](LICENSE)。
