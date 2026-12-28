//! DAWproject carries the arranged audio. A versioned sidecar restores StillTrack-only state.
use crate::{Engine, Mode, Progress, RATE, regroup::SPEC, save_source, stream_file};
use anyhow::{Context, Result, ensure};
use axum::{
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use std::{
    fs::File,
    io::{self, BufReader, Read, Seek, Write},
    sync::Arc,
};
use tokio::sync::Semaphore;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

const MANIFEST: &str = "stilltrack/session.json";
const MAX_METADATA: u64 = 8 * 1024 * 1024;

#[derive(Deserialize, Serialize)]
struct Track {
    name: String,
    gain: u8,
    mute: bool,
    solo: bool,
}

#[derive(Deserialize, Serialize)]
struct Region {
    start: f64,
    end: f64,
}

#[derive(Deserialize, Serialize)]
struct Line {
    at: f64,
    text: String,
}

#[derive(Deserialize, Serialize)]
struct Session {
    version: u32,
    title: String,
    frames: u32,
    model: Mode,
    engine: Option<Engine>,
    runtime: Option<String>,
    analysis: String,
    bpm: Option<u16>,
    auto: bool,
    detected: Vec<String>,
    tracks: Vec<Track>,
    master: u8,
    pitch: i8,
    tempo: f64,
    #[serde(rename = "loop")]
    region: Option<Region>,
    lyrics: Vec<Line>,
}

impl Session {
    fn duration(&self) -> f64 {
        f64::from(self.frames) / f64::from(RATE)
    }

    fn validate(&self) -> Result<()> {
        ensure!(self.version == 1, "Unsupported StillTrack project version.");
        ensure!(
            self.frames > 0 && self.frames <= (u32::MAX - 44) / 4,
            "Invalid stem length."
        );
        ensure!(
            self.master <= 100
                && (-12..=12).contains(&self.pitch)
                && (0.5..=2.).contains(&self.tempo),
            "Invalid mixer settings."
        );
        if let Some(region) = &self.region {
            ensure!(
                region.start >= 0.
                    && region.end <= self.duration()
                    && region.end - region.start >= 0.1,
                "Invalid project loop."
            );
        }
        ensure!(
            self.lyrics
                .iter()
                .all(|l| l.at >= 0. && l.at < self.duration()),
            "Invalid lyric timing."
        );
        ensure!(
            self.bpm.is_none_or(|n| (1..=999).contains(&n)),
            "Invalid tempo."
        );
        ensure!(
            self.runtime.as_deref().is_none_or(|s| s == "onnx"),
            "Invalid runtime."
        );
        if self.engine.is_none() {
            ensure!(self.analysis == "demo", "Missing separation engine.");
        } else {
            let count = if self.engine == Some(Engine::DeFormer) {
                12
            } else {
                6
            };
            let mut scores = self.analysis.split(',');
            ensure!(
                scores.clone().count() == count
                    && scores.all(|s| s.is_empty()
                        || s.parse::<f32>().is_ok_and(|v| (0.0..=100.0).contains(&v))),
                "Invalid instrument analysis."
            );
        }
        let names = self.model.names();
        let visible: Vec<_> = self.tracks.iter().map(|t| t.name.as_str()).collect();
        if self.auto {
            ensure!(
                matches!(
                    (self.engine, self.model),
                    (
                        Some(Engine::Demucs),
                        Mode::Four | Mode::HifiFour | Mode::MdxFour | Mode::Six
                    ) | (Some(Engine::DeFormer), Mode::Twelve)
                ),
                "Invalid Auto-Stem model."
            );
            ensure!(
                self.detected
                    .iter()
                    .all(|n| names.contains(&n.as_str()) && n != "Other"),
                "Invalid detected instruments."
            );
            let mut expected: Vec<_> = names
                .iter()
                .copied()
                .filter(|n| *n != "Other" && visible.contains(n))
                .collect();
            if expected.len() < names.len() {
                expected.push("Other");
            }
            ensure!(visible == expected, "Invalid Auto-Stem grouping.");
        } else {
            // Edited projects contain only the remaining audio, in model order.
            // A DeFormer Auto-Stem mix can end in a combined Other track.
            let mut expected: Vec<_> = names
                .iter()
                .copied()
                .filter(|n| visible.contains(n))
                .collect();
            if matches!(self.model, Mode::Twelve)
                && expected.len() < names.len()
                && visible.last() == Some(&"Other")
            {
                expected.push("Other");
            }
            ensure!(
                !visible.is_empty() && visible == expected,
                "Project tracks do not match the separation mode."
            );
        }
        ensure!(
            self.tracks.iter().all(|t| t.gain <= 100),
            "Invalid track level."
        );
        Ok(())
    }

    fn project_xml(&self) -> String {
        let bpm = self.bpm.unwrap_or(120);
        let seconds = self.duration();
        let beats = seconds * f64::from(bpm) / 60.;
        let mut structure = String::new();
        let mut lanes = String::new();
        for (i, track) in self.tracks.iter().enumerate() {
            // Names come exclusively from the validated model vocabulary.
            let name = &track.name;
            let channel = channel_xml(i, track, false);
            structure.push_str(&format!(r#"<Track id="track{i}" name="{name}" contentType="audio" loaded="true">{channel}</Track>"#));
            lanes.push_str(&format!(r#"<Lanes track="track{i}" id="lane{i}"><Clips id="clips{i}">
              <Clip name="{name}" time="0" duration="{beats}" playStart="0" contentTimeUnit="seconds">
                <Audio id="audio{i}" timeUnit="seconds" channels="2" sampleRate="{RATE}" duration="{seconds}">
                  <File path="audio/{name}.wav" external="false"/>
                </Audio>
              </Clip>
            </Clips></Lanes>"#));
        }
        let master = channel_xml(
            self.tracks.len(),
            &Track {
                name: "Master".into(),
                gain: self.master,
                mute: false,
                solo: false,
            },
            true,
        );
        let version = env!("CARGO_PKG_VERSION");
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<Project version="1.0">
  <Application name="StillTrack" version="{version}"/>
  <Transport><Tempo id="tempo" unit="bpm" value="{bpm}"/><TimeSignature id="meter" numerator="4" denominator="4"/></Transport>
  <Structure>{structure}<Track id="main" name="Master" contentType="audio" loaded="true">{master}</Track></Structure>
  <Arrangement id="arrangement"><Lanes id="lanes" timeUnit="beats">{lanes}</Lanes></Arrangement>
</Project>"#
        )
    }
}

fn channel_xml(i: usize, track: &Track, master: bool) -> String {
    let routing = if master {
        r#"id="master" role="master""#.to_owned()
    } else {
        format!(r#"id="channel{i}" role="regular" destination="master""#)
    };
    let level = f64::from(track.gain) / 100.;
    format!(
        r#"<Channel {routing} audioChannels="2" solo="{}">
      <Mute id="mute{i}" value="{}"/><Pan id="pan{i}" unit="normalized" min="0" max="1" value="0.5"/>
      <Volume id="level{i}" unit="linear" min="0" max="2" value="{level}"/>
    </Channel>"#,
        track.solo, track.mute
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Export,
    Open,
}

pub async fn handle(
    State(slots): State<Arc<Semaphore>>,
    Path(action): Path<Action>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    if !headers.contains_key("x-stilltrack") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let result: Result<Response> = async {
        let progress = Progress::start(&headers)?;
        let dir = tempfile::tempdir()?;
        progress.update(5, "Reading project data");
        save_source(&dir, body).await?;
        let permit = slots.acquire_owned().await?;
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            let file = File::open(dir.path().join("source"))?;
            match action {
                Action::Export => export(file, &progress),
                Action::Open => open(file, &progress),
            }
        })
        .await?
    }
    .await;
    result.unwrap_or_else(|e| (StatusCode::UNPROCESSABLE_ENTITY, e.to_string()).into_response())
}

fn options() -> SimpleFileOptions {
    SimpleFileOptions::default().compression_method(CompressionMethod::Stored)
}

fn read_session(input: impl Read, length: u64) -> Result<Session> {
    ensure!(length <= MAX_METADATA, "Project metadata is too large.");
    let mut data = Vec::new();
    input.take(length).read_to_end(&mut data)?;
    let session: Session =
        serde_json::from_slice(&data).context("Invalid StillTrack project data.")?;
    session.validate()?;
    Ok(session)
}

// Each StillTrack WAV has a canonical 44-byte header and interleaved stereo samples.
fn copy_wav(mut input: impl Read, output: &mut ZipWriter<File>, frames: u32) -> Result<()> {
    let mut header = [0; 44];
    input.read_exact(&mut header)?;
    let wav = hound::WavReader::new(header.as_slice()).context("Invalid project audio.")?;
    ensure!(
        wav.spec() == SPEC
            && wav.len() == frames * 2
            && &header[36..40] == b"data"
            && u32::from_le_bytes(header[40..44].try_into()?) == frames * 4,
        "Unexpected WAV format or length."
    );
    output.write_all(&header)?;
    let bytes = u64::from(frames) * 4;
    ensure!(
        io::copy(&mut input.take(bytes), output)? == bytes,
        "Incomplete project audio."
    );
    Ok(())
}

fn export(file: File, progress: &Progress) -> Result<Response> {
    // The browser streams a length-prefixed JSON snapshot, then the aligned WAV blobs.
    let mut input = BufReader::new(file);
    let mut size = [0; 4];
    input.read_exact(&mut size)?;
    let session = read_session(&mut input, u32::from_le_bytes(size).into())?;
    let mut output = ZipWriter::new(tempfile::tempfile()?);
    output.start_file("project.xml", options())?;
    output.write_all(session.project_xml().as_bytes())?;
    output.start_file("metadata.xml", options())?;
    let title = session
        .title
        .replace(
            |c: char| c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'),
            " ",
        )
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    write!(output, "<MetaData><Title>{title}</Title></MetaData>")?;
    output.start_file(MANIFEST, options())?;
    serde_json::to_writer(&mut output, &session)?;
    let mut paths: Vec<_> = session
        .tracks
        .iter()
        .map(|t| format!("audio/{}.wav", t.name))
        .collect();
    if session.auto {
        paths.extend(
            session
                .model
                .names()
                .iter()
                .map(|n| format!("stilltrack/raw/{n}.wav")),
        );
    }
    for (i, path) in paths.iter().enumerate() {
        progress.update(10 + (85 * i / paths.len()) as u8, "Packing audio tracks");
        output.start_file(path, options())?;
        copy_wav(&mut input, &mut output, session.frames)?;
    }
    ensure!(input.read(&mut [0])? == 0, "Unexpected extra audio.");
    stream_file(output.finish()?, "application/octet-stream", [])
}

fn open(file: File, progress: &Progress) -> Result<Response> {
    let mut archive =
        ZipArchive::new(file).context("Choose a valid StillTrack .dawproject file.")?;
    ensure!(archive.len() <= 27, "Unexpected project contents.");
    let session = {
        let mut entry = archive
            .by_name(MANIFEST)
            .context("Open a .dawproject exported by StillTrack.")?;
        let length = entry.size();
        read_session(&mut entry, length)?
    };
    let visible: Vec<_> = session.tracks.iter().map(|t| t.name.as_str()).collect();
    let raw = if session.auto {
        session.model.names()
    } else {
        &[]
    };
    let mut done = 0;
    let mut collect = |prefix: &str, names: &[&str]| -> Result<File> {
        let mut zip = ZipWriter::new(tempfile::tempfile()?);
        for name in names {
            progress.update(
                10 + (85 * done / (visible.len() + raw.len())) as u8,
                "Checking project audio",
            );
            let mut entry = archive
                .by_name(&format!("{prefix}/{name}.wav"))
                .context("A project track is missing.")?;
            ensure!(
                entry.compression() == CompressionMethod::Stored
                    && entry.size() == 44 + u64::from(session.frames) * 4,
                "Invalid project track."
            );
            zip.start_file(format!("{name}.wav"), options())?;
            copy_wav(&mut entry, &mut zip, session.frames)?;
            // Read through EOF to check the ZIP checksum.
            ensure!(entry.read(&mut [0])? == 0, "Unexpected extra audio.");
            done += 1;
        }
        Ok(zip.finish()?)
    };
    // Return the same stem ZIPs used by the mixer, exports and Auto-Stem regrouping.
    let mut result = collect("audio", &visible)?;
    let size = result.stream_position()?;
    if !raw.is_empty() {
        let mut original = collect("stilltrack/raw", raw)?;
        original.rewind()?;
        io::copy(&mut original, &mut result)?;
    }
    let offset = result.stream_position()?;
    serde_json::to_writer(&mut result, &session)?;
    stream_file(
        result,
        "application/octet-stream",
        [
            ("x-stems-size", &size.to_string()),
            ("x-session-offset", &offset.to_string()),
        ],
    )
}
