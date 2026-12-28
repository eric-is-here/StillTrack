use crate::{DEFORMER_NAMES, NAMES, midi, save_source, stream_file};
use anyhow::{Context, Result, ensure};
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use std::{fs::File, io, process::Command, sync::Arc};
use tempfile::TempDir;
use tokio::sync::Semaphore;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Wav,
    Mp3,
    Midi,
}

#[derive(Deserialize)]
pub struct Selection {
    keep: Option<String>,
}

pub async fn convert(
    State(slots): State<Arc<Semaphore>>,
    Path((format, target)): Path<(Format, String)>,
    Query(selection): Query<Selection>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    if !headers.contains_key("x-stilltrack") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let result: Result<Response> = async {
        let dir = tempfile::Builder::new().prefix("stilltrack-").tempdir()?;
        save_source(&dir, body).await?;
        let permit = slots.acquire_owned().await?;
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            encode(&dir, format, &target, selection.keep.as_deref())
        })
        .await?
    }
    .await;
    result.unwrap_or_else(|error| {
        (StatusCode::UNPROCESSABLE_ENTITY, error.to_string()).into_response()
    })
}

pub(crate) fn valid_stem(name: &str) -> bool {
    name == "Instrumental" || NAMES.contains(&name) || DEFORMER_NAMES.contains(&name)
}

fn encode(dir: &TempDir, format: Format, target: &str, keep: Option<&str>) -> Result<Response> {
    let source = dir.path().join("source");
    let (ext, mime) = match format {
        Format::Wav => ("wav", "audio/wav"),
        Format::Mp3 => ("mp3", "audio/mpeg"),
        Format::Midi => ("mid", "audio/midi"),
    };
    let mut transcriber = midi::Transcriber::default();
    let mut empty = Vec::new();
    let mut convert = |name: &str, path: &std::path::Path| -> Result<File> {
        ensure!(valid_stem(name), "Unknown stem.");
        let output = dir.path().join(format!("{name}.{ext}"));
        let mut ffmpeg = Command::new("ffmpeg");
        ffmpeg
            .args([
                "-nostdin",
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-f",
                "wav",
                "-i",
            ])
            .arg(path)
            .args(["-map", "0:a:0", "-vn", "-map_metadata", "-1"]);
        match format {
            Format::Wav => return File::open(path).context("Cannot read WAV stem."),
            Format::Mp3 => {
                let status = ffmpeg
                    .args(["-c:a", "libmp3lame", "-b:a", "320k"])
                    .arg(&output)
                    .status()
                    .context("FFmpeg is required for MP3 export.")?;
                ensure!(
                    status.success(),
                    "MP3 encoding failed. Check FFmpeg has libmp3lame support."
                );
            }
            Format::Midi => {
                let decoded = ffmpeg
                    .args(["-ac", "1", "-ar", "22050", "-f", "f32le", "pipe:1"])
                    .output()
                    .context("FFmpeg is required to prepare MIDI transcription.")?;
                ensure!(
                    decoded.status.success() && !decoded.stdout.is_empty(),
                    "Cannot decode this stem."
                );
                let (frames, remainder) = decoded.stdout.as_chunks::<4>();
                ensure!(remainder.is_empty(), "Incomplete decoded stem.");
                let samples: Vec<_> = frames.iter().copied().map(f32::from_le_bytes).collect();
                drop(decoded);
                let count = transcriber.write(name, &samples, File::create(&output)?)?;
                if count == 0 {
                    empty.push(name.to_owned());
                }
            }
        }
        Ok(File::open(output)?)
    };

    let (file, content_type) = if target == "all" {
        // Consume the existing uncompressed stem archive one WAV at a time. Never extract paths.
        let mut input = ZipArchive::new(File::open(source)?)?;
        ensure!((1..=12).contains(&input.len()), "Unexpected stem count.");
        let mut output = ZipWriter::new(tempfile::tempfile()?);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        let wav = dir.path().join("track.wav");
        let mut seen = std::collections::HashSet::new();
        for index in 0..input.len() {
            let mut entry = input.by_index(index)?;
            ensure!(
                entry.compression() == CompressionMethod::Stored,
                "Expected uncompressed stems."
            );
            let name = entry
                .name()
                .strip_suffix(".wav")
                .context("Expected a WAV stem.")?
                .to_owned();
            ensure!(seen.insert(name.clone()), "Duplicate stem.");
            if keep.is_some_and(|list| !list.split(',').any(|item| item == name)) {
                continue;
            }
            if matches!(format, Format::Wav) {
                ensure!(valid_stem(&name), "Unknown stem.");
                output.raw_copy_file(entry)?;
                continue;
            }
            io::copy(&mut entry, &mut File::create(&wav)?)?;
            let mut converted = convert(&name, &wav)?;
            output.start_file(format!("{name}.{ext}"), options)?;
            io::copy(&mut converted, &mut output)?;
        }
        if let Some(list) = keep {
            ensure!(
                list.split(',').all(|name| seen.contains(name)),
                "Unknown stem selection."
            );
        }
        (output.finish()?, "application/zip")
    } else {
        (convert(target, &source)?, mime)
    };
    stream_file(file, content_type, [("x-empty-stems", &empty.join(", "))])
}
