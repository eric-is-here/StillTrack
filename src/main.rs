mod bpm;
mod demo;
mod export;
mod midi;
mod models;
mod progress;
mod project;
mod regroup;
mod separate;

use anyhow::{Context, Result, ensure};
use axum::{
    Router,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use hound::{WavSpec, WavWriter};
use progress::Progress;
use serde::Deserialize;
use std::{
    fs::File,
    io::{self, BufReader, BufWriter, Seek},
    process::{Command, Stdio},
    sync::Arc,
};
use tempfile::TempDir;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt},
    sync::Semaphore,
};
use tokio_util::io::ReaderStream;
use zip::{ZipWriter, write::SimpleFileOptions};

const RATE: u32 = 44100;
const NAMES: [&str; 6] = ["Vocals", "Drums", "Bass", "Guitar", "Piano", "Other"];
const DEFORMER_NAMES: [&str; 12] = [
    "Vocals",
    "Drums",
    "Bass",
    "Piano",
    "Acoustic Guitar",
    "Electric Guitar",
    "Wind",
    "Pitched Percussion",
    "Keys",
    "Sitar",
    "SFX",
    "Strings",
];
// Serialize model inference across engines without making the demo or DSP wait for it.
static MODEL_SLOT: Semaphore = Semaphore::const_new(1);

#[derive(Clone, Copy, Deserialize, serde::Serialize, PartialEq)]
enum Mode {
    #[serde(rename = "2")]
    Two,
    #[serde(rename = "hifi")]
    Hifi,
    #[serde(rename = "mdx2")]
    MdxTwo,
    #[serde(rename = "4")]
    Four,
    #[serde(rename = "hifi4")]
    HifiFour,
    #[serde(rename = "mdx4")]
    MdxFour,
    #[serde(rename = "6")]
    Six,
    #[serde(rename = "12")]
    Twelve,
}

#[derive(Clone, Copy, Default, Deserialize, serde::Serialize, PartialEq)]
enum Engine {
    #[default]
    #[serde(rename = "dsp")]
    Dsp,
    #[serde(rename = "demucs")]
    Demucs,
    #[serde(rename = "deformer", alias = "facebook/DeFormer-S")]
    DeFormer,
}

#[derive(Deserialize)]
struct SplitOptions {
    #[serde(default)]
    engine: Engine,
    #[serde(default)]
    start_ms: u32,
    end_ms: Option<u32>,
}

impl Mode {
    fn names(self) -> &'static [&'static str] {
        match self {
            Self::Two | Self::Hifi | Self::MdxTwo => &["Vocals", "Instrumental"],
            Self::Four | Self::HifiFour | Self::MdxFour => &["Vocals", "Drums", "Bass", "Other"],
            Self::Six => &NAMES,
            Self::Twelve => &DEFORMER_NAMES,
        }
    }
}

struct Tracks {
    mode: Mode,
    files: Vec<WavWriter<BufWriter<File>>>,
}

impl Tracks {
    fn new(mode: Mode, dir: &TempDir) -> Result<Self> {
        let spec = WavSpec {
            channels: 2,
            sample_rate: RATE,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut files = vec![];
        for name in mode.names() {
            files.push(WavWriter::create(dir.path().join(name), spec)?);
        }
        Ok(Self { mode, files })
    }

    fn write(&mut self, frame: &[[f32; 2]]) -> Result<()> {
        for (writer, samples) in self.files.iter_mut().zip(frame) {
            for sample in samples {
                writer.write_sample((sample * 32768.).round() as i16)?;
            }
        }
        Ok(())
    }

    fn finish(self) -> Result<()> {
        for writer in self.files {
            writer.finalize()?;
        }
        Ok(())
    }
}

fn media_input(dir: &TempDir) -> Command {
    let mut command = Command::new("ffmpeg");
    command
        .args([
            "-nostdin",
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            "wav,mp3,flac,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi",
            "-i",
        ])
        .arg(dir.path().join("source"))
        .stderr(Stdio::null());
    command
}

fn audio_input(dir: &TempDir) -> Command {
    let mut command = media_input(dir);
    command.args(["-map", "0:a:0", "-vn"]);
    command
}

impl SplitOptions {
    fn decoder(&self, dir: &TempDir) -> Command {
        let mut command = audio_input(dir);
        if self.start_ms != 0 || self.end_ms.is_some() {
            // Count decoded frames so codec delay and video timestamps don't shift the cut.
            let frame = |ms: u32| (u64::from(ms) * u64::from(RATE) + 500) / 1000;
            let mut filter = format!(
                "aresample={RATE},atrim=start_sample={}",
                frame(self.start_ms)
            );
            if let Some(end) = self.end_ms {
                filter.push_str(&format!(":end_sample={}", frame(end)));
            }
            command.arg("-af").arg(filter + ",asetpts=N/SR/TB");
        }
        command.args(["-ac", "2", "-ar"]).arg(RATE.to_string());
        command
    }

