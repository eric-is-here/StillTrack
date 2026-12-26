use crate::{DEFORMER_NAMES, Mode, Progress, RATE, pack, save_source, stream_file};
use anyhow::{Result, ensure};
use axum::{
    body::Body,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use hound::{SampleFormat, WavReader, WavSpec, WavWriter};
use serde::Deserialize;
use std::{fs::File, io, sync::Arc};
use tempfile::TempDir;
use tokio::sync::Semaphore;
use zip::{CompressionMethod, ZipArchive};

#[derive(Deserialize)]
pub struct Selection {
    // Omitted for automatic detection. An empty list groups everything into Other.
    keep: Option<String>,
}

pub async fn regroup(
    State(slots): State<Arc<Semaphore>>,
    Query(selection): Query<Selection>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    if !headers.contains_key("x-stilltrack") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let result: Result<Response> = async {
        let progress = Progress::start(&headers)?;
        let dir = tempfile::tempdir()?;
        save_source(&dir, body).await?;
        let slot = slots.acquire_owned().await?;
        tokio::task::spawn_blocking(move || {
            let _slot = slot;
            group(&dir, selection, &progress)
        })
        .await?
    }
    .await;
    result.unwrap_or_else(|e| (StatusCode::UNPROCESSABLE_ENTITY, e.to_string()).into_response())
}

pub(crate) const SPEC: WavSpec = WavSpec {
    channels: 2,
    sample_rate: RATE,
    bits_per_sample: 16,
    sample_format: SampleFormat::Int,
};
const WINDOW: usize = RATE as usize; // Half a second, stereo.

fn detected(part: &[f64], mix: &[f64], samples: usize) -> bool {
    let total: f64 = mix.iter().sum();
    if total <= 0.0 {
        return false;
    }
    if part.iter().sum::<f64>() >= 0.03 * total {
        return true;
    }
    let floor = mix.iter().copied().fold(0., f64::max) * 0.001;
    let mut run = 0;
    for (index, (&power, &all)) in part.iter().zip(mix).enumerate() {
        if all > floor && power >= 0.10 * all {
            run += (samples - index * WINDOW).min(WINDOW);
            if run >= 2 * WINDOW {
                return true;
            }
        } else {
            run = 0;
        }
    }
    false
}

fn group(dir: &TempDir, selection: Selection, progress: &Progress) -> Result<Response> {
    let mut archive = ZipArchive::new(File::open(dir.path().join("source"))?)?;
    let names = match archive.len() {
        4 => Mode::Four.names(),
        6 => Mode::Six.names(),
        12 => &DEFORMER_NAMES,
        _ => anyhow::bail!("Expected a complete model split."),
    };
    let mut samples = 0;
    let mut powers = Vec::new();
    let mut mix = Vec::new();
    for (index, name) in names.iter().enumerate() {
        progress.update(
            5 + (50 * index / names.len()) as u8,
            "Detecting instruments",
        );
        let mut entry = archive.by_index(index)?;
        ensure!(
            entry.name() == format!("{name}.wav")
                && entry.compression() == CompressionMethod::Stored,
            "Invalid source stem."
        );
        let path = dir.path().join(name);
        io::copy(&mut entry, &mut File::create(&path)?)?;
        let mut reader = WavReader::open(&path)?;
        let len = reader.len() as usize;
        ensure!(
            reader.spec() == SPEC
                && len > 0
                && len.is_multiple_of(2)
                && entry.size() == 44 + 2 * len as u64,
            "Invalid stereo WAV."
        );
        if index == 0 {
            samples = len;
            mix = vec![0.; len.div_ceil(WINDOW)];
        }
        ensure!(len == samples, "Stem lengths differ.");
        let mut energy = vec![0.; mix.len()];
        for (i, value) in reader.samples::<i16>().enumerate() {
            energy[i / WINDOW] += f64::from(value?).powi(2);
        }
        for (all, part) in mix.iter_mut().zip(&energy) {
            *all += part;
        }
        powers.push(energy);
    }
    let automatic: Vec<_> = names
        .iter()
        .copied()
        .zip(&powers)
        .filter(|(name, power)| *name != "Other" && detected(power, &mix, samples))
        .map(|(name, _)| name)
        .collect();
    let mut keep = automatic.clone();
    if let Some(list) = &selection.keep {
        keep.clear();
        for name in list.split_terminator(',') {
            ensure!(
                names.contains(&name) && name != "Other" && !keep.contains(&name),
                "Invalid stem selection."
            );
            keep.push(name);
        }
    }
    let (mut visible, grouped): (Vec<_>, Vec<_>) =
        names.iter().copied().partition(|name| keep.contains(name));
    if !grouped.is_empty() {
        progress.update(60, "Combining quieter parts");
        let mut sum = vec![0_i32; samples];
        for name in grouped {
            let reader = WavReader::open(dir.path().join(name))?;
            for (out, sample) in sum.iter_mut().zip(reader.into_samples::<i16>()) {
                *out += i32::from(sample?);
            }
        }
        let peak = sum.iter().map(|v| v.unsigned_abs()).max().unwrap_or(0);
        let gain = 32767.0 / peak.max(32767) as f64;
        // Apply one gain to every stem if the combined part would clip.
        if gain < 1.0 {
            for name in &visible {
                let path = dir.path().join(name);
                let reader = WavReader::open(&path)?;
                let scaled = dir.path().join("scaled.wav");
                let mut output = WavWriter::create(&scaled, SPEC)?;
                for sample in reader.into_samples::<i16>() {
                    output.write_sample((f64::from(sample?) * gain).round() as i16)?;
                }
                output.finalize()?;
                std::fs::rename(scaled, path)?;
            }
        }
        let mut output = WavWriter::create(dir.path().join("Other"), SPEC)?;
        for value in sum {
            output.write_sample((f64::from(value) * gain).round() as i16)?;
        }
        output.finalize()?;
        visible.push("Other");
    }
    let zip = pack(&visible, dir, progress)?;
    stream_file(
        zip,
        "application/zip",
        [("x-detected", &automatic.join(","))],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn brief_solo_and_bleed() {
        let mut parts = [1.; 30];
        let mix = [100.; 30];
        assert!(!detected(&parts, &mix, 30 * WINDOW));
        parts[5..7].fill(11.);
        assert!(detected(&parts, &mix, 30 * WINDOW));
        assert!(!detected(&[0.], &[0.], WINDOW));
    }
}
