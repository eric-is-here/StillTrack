use crate::RATE;
use anyhow::Result;
use std::{
    fs::File,
    io::{BufReader, Read},
};
use tempfile::TempDir;

// Measure attacks in three bands every 10 ms, before separation or mixer gain.
pub fn detect(dir: &TempDir) -> Result<Option<u32>> {
    let mut audio = BufReader::new(File::open(dir.path().join("mix.f32"))?);
    let mut block = [0u8; (RATE as usize / 100) * 8];
    let mut previous = [0.0_f32; 3];
    let mut low = [0.0; 2];
    let mut mid = [0.0; 2];
    let mut attacks = Vec::new();
    loop {
        if let Err(error) = audio.read_exact(&mut block) {
            if error.kind() == std::io::ErrorKind::UnexpectedEof {
                break;
            }
            return Err(error.into());
        }
        let mut power = [0.0_f32; 3];
        for (i, bytes) in block.as_chunks::<4>().0.iter().enumerate() {
            let channel = i % 2;
            let sample = f32::from_le_bytes(*bytes);
            low[channel] += 0.023 * (sample - low[channel]);
            mid[channel] += 0.25 * (sample - mid[channel]);
            power[0] += low[channel].powi(2);
            power[1] += (mid[channel] - low[channel]).powi(2);
            power[2] += (sample - mid[channel]).powi(2);
        }
        let mut attack = 0.0;
        for (energy, last) in power.iter().zip(&mut previous) {
            let level = energy.sqrt().ln_1p();
            attack += (level - *last).max(0.0);
            *last = level;
        }
        attacks.push(attack);
    }
    Ok(estimate(&attacks))
}

fn estimate(attacks: &[f32]) -> Option<u32> {
    if attacks.len() < 400 {
        return None;
    }
    let mean = attacks.iter().sum::<f32>() / attacks.len() as f32;
    let pulses: Vec<_> = attacks
        .windows(3)
        .map(|w| ((w[0] + 2.0 * w[1] + w[2]) * 0.25 - mean).max(0.0))
        .collect();
    let energy = pulses.iter().map(|x| x * x).sum::<f32>();
    if energy < 0.001 || !energy.is_finite() {
        return None;
    }
    // Reward a recurring beat as well as its second and third repetitions.
    let mut correlation = [0.0; 305];
    for (lag, score) in correlation.iter_mut().enumerate().skip(29) {
        *score = pulses
            .iter()
            .zip(&pulses[lag..])
            .map(|(a, b)| a * b)
            .sum::<f32>()
            / energy;
    }
    let mut best = 0.0;
    let mut bpm = None;
    for candidate in 60..=200 {
        let lag = 6000.0 / candidate as f32;
        let at = |beats: f32| {
            let index = lag * beats;
            let i = index as usize;
            correlation[i] + index.fract() * (correlation[i + 1] - correlation[i])
        };
        // Favor a direct pulse over a slower multiple with similar alignment.
        let score = (at(1.0) + 0.55 * at(2.0) + 0.3 * at(3.0)) * (candidate as f32).powf(0.16);
        if at(1.0) > 0.14 && score > best {
            best = score;
            bpm = Some(candidate);
        }
    }
    bpm
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steady_pulses_and_silence() {
        assert_eq!(estimate(&[0.0; 1000]), None);
        assert_eq!(estimate(&[0.1; 80]), None);
        for tempo in [72, 90, 100, 120, 128, 150, 180] {
            let mut pulses = vec![0.; 2000];
            for beat in 0..tempo / 3 {
                pulses[3 + (beat * 6000 + tempo / 2) / tempo] = 1.;
            }
            assert!(
                estimate(&pulses).is_some_and(|b| b.abs_diff(tempo as u32) <= 1),
                "{tempo}"
            );
        }
    }
}
