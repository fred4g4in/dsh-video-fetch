#!/usr/bin/env python3
"""mediadl - one-shot media downloader behind the dsh-video-fetch plugin.

Two engines:
  * douyin  - headless browser captures aweme/detail, picks the gear with the
              highest resolution (then highest bitrate) and downloads the
              watermark-free play_addr directly.
  * yt-dlp  - every other platform, format string derived from --quality.

Always prints one line beginning with RESULT_MARK containing JSON.
Progress/diagnostics go to stderr so stdout stays parseable.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request

RESULT_MARK = "__MEDIADL_RESULT__"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
HEIGHT_CAP = {"2160": 2160, "1440": 1440, "1080": 1080, "720": 720, "540": 540}

HOSTS = (
    ("douyin", ("douyin.com", "iesdouyin.com", "douyinpic.com")),
    ("tiktok", ("tiktok.com",)),
    ("bilibili", ("bilibili.com", "b23.tv", "acg.tv")),
    ("kuaishou", ("kuaishou.com", "chenzhongtech.com", "gifshow.com")),
    ("xiaohongshu", ("xiaohongshu.com", "xhslink.com")),
    ("weibo", ("weibo.com", "weibo.cn", "t.cn")),
    ("youtube", ("youtube.com", "youtu.be")),
    ("instagram", ("instagram.com",)),
    ("x", ("x.com", "twitter.com")),
    ("vimeo", ("vimeo.com",)),
    ("twitch", ("twitch.tv",)),
    ("facebook", ("facebook.com", "fb.watch")),
)


def log(msg: object) -> None:
    sys.stderr.write(f"[mediadl] {msg}\n")
    sys.stderr.flush()


def emit(payload: dict) -> None:
    sys.stdout.write(RESULT_MARK + json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def platform_of(url: str) -> str:
    try:
        host = urllib.parse.urlsplit(url).netloc.lower()
    except ValueError:
        return "generic"
    host = host.split("@")[-1].split(":")[0]
    for name, suffixes in HOSTS:
        if any(host == s or host.endswith("." + s) for s in suffixes):
            return name
    return "generic"


def open_url(url: str, headers: dict | None = None, timeout: int = 60):
    merged = {"User-Agent": UA, "Accept": "*/*", "Accept-Language": "zh-CN,zh;q=0.9"}
    merged.update(headers or {})
    return urllib.request.urlopen(urllib.request.Request(url, headers=merged), timeout=timeout)


def resolve_url(url: str, timeout: int = 25) -> str:
    try:
        with open_url(url, headers={"User-Agent": UA}, timeout=timeout) as resp:
            return resp.geturl() or url
    except Exception as exc:  # noqa: BLE001 - a short link may still work downstream
        log(f"resolve failed ({exc}); using the given url")
        return url


def safe_name(text: str, fallback: str = "video", limit: int = 70) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\r\n\t]+', " ", text or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .#")
    return cleaned[:limit].strip() or fallback


def douyin_stem(desc: str, author: str, video_id: str) -> str:
    """Prefer the first hashtag (accounts put the title there), else the lede clause."""
    tag = re.search(r"#([^#\s]{2,24})", desc or "")
    if tag:
        return safe_name(tag.group(1), limit=32)
    lede = re.sub(r"#\S+", " ", desc or "").strip()
    lede = re.split(r"[。！？，,.!?\s]", lede)[0] if lede else ""
    return safe_name(lede, fallback=safe_name(author, fallback=f"douyin_{video_id}"), limit=32)


def download(urls: list[str], dest: str, referer: str = "https://www.douyin.com/") -> int:
    """Try each mirror until one returns the complete byte stream."""
    last: Exception | None = None
    for candidate in urls:
        part = dest + ".part"
        try:
            with open_url(candidate, headers={"Referer": referer}, timeout=90) as resp, open(part, "wb") as fh:
                expected = int(resp.headers.get("Content-Length") or 0)
                written = 0
                step = -5
                while True:
                    chunk = resp.read(262144)
                    if not chunk:
                        break
                    fh.write(chunk)
                    written += len(chunk)
                    if expected:
                        pct = min(99, int(written * 100 / expected))
                        if pct >= step + 5:
                            step = pct
                            log(f"progress {pct}")
            if expected and written != expected:
                raise RuntimeError(f"byte count mismatch {written}/{expected}")
            os.replace(part, dest)
            return written
        except Exception as exc:  # noqa: BLE001 - try the next mirror
            last = exc
            log(f"mirror failed ({str(exc)[:120]})")
            if os.path.exists(part):
                try:
                    os.remove(part)
                except OSError:
                    pass
    raise RuntimeError(f"no mirror served the file: {last}")


# --------------------------------------------------------------------------- douyin


def douyin_video_id(url: str) -> str | None:
    for pattern in (r"/video/(\d{6,})", r"/share/video/(\d{6,})", r"modal_id=(\d{6,})",
                    r"/note/(\d{6,})"):
        found = re.search(pattern, url)
        if found:
            return found.group(1)
    return None


def douyin_detail(video_id: str, timeout_s: float = 45.0) -> tuple[dict, str]:
    """Load the share page in a headless browser and capture aweme/detail."""
    from playwright.sync_api import sync_playwright

    captured: dict[str, dict] = {}
    last_error: Exception | None = None

    with sync_playwright() as play:
        for channel in (None, "msedge", "chrome"):
            browser = None
            try:
                launch_kwargs = {
                    "headless": True,
                    "args": ["--disable-blink-features=AutomationControlled", "--no-sandbox",
                             "--disable-dev-shm-usage", "--mute-audio", "--lang=zh-CN"],
                }
                browser = (play.chromium.launch(channel=channel, **launch_kwargs) if channel
                           else play.chromium.launch(**launch_kwargs))
                context = browser.new_context(locale="zh-CN", user_agent=UA,
                                              viewport={"width": 1440, "height": 900})
                context.add_init_script(
                    "Object.defineProperty(navigator, 'webdriver', {get: () => undefined});")
                page = context.new_page()

                def on_response(response):
                    if "aweme/detail" not in response.url:
                        return
                    try:
                        body = response.text()
                    except Exception:  # noqa: BLE001 - body may be gone
                        return
                    if not body or "aweme_detail" not in body or len(body) < 2000:
                        return
                    try:
                        detail = json.loads(body).get("aweme_detail")
                    except Exception:  # noqa: BLE001 - non-JSON payload
                        return
                    if detail and (detail.get("video") or {}).get("bit_rate"):
                        captured["detail"] = detail

                page.on("response", on_response)
                page.goto(f"https://www.douyin.com/video/{video_id}",
                          wait_until="domcontentloaded", timeout=45000)
                deadline = time.time() + timeout_s
                while time.time() < deadline and "detail" not in captured:
                    page.wait_for_timeout(600)
                label = channel or "bundled-chromium"
                browser.close()
                if "detail" in captured:
                    return captured["detail"], f"playwright/{label}"
            except Exception as exc:  # noqa: BLE001 - try the next browser channel
                last_error = exc
                log(f"browser channel {channel or 'bundled'} unavailable: {str(exc)[:160]}")
                try:
                    if browser is not None:
                        browser.close()
                except Exception:  # noqa: BLE001
                    pass
    raise RuntimeError(f"could not capture douyin detail ({last_error})")


def choose_gear(detail: dict, quality: str) -> dict:
    video = detail.get("video") or {}
    gears = [g for g in (video.get("bit_rate") or [])
             if (g.get("play_addr") or {}).get("url_list")]
    if not gears:
        play_addr = video.get("play_addr") or {}
        if play_addr.get("url_list"):
            return {"gear_name": "play_addr", "bit_rate": None, "play_addr": play_addr}
        raise RuntimeError("this post has no downloadable video stream (image post or live room)")

    pool = gears
    cap = HEIGHT_CAP.get(quality)
    if cap:
        fitted = [g for g in gears if (g["play_addr"].get("height") or 0) <= cap]
        pool = fitted or [min(gears, key=lambda g: ((g["play_addr"].get("height") or 0),
                                                    g.get("bit_rate") or 0))]
    pool.sort(key=lambda g: ((g["play_addr"].get("height") or 0), (g.get("bit_rate") or 0)),
              reverse=True)
    return pool[0]


def douyin_notes(gears: list[dict], chosen: dict) -> list[str]:
    height = (chosen.get("play_addr") or {}).get("height") or 0
    bitrate = chosen.get("bit_rate") or 0
    if not height or not bitrate:
        return []
    lower = [g for g in gears if ((g.get("play_addr") or {}).get("height") or 0) < height]
    if not lower:
        return []
    dense = max(lower, key=lambda g: g.get("bit_rate") or 0)
    dense_rate = dense.get("bit_rate") or 0
    if dense_rate >= bitrate * 2:
        dense_h = dense["play_addr"].get("height")
        return [f"{dense_h}p 档码率是 {dense_rate // 1000}kbps，高于 {height}p 档的 "
                f"{bitrate // 1000}kbps；需要逐像素更紧实时用 quality=\"{dense_h}\" 重下"]
    return []


def run_douyin(url: str, outdir: str, quality: str) -> dict:
    resolved = resolve_url(url)
    video_id = douyin_video_id(resolved) or douyin_video_id(url)
    if not video_id:
        raise RuntimeError(f"no video id in {resolved}")
    log(f"douyin id {video_id}")
    detail, engine = douyin_detail(video_id)
    video = detail.get("video") or {}
    chosen = choose_gear(detail, quality)
    play_addr = chosen["play_addr"]
    height = play_addr.get("height") or video.get("height") or 0

    title = (detail.get("desc") or "").strip()
    author = ((detail.get("author") or {}).get("nickname") or "").strip()
    stem = douyin_stem(title, author, video_id)
    dest = os.path.join(outdir, f"{stem}_{height}p.mp4")
    index = 1
    while os.path.exists(dest):
        dest = os.path.join(outdir, f"{stem}_{height}p_{index}.mp4")
        index += 1

    size = download(list(play_addr.get("url_list") or []), dest)
    log(f"saved {dest} ({size} bytes)")

    spec = probe(dest)
    return {
        "ok": True,
        "platform": "douyin",
        "title": title,
        "author": author,
        "path": dest,
        "gearName": chosen.get("gear_name") or "",
        "engine": engine,
        "notes": douyin_notes(detail.get("video", {}).get("bit_rate") or [], chosen),
        "declaredSize": play_addr.get("data_size") or 0,
        "sizeBytes": size,
        **spec,
    }


# --------------------------------------------------------------------------- yt-dlp


def format_for(quality: str) -> str:
    if quality == "audio":
        return "ba/b"
    cap = HEIGHT_CAP.get(quality)
    if not cap:
        return "bv*+ba/b"
    return (f"bv*[height<={cap}]+ba/b[height<={cap}]/"
            f"bv*[height<={cap}]+ba/wv*[height<={cap}]+ba/b")


def make_progress_hook():
    """Report roughly every 2% so the host can tell a slow download from a stuck one."""
    state = {"percent": -2, "bytes": 0}

    def hook(data: dict) -> None:
        status = data.get("status")
        if status == "finished":
            log("progress 100")
            return
        if status != "downloading":
            return
        total = data.get("total_bytes") or data.get("total_bytes_estimate") or 0
        got = data.get("downloaded_bytes") or 0
        if total:
            percent = int(got * 100 / total)
            if percent >= state["percent"] + 2:
                state["percent"] = percent - percent % 2
                log(f"progress {min(percent, 99)}")
            return
        # No total (live/fragmented): report every 32 MiB instead.
        if got - state["bytes"] >= 32 * 1024 * 1024:
            state["bytes"] = got
            log(f"downloaded {got // (1024 * 1024)} MiB")

    return hook


def run_ytdlp(url: str, outdir: str, quality: str, cookies: str) -> dict:
    try:
        import yt_dlp  # noqa: PLC0415 - optional runtime dependency
    except ImportError as exc:  # pragma: no cover - environment dependent
        raise RuntimeError(
            "yt-dlp is missing for this Python. Install it with: python -m pip install -U yt-dlp"
        ) from exc

    options = {
        "format": format_for(quality),
        "merge_output_format": "mp4",
        "outtmpl": os.path.join(outdir, "%(title).70B [%(id)s].%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "consoletitle": False,
        "retries": 4,
        "fragment_retries": 4,
        "concurrent_fragment_downloads": 8,
        "overwrites": False,
        "restrictfilenames": False,
        "windowsfilenames": True,
        "progress_hooks": [make_progress_hook()],
    }
    if cookies:
        options["cookiesfrombrowser"] = (cookies,)
    if quality == "audio":
        options["postprocessors"] = [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3",
                                      "preferredquality": "0"}]

    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=True)
        requested = info.get("requested_downloads") or []
        path = requested[0].get("filepath") if requested else None
        if not path:
            path = ydl.prepare_filename(info)
        if not os.path.exists(path):
            stem, _ = os.path.splitext(path)
            for ext in (".mp4", ".mkv", ".webm", ".mp3", ".m4a", ".mov", ".flv"):
                if os.path.exists(stem + ext):
                    path = stem + ext
                    break

    notes = []
    if info.get("_type") == "playlist":
        notes.append("链接解析为合集，本次只下载第一条")
    size = os.path.getsize(path) if os.path.exists(path) else 0
    return {
        "ok": True,
        "platform": platform_of(url),
        "title": info.get("title") or "",
        "author": info.get("uploader") or info.get("channel") or "",
        "path": path,
        "gearName": "",
        "engine": f"yt-dlp {getattr(yt_dlp.version, '__version__', '')}".strip(),
        "notes": notes,
        "declaredSize": 0,
        "sizeBytes": size,
        **probe(path),
    }


# --------------------------------------------------------------------------- probe


def probe(path: str) -> dict:
    empty = {"width": 0, "height": 0, "fps": 0.0, "videoCodec": "", "audioCodec": "",
             "videoBitrateKbps": 0, "audioBitrateKbps": 0, "durationSec": 0.0}
    if not path or not os.path.exists(path):
        return empty
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=90,
        )
        data = json.loads(proc.stdout or "{}")
    except Exception as exc:  # noqa: BLE001 - missing ffprobe only costs metadata
        log(f"ffprobe unavailable: {exc}")
        return empty

    out = dict(empty)
    for stream in data.get("streams") or []:
        kind = stream.get("codec_type")
        if kind == "video" and not out["videoCodec"]:
            out["width"] = int(stream.get("width") or 0)
            out["height"] = int(stream.get("height") or 0)
            out["videoCodec"] = stream.get("codec_name") or ""
            out["videoBitrateKbps"] = int(int(stream.get("bit_rate") or 0) / 1000)
            rate = stream.get("avg_frame_rate") or "0/1"
            try:
                num, den = rate.split("/")
                out["fps"] = round(float(num) / float(den), 3) if float(den) else 0.0
            except (ValueError, ZeroDivisionError):
                out["fps"] = 0.0
        elif kind == "audio" and not out["audioCodec"]:
            out["audioCodec"] = stream.get("codec_name") or ""
            out["audioBitrateKbps"] = int(int(stream.get("bit_rate") or 0) / 1000)
    try:
        out["durationSec"] = round(float((data.get("format") or {}).get("duration") or 0), 3)
    except (TypeError, ValueError):
        out["durationSec"] = 0.0
    return out


# --------------------------------------------------------------------------- main


def main() -> int:
    parser = argparse.ArgumentParser(description="download a video at the best available quality")
    parser.add_argument("--url", required=True)
    parser.add_argument("--quality", default="best",
                        choices=["best", "2160", "1440", "1080", "720", "540", "audio"])
    parser.add_argument("--dir", required=True)
    parser.add_argument("--cookies", default="")
    args = parser.parse_args()

    outdir = os.path.abspath(args.dir)
    os.makedirs(outdir, exist_ok=True)

    resolved = resolve_url(args.url)
    platform = platform_of(resolved)
    if platform == "generic":
        platform = platform_of(args.url)
    log(f"platform={platform} quality={args.quality} out={outdir}")

    attempts: list[str] = []
    if platform == "douyin":
        try:
            emit(run_douyin(resolved, outdir, args.quality))
            return 0
        except Exception as exc:  # noqa: BLE001 - fall through to yt-dlp
            attempts.append(f"douyin engine: {exc}")
            log(f"douyin engine failed: {exc}")

    try:
        emit(run_ytdlp(resolved, outdir, args.quality, args.cookies))
        return 0
    except Exception as exc:  # noqa: BLE001 - report as structured failure
        attempts.append(f"yt-dlp: {exc}")

    hint = "需要登录的站点给插件配置 cookies（chrome/edge/firefox），或把插件配置里的 pythonPath 指到装了 yt-dlp 的解释器"
    emit({"ok": False, "platform": platform, "error": " | ".join(attempts), "hint": hint})
    return 1


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001 - already utf-8 or not reconfigurable
            pass
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
