<p align="center">
  <img src="assets/stilltrack.svg" width="112" height="112" alt="StillTrack" />
</p>

<h1 align="center">StillTrack v2.0.0</h1>

<p align="center"><strong>Turn a song into your own rehearsal mix.</strong></p>

<p align="center">Separate vocals and instruments on your computer, loop a tricky passage, and adjust the tempo.<br />Share one project file so friends can play and remix the stems in their browser.</p>

<p align="center"><a href="README.en.md">English</a> | <a href="README.md">中文</a></p>

## Start the local app

Install [Rust with rustup](https://rustup.rs/) and [FFmpeg](https://ffmpeg.org/download.html). Make sure `ffmpeg` is on your PATH. The repository pins Rust 1.99.0. Windows builds also need the Visual Studio C++ build tools and Windows SDK.

```sh
git clone --branch v2 https://github.com/eric-is-here/StillTrack.git
cd StillTrack
cargo run --release --locked
```

Open [StillTrack on localhost](http://127.0.0.1:3781/). Try the demo, or choose **New track → Rust DSP** after importing a file. These options work without Python. Stop the server with Ctrl+C.

### Enable Demucs and DeFormer-S

Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and run these commands from the repository root.

```sh
uv venv --python 3.13 demucs/.venv
uv pip install --python demucs/.venv --torch-backend auto -r demucs/requirements.txt
```

The first use downloads model weights. DeFormer-S converts its neural network to ONNX once per device type and caches the result. PyTorch handles conversion and audio transforms. The worker uses CUDA when available and can fall back to CPU. For the tested Windows CUDA setup, replace `--torch-backend auto` with `--torch-backend cu130`. To use an existing environment, set `STILLTRACK_DEMUCS_PYTHON` to its Python executable.

## Separate and practice

1. **Import a file.** Drag in MP3, WAV, FLAC, M4A, MP4, WebM, MOV, or AVI. For video, StillTrack uses the first audio stream. Preview and crop the selection or keep the full track.
2. **Choose an engine and mode.** For a backing track, choose 2-Stem and mute Vocals. Auto-Stem groups quieter parts into Other. Open **Instrument analysis → Manage stems** to change that grouping.
3. **Practice.** Use M to mute and S to solo. Adjust individual levels and master volume, loop a section, change pitch or tempo, and import timed LRC lyrics. Space toggles playback. The arrow keys skip five seconds.
4. **Export.** Save one stem or a ZIP of all stems as WAV, MP3, or MIDI. MIDI estimates editable notes and can need correction, especially for dense mixes. Choose **Project Export** to share the recorded sound and mixer settings.

| Engine | Modes | Best use |
| --- | --- | --- |
| Rust DSP | 2, Hi-Fi 2, 4, 6 | Quick filtering without AI. Expect some instrument bleed. |
| Demucs 4.1 | 2, 4, 6, Auto-Stem | General separation with `htdemucs` and `htdemucs_6s`. Hi-Fi and MDX variants use `htdemucs_ft` and `mdx_extra_q` for 2 or 4 stems. |
| DeFormer-S ONNX | 2, 4, 6, 12, Auto-Stem | Separate up to 12 instrument families, including acoustic and electric guitar, piano, keys, strings, and wind. |

The library stores sources and completed splits in the current browser profile using IndexedDB. Reopening the same saved split skips model processing. Clearing site data removes the library, so export projects you want to keep.

## Share a project

Choose **Export → Project Export** and send the resulting `.dawproject` file. It embeds aligned stereo WAV stems at 44.1 kHz, the mix, and StillTrack practice settings. Only the selected audio range is included. The original upload and video stay on the sender’s device.

- **StillTrack app** — Choose **New track → Open project**. Auto-Stem projects include the underlying parts so recipients can regroup them.
- **Project Player** — Drop the file on the website. The player restores the exported tracks, levels, mute and solo states, pitch, tempo, loop, and timed lyrics. Playback edits last for the session. The player reads StillTrack exports and requires the embedded StillTrack session data.
- **Compatible audio workstations** — Import the [DAWproject](https://github.com/bitwig/dawproject) arrangement to edit the audio tracks. Support for mixer settings varies by application.

## Publish the Project Player on GitHub Pages

The [docs folder](docs/) contains the complete static site. It reads files locally in the listener’s browser. No build step or model server is required.

1. In the GitHub repository, open **Settings → Pages**.
2. Select **Deploy from a branch**, choose **v2** and **/docs**, then save.
3. Share the URL shown by GitHub Pages and send the project file separately.

For a local preview, run `python -m http.server 3782 --bind 127.0.0.1 --directory docs` and open [the player](http://127.0.0.1:3782/). AudioWorklet playback requires HTTPS or localhost.

## Development

The Rust server embeds [the mixer](web/) and [the model workers](demucs/) at build time. Restart with `cargo run --release --locked` after editing those files. Run `cargo test --locked` to check the Rust code.

The [previous React and SQLite application](legacy/) is preserved separately. Its SQLite library and the 2.0.0 browser library use separate storage.