    async fn decode(&self, dir: &TempDir) -> Result<u64> {
        let pcm = dir.path().join("mix.f32");
        let status = tokio::process::Command::from(self.decoder(dir))
            .args(["-f", "f32le", "pipe:1"])
            .stdout(File::create(&pcm)?)
            .kill_on_drop(true)
            .status()
            .await
            .context("Install FFmpeg and add it to PATH to decode uploads.")?;
        let frames = pcm.metadata()?.len() / 8;
        ensure!(
            status.success() && frames > 0,
            "No usable audio found. Choose a supported file with an audio track."
        );
        Ok(frames)
    }
}

fn render(mode: Mode, dir: TempDir, frames: Option<u64>, progress: Progress) -> Result<Response> {
    let mut tracks = Tracks::new(mode, &dir)?;
    let analysis = if let Some(total) = frames {
        let pcm = BufReader::new(File::open(dir.path().join("mix.f32"))?);
        let scores = separate::split(pcm, &mut tracks, |done| {
            progress.update(5 + (done * 89 / total) as u8, "Separating stems");
        })?;
        scores.map(|x| format!("{x:.2}")).join(",")
    } else {
        progress.update(3, "Preparing demo tracks");
        demo::generate(&mut tracks, |done, total| {
            progress.update(3 + (done * 91 / total) as u8, "Preparing demo tracks");
        })?;
        "demo".to_owned()
    };
    tracks.finish()?;
    archive(mode, &dir, &analysis, "cpu", &progress)
}

fn archive(
    mode: Mode,
    dir: &TempDir,
    analysis: &str,
    device: &str,
    progress: &Progress,
) -> Result<Response> {
    let bpm = if analysis == "demo" {
        Some(120)
    } else {
        progress.update(94, "Detecting tempo");
        bpm::detect(dir)?
    };
    let bpm = bpm.map(|n| n.to_string()).unwrap_or_default();
    let file = pack(mode.names(), dir, progress)?;
    stream_file(
        file,
        "application/zip",
        [
            ("x-analysis", analysis),
            ("x-device", device),
            ("x-bpm", &bpm),
        ],
    )
}

fn pack(names: &[&str], dir: &TempDir, progress: &Progress) -> Result<File> {
    let mut zip = ZipWriter::new(tempfile::tempfile()?);
    for (index, name) in names.iter().enumerate() {
        progress.update(95 + (3 * index / names.len()) as u8, "Packaging stems");
        zip.start_file(
            format!("{name}.wav"),
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored),
        )?;
        io::copy(&mut File::open(dir.path().join(name))?, &mut zip)?;
    }
    Ok(zip.finish()?)
}

fn stream_file<const N: usize>(
    mut file: File,
    content_type: &str,
    headers: [(&str, &str); N],
) -> Result<Response> {
    file.rewind()?;
    let size = file.metadata()?.len().to_string();
    let stream = ReaderStream::new(tokio::fs::File::from_std(file));
    Ok((
        [
            ("content-type", content_type),
            ("cache-control", "no-store"),
            ("content-length", &size),
        ],
        headers,
        Body::from_stream(stream),
    )
        .into_response())
}

