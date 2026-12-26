<p align="center">
  <img src="assets/stilltrack.svg" width="112" height="112" alt="StillTrack" />
</p>

<h1 align="center">StillTrack v2.0.0</h1>

<p align="center"><strong>把喜歡的歌變成練習用的伴奏。</strong></p>

<p align="center">在電腦上分離人聲與樂器，放慢速度，反覆練習最難的幾小節。<br />分享一個專案檔，朋友就能直接在瀏覽器裡聆聽、調整各音軌的音量。</p>

<p align="center"><a href="README.en.md">English</a> | <a href="README.md">中文</a></p>

## 在電腦上啟動 StillTrack

先用 [rustup](https://rustup.rs/) 安裝 Rust，再安裝 [FFmpeg](https://ffmpeg.org/download.html)，並確認能在終端機執行 `ffmpeg`。專案指定使用 Rust 1.99.0。Windows 使用者還需要安裝 Visual Studio 的 C++ 建置工具與 Windows SDK。

```sh
git clone --branch v2 https://github.com/eric-is-here/StillTrack.git
cd StillTrack
cargo run --release --locked
```

在瀏覽器開啟 [StillTrack](http://127.0.0.1:3781/)。你可以先試聽示範曲，或按 **New track** 匯入檔案，再選擇 **Rust DSP**。這兩種方式都不需要安裝 Python。若要停止伺服器，請在終端機按 Ctrl+C。

### 啟用 Demucs 和 DeFormer-S

安裝 [uv](https://docs.astral.sh/uv/getting-started/installation/) 後，在專案根目錄執行以下指令。

```sh
uv venv --python 3.13 demucs/.venv
uv pip install --python demucs/.venv --torch-backend auto -r demucs/requirements.txt
```

首次使用時會下載模型權重。DeFormer-S 會針對 CPU 和 GPU 分別將模型轉換成 ONNX，每種裝置只需轉換一次。PyTorch 負責模型轉換與音訊前後處理。系統會優先使用 CUDA，必要時改用 CPU。

若要採用本專案測試過的 Windows CUDA 設定，請將 `--torch-backend auto` 改成 `--torch-backend cu130`。若已有 Python 環境，可將環境變數 `STILLTRACK_DEMUCS_PYTHON` 設為該環境的 Python 執行檔路徑。

## 分離音軌與練習

1. **匯入檔案**。支援 MP3、WAV、FLAC、M4A、MP4、WebM、MOV 和 AVI。匯入影片時，StillTrack 會讀取第一條音訊軌。你可以先試聽，裁切要練習的片段，或保留整首歌。
2. **選擇引擎與模式**。想製作伴唱音軌，可選擇 **2-Stem**，再將 **Vocals** 靜音。**Auto-Stem** 會把音量較小的樂器歸入 **Other**。若要調整分組，請開啟 **Instrument analysis → Manage stems**。
3. **混音與練習**。按 **M** 將該音軌靜音，按 **S** 單獨聆聽。你可以調整各音軌與主音量、設定循環區間、改變音高與速度，或匯入含時間標記的 LRC 歌詞。按空白鍵可播放或暫停，按左右方向鍵可快退或快轉五秒。
4. **匯出成果**。選擇 WAV、MP3 或 MIDI，下載單一音軌，或將全部音軌打包成 ZIP。MIDI 會將音訊轉錄成可編輯的音符，樂器重疊時可能需要手動修正。若想連同原音與混音設定一起分享，請選擇 **Project Export**。

| 分離引擎 | 支援模式 | 適用情境 |
| --- | --- | --- |
| Rust DSP | 2 軌、Hi-Fi 2 軌、4 軌、6 軌 | 不需 AI，適合快速試聽。分離後可能仍聽得到其他樂器。 |
| Demucs 4.1 | 2 軌、4 軌、6 軌、Auto-Stem | 一般分離使用 `htdemucs` 或 `htdemucs_6s`。2 軌和 4 軌另有 Hi-Fi（`htdemucs_ft`）與 MDX（`mdx_extra_q`）可選。 |
| DeFormer-S ONNX | 2 軌、4 軌、6 軌、12 軌、Auto-Stem | 最多可分離 12 類聲音，包含木吉他、電吉他、鋼琴、鍵盤、管樂與弦樂。 |

**Library** 會將原始檔案和分離結果儲存在目前瀏覽器使用者設定檔的 IndexedDB 中。下次從曲庫開啟就能直接播放。清除網站資料也會清空曲庫，建議先匯出想保留的專案。

## 分享專案

選擇 **Export → Project Export**，將產生的 `.dawproject` 檔案傳給朋友。專案包含時間對齊的 44.1 kHz 立體聲 WAV 音軌、混音與練習設定。匯出範圍限於你選取的音訊片段，原始檔案與影片會留在你的裝置上。

- **StillTrack 主程式**：選擇 **New track → Open project**。Auto-Stem 專案也會保留分組前的音軌，方便接收者重新分組。
- **網頁播放器（Project Player）**：把檔案拖曳到網頁上，就能還原各音軌的音量、靜音與獨奏狀態，以及音高、速度、循環區間和同步歌詞。播放器會讀取 StillTrack 匯出時內嵌的專案資料。播放時的調整只在本次開啟期間有效。
- **相容的數位音訊工作站（DAW）**：匯入 [DAWproject](https://github.com/bitwig/dawproject) 專案即可編輯音軌。各軟體對混音設定的支援程度有所不同。

## 在 GitHub Pages 發布網頁播放器

[docs 資料夾](docs/) 包含完整的靜態網站。播放器直接在瀏覽器中讀取檔案，不需要額外建置或架設模型伺服器。

1. 在 GitHub 儲存庫開啟 **Settings → Pages**。
2. 選擇 **Deploy from a branch**，將分支設為 **v2**、資料夾設為 **/docs**，再按 **Save**。
3. 將 GitHub Pages 顯示的網址分享給朋友，另行傳送專案檔。

若要在本機預覽，請執行 `python -m http.server 3782 --bind 127.0.0.1 --directory docs`，再開啟[網頁播放器](http://127.0.0.1:3782/)。AudioWorklet 播放功能需要 HTTPS 或 localhost。

## 開發與測試

Rust 伺服器會在編譯時嵌入[混音器](web/)與[模型執行程式](demucs/)。修改這些檔案後，請重新執行 `cargo run --release --locked`。使用 `cargo test --locked` 執行 Rust 測試。

[舊版 React 與 SQLite 應用程式](legacy/) 另行保留。舊版的 SQLite 曲庫與 2.0.0 的瀏覽器曲庫分開儲存。
