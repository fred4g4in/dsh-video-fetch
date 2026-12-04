# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.5] — 2026-12-04

### Changed

- A single wall-clock deadline used to kill big downloads mid-transfer (20 minutes by default). Timeouts are now two budgets: `timeoutMinutes` is a generous total cap (default 120, `0` disables it) and `stallMinutes` (default 5) kills only an engine that produced no progress at all. `yt-dlp` reports through a progress hook and the Douyin engine already reported by byte count, so both engines feed the stall watchdog.
- Both messages say how long the budget was and which setting raises it.

## [1.2.4] — 2026-12-04

### Fixed

- "Show in folder" still did nothing on Windows: Explorer was spawned with `windowsHide`, which maps to `CREATE_NO_WINDOW`, so when Explorer served the request from a fresh process the folder window was created hidden. It now launches with a visible window, reports how it was launched (`select-url` / `select-path` / `open-folder`), falls back through those forms, and no longer blocks the response on Explorer staying open.

## [1.2.3] — 2026-12-04

### Fixed

- Pasting a Douyin share message (a whole sentence with the link inside) was rejected as "not an http(s) link". The page now pulls the URL out of the text on paste, on submit, and in the `video_download` tool, so the raw copy-button output works as-is. Trailing Chinese punctuation and text glued to the link are trimmed.

## [1.2.2] — 2026-12-03

### Fixed

- The `/api/video-fetch` bridge now runs DSH's own admission (`connection.requestRejection`, falling back to `connection.admit`) for every HTTP request, instead of trusting loopback alone. A local process without a session can no longer drive downloads; the Desktop renderer keeps working over its IPC bridge, which carries no socket address and no cookies. Removes the access-check caveat the plugin list appended to this entry.

## [1.2.1] — 2026-11-30

### Fixed

- The folder chooser called `ctx.directoryPicker.pick()`, which does not exist: the service exposes `capability()`, and the interaction methods live on the returned `native` or `browse` branch. Native hosts now open the OS chooser again.
- Folder chooser failures surface in the page instead of being swallowed.

### Added

- In-app folder browser (`list-dir` / `mkdir` bridge routes) for hosts that mount the `browse` picker backend, so remote or headless deployments still have a working chooser.
- `info.picker` reports the mounted backend kind (`native` / `browse` / `false`).

## [1.2.0] — 2026-11-30

### Fixed

- "Show in folder" did nothing on Windows. Explorer wants `/select,` and a `file://` target as two argv entries, with `,` and `=` percent-encoded; the previous single-argument form was silently ignored.

### Added

- Editable save location in the sidebar page, with a folder chooser, persisted to `$DSH_HOME/dsh-video-fetch/settings.json` and taking precedence over the `outputDir` setting.
- `POST /api/video-fetch/dir` and `POST /api/video-fetch/pick-dir`.

## [1.1.0] — 2026-11-30

### Added

- Sidebar page: platform chip, quality ceiling, live progress with cancel, per-file specs, Show in folder, Copy path, job history.
- Same-origin HTTP bridge under `/api/video-fetch` so the page and the agent tool share one operation.
- `main` panel and `sidebar.panellist` registrations; zh/en dictionaries.

## [1.0.0] — 2026-11-30

### Added

- `video_download` agent tool.
- Douyin engine: headless-browser capture of `aweme/detail`, gear selection by resolution then bitrate, watermark-free `play_addr` download.
- yt-dlp engine for every other platform, with quality caps and mp3 extraction.
- Measured specs via `ffprobe` and per-result notes.