async fn save_source(dir: &TempDir, mut body: Body) -> Result<()> {
    use http_body_util::BodyExt;
    let mut file = tokio::fs::File::create(dir.path().join("source")).await?;
    while let Some(frame) = body.frame().await {
        if let Ok(chunk) = frame?.into_data() {
            file.write_all(&chunk).await?;
        }
    }
    file.flush().await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Preview {
    Audio,
    Video,
}

#[derive(Deserialize)]
struct PreviewOptions {
    kind: Option<Preview>,
}

// FFmpeg prints the input duration once and reports decoded timestamps as it runs.
// Streams without a known duration still advance at the file and waveform stages.
async fn decode_preview(
    dir: &TempDir,
    audio: &File,
    rate: &str,
    progress: &Progress,
) -> Result<()> {
    progress.update(15, "Decoding audio");
    let mut decoder = tokio::process::Command::from(audio_input(dir))
        .args([
            "-v",
            "info",
            "-nostats",
            "-stats_period",
            "0.15",
            "-progress",
            "pipe:2",
        ])
        .args(["-ac", "1", "-ar", rate, "-f", "f32le", "pipe:1"])
        .stdout(audio.try_clone()?)
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context("Install FFmpeg and add it to PATH to decode uploads.")?;
    let mut lines = tokio::io::BufReader::new(decoder.stderr.take().unwrap()).split(b'\n');
    let mut duration_us = None;
    while let Some(bytes) = lines.next_segment().await? {
        let line = String::from_utf8_lossy(&bytes);
        let line = line.trim();
        if let Some(duration) = line.strip_prefix("Duration: ") {
            duration_us = duration.split(',').next().and_then(duration_micros);
        } else if let (Some(total), Some(time)) = (duration_us, line.strip_prefix("out_time_us="))
            && let Ok(done) = time.parse::<u64>()
        {
            let fraction = done.min(total) as f64 / total as f64;
            progress.update(15 + (fraction * 70.0) as u8, "Decoding audio");
        }
    }
    ensure!(
        decoder.wait().await?.success() && audio.metadata()?.len() > 0,
        "Choose a file with a usable audio track."
    );
    Ok(())
}

fn duration_micros(duration: &str) -> Option<u64> {
    let mut fields = duration.split(':');
    let hours = fields.next()?.parse::<u32>().ok()?;
    let minutes = fields.next()?.parse::<u32>().ok()?;
    let seconds = fields.next()?.parse::<f64>().ok()?;
    let total = f64::from(hours) * 3600.0 + f64::from(minutes) * 60.0 + seconds;
    let micros = (total * 1_000_000.0) as u64;
    (micros > 0).then_some(micros)
}

async fn preview(
    State(slots): State<Arc<Semaphore>>,
    Query(options): Query<PreviewOptions>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    if !headers.contains_key("x-stilltrack") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let result: Result<Response> = async {
        let progress = Progress::start(&headers)?;
        let dir = tempfile::Builder::new().prefix("stilltrack-").tempdir()?;
        save_source(&dir, body).await?;
        progress.update(10, "Waiting to decode audio");
        let _slot = slots.acquire().await?;
        // Use a silent H.264 proxy only when the browser cannot play the original video.
        if matches!(options.kind, Some(Preview::Video)) {
            let path = dir.path().join("video.mp4");
            let status = tokio::process::Command::from(media_input(&dir))
                .args([
                    "-map",
                    "0:V:0",
                    "-an",
                    "-sn",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "22",
                    "-vf",
                    "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart",
                ])
                .arg(&path)
                .kill_on_drop(true)
                .status()
                .await
                .context("FFmpeg could not prepare the video.")?;
            ensure!(
                status.success(),
                "No playable video stream found. You can still play the stems."
            );
            return stream_file(File::open(path)?, "video/mp4", []);
        }
        // Only the preview is downmixed. Separation always decodes the original upload.
        let audio = tempfile::tempfile()?;
        let preview_rate = (RATE / 2).to_string();
        decode_preview(&dir, &audio, &preview_rate, &progress).await?;
        stream_file(
            audio,
            "application/octet-stream",
            [("x-sample-rate", &preview_rate)],
        )
    }
    .await;
    result.unwrap_or_else(|error| {
        (StatusCode::UNPROCESSABLE_ENTITY, error.to_string()).into_response()
    })
}

async fn process(
    State(slots): State<Arc<Semaphore>>,
    Path(mode): Path<Mode>,
    Query(options): Query<SplitOptions>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    // Browsers require a same-origin request for this custom header.
    if !headers.contains_key("x-stilltrack") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let demo = headers["x-stilltrack"] == "demo";
    let result: Result<Response> = async {
        if let Some(end) = options.end_ms {
            ensure!(
                end > options.start_ms,
                "The crop end must come after the start."
            );
        }
        ensure!(
            mode != Mode::Twelve || (!demo && options.engine == Engine::DeFormer),
            "Upload a file and select facebook/DeFormer-S for 12-Stem."
        );
        ensure!(
            !matches!(mode, Mode::HifiFour | Mode::MdxTwo | Mode::MdxFour)
                || (!demo && options.engine == Engine::Demucs),
            "Upload a file and select Demucs 4.1 for this separation mode."
        );
        ensure!(
            demo || options.engine != Engine::DeFormer || mode != Mode::Hifi,
            "Choose Demucs 4.1 or Rust DSP for Hi-Fi 2-Stem."
        );
        let progress = Progress::start(&headers)?;
        let dir = tempfile::Builder::new().prefix("stilltrack-").tempdir()?;
        if !demo {
            save_source(&dir, body).await?;
        }
        progress.update(
            2,
            if demo {
                "Waiting to prepare demo"
            } else {
                "Waiting for the engine"
            },
        );
        if demo || options.engine == Engine::Dsp {
            let permit = slots.acquire_owned().await?;
            let frames = if demo {
                None
            } else {
                progress.update(3, "Decoding audio");
                Some(options.decode(&dir).await?)
            };
            return tokio::task::spawn_blocking(move || {
                let _slot = permit;
                render(mode, dir, frames, progress)
            })
            .await?;
        }
        let permit = MODEL_SLOT.acquire().await?;
        progress.update(3, "Decoding audio");
        ensure!(
            options.decode(&dir).await? >= 2,
            "Audio is too short to separate."
        );
        progress.update(5, "Loading model");
        let (analysis, device) = models::split(mode, &dir, &options, &progress).await?;
        drop(permit);
        let mut response =
            tokio::task::spawn_blocking(move || archive(mode, &dir, &analysis, &device, &progress))
                .await??;
        if options.engine == Engine::DeFormer {
            response.headers_mut().insert("x-runtime", "onnx".parse()?);
        }
        Ok(response)
    }
    .await;
    result.unwrap_or_else(|error| {
        (StatusCode::UNPROCESSABLE_ENTITY, error.to_string()).into_response()
    })
}

#[tokio::main]
async fn main() -> Result<()> {
    let app = Router::new()
        .route("/", get(async || Html(include_str!("../web/index.html"))))
        .route(
            "/favicon.ico",
            get(async || {
                (
                    [("content-type", "image/x-icon")],
                    include_bytes!("../web/favicon.ico").as_slice(),
                )
            }),
        )
        .route(
            "/style.css",
            get(async || {
                (
                    [("content-type", "text/css")],
                    include_str!("../web/style.css"),
                )
            }),
        )
        .route(
            "/app.js",
            get(async || {
                (
                    [("content-type", "text/javascript")],
                    include_str!("../web/app.js"),
                )
            }),
        )
        .route(
            "/player.js",
            get(async || {
                (
                    [("content-type", "text/javascript")],
                    include_str!("../web/player.js"),
                )
            }),
        )
        .route("/preview", post(preview))
        .route("/regroup", post(regroup::regroup))
        .route("/project/{action}", post(project::handle))
        .route(
            "/library.js",
            get(async || {
                (
                    [("content-type", "text/javascript")],
                    include_str!("../web/library.js"),
                )
            }),
        )
        .route("/export/{format}/{target}", post(export::convert))
        .route("/split/{mode}", post(process))
        .route("/progress/{id}", get(progress::current))
        .with_state(Arc::new(Semaphore::new(2)));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:3781").await?;
    println!("Open http://127.0.0.1:3781 in your browser. Press Ctrl+C to stop.");
    axum::serve(listener, app).await?;
    Ok(())
}
