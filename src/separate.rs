use crate::{Mode, RATE, Tracks};
use anyhow::{Result, ensure};
use rustfft::{FftPlanner, num_complex::Complex32 as C};
use std::{f32::consts::PI, io::Read};

fn ramp(x: f32, start: f32, end: f32) -> f32 {
    ((x - start) / (end - start)).clamp(0., 1.)
}

// Frequency-domain mid/side filtering. The masks represent acoustic cues,
// not probabilities. Only the mid channel can enter the vocal estimate.
struct Bin {
    mid: C,
    side: C,
    magnitude: f32,
    history: f32,
    voice: f32,
    strike: f32,
    harmonic: f32,
}

impl Bin {
    fn update(&mut self, positive: C, mirror: C) {
        // Two real FFTs packed in one complex transform.
        self.mid = (positive + mirror.conj()) * 0.5;
        self.side = (positive - mirror.conj()) * C::new(0., -0.5);
        self.magnitude = (self.mid.norm_sqr() + self.side.norm_sqr()).sqrt();
    }

    fn masks(&mut self, hz: f32, neighborhood: f32, mode: Mode, harmonic: f32) -> [f32; 5] {
        let detailed = mode != Mode::Two;
        let level = self.magnitude + 1e-10;
        let center = self.mid.norm_sqr() / (level * level);
        let onset = ramp(1. - self.history / level, 0.25, 0.95);
        let broad = ramp(neighborhood / level, 0.12, 0.95);
        self.history += (level - self.history) * 0.23;
        // Retain a struck note's attack for the early part of its decay.
        self.strike = (self.strike * 0.94).max(onset * broad);
        self.harmonic += (harmonic - self.harmonic) * 0.4;
        let percussive =
            (onset * (0.28 + 0.72 * broad) + broad * 0.28 + ramp(hz, 5500., 11500.) * 0.4).min(1.);
        let band = ramp(hz, 85., 215.) * (1. - ramp(hz, 3600., 9000.));
        let mut target =
            ramp(center, 0.52, 0.99) * band * (1. - percussive * if detailed { 0.95 } else { 0.5 });
        if matches!(mode, Mode::Four | Mode::Six) {
            target *= (0.25 + 0.75 * self.harmonic) * (1. - 0.5 * self.strike);
        }
        self.voice = if detailed {
            0.35 * self.voice + 0.65 * target
        } else {
            target
        };
        let drums = percussive * (0.25 + 0.75 * ramp(hz, 75., 160.))
            + onset * (1. - ramp(hz, 75., 160.)) * 0.6;
        let bass = (1. - drums) * (1. - ramp(hz, 105., 285.));
        let tonal =
            (1. - drums - bass) * (1. - broad) * (1. - ramp(hz, 3700., 7000.)) * self.harmonic;
        // Favor sustained midrange partials for guitar and wider,
        // brighter struck notes for piano. Both can occur in either part.
        let guitar = tonal
            * ramp(hz, 135., 310.)
            * (1. - ramp(hz, 950., 2400.))
            * (0.85 - 0.55 * self.strike);
        let piano = (tonal - guitar) * (0.45 + 0.45 * self.strike + 0.1 * (1. - center));
        [self.voice, drums, bass, guitar, piano]
    }
}

// Match local peaks to a possible fundamental and at least two overtones.
// Interpolate the fundamental between FFT bins so upper partials stay aligned.
fn harmonic_support(bins: &[Bin], resolution: f32, support: &mut [f32]) {
    support.fill(0.);
    let floor = bins.iter().map(|b| b.magnitude).fold(0., f32::max) * 0.015;
    for k in (80. / resolution).ceil() as usize..=(1150. / resolution) as usize {
        let [left, peak, right] = [k - 1, k, k + 1].map(|i| bins[i].magnitude);
        if peak <= floor || peak <= left || peak <= right {
            continue;
        }
        let fundamental = k as f32 + 0.5 * (right - left) / (2. * peak - left - right);
        let mut partials = vec![k];
        for multiple in 2..=7 {
            let center = (fundamental * multiple as f32).round() as usize;
            let mut best = center;
            for i in center - 1..=center + 1 {
                if bins[i].magnitude > bins[best].magnitude {
                    best = i;
                }
            }
            let value = bins[best].magnitude;
            if value > (0.045 * peak).max(floor)
                && value > bins[best - 1].magnitude
                && value > bins[best + 1].magnitude
            {
                partials.push(best);
            }
        }
        if partials.len() >= 3 {
            for index in partials {
                support[index - 2..=index + 2].fill(1.);
            }
        }
    }
}

pub fn split(
    mut input: impl Read,
    tracks: &mut Tracks,
    progress: impl Fn(u64),
) -> Result<[f64; 6]> {
    let mode = tracks.mode;
    let detailed = mode != Mode::Two;
    let n = if detailed { 4096 } else { 2048 };
    let hop = n / 4;
    let mut planner = FftPlanner::new();
    let fft = planner.plan_fft_forward(n);
    let inverse = planner.plan_fft_inverse(n);
    let window: Vec<_> = (0..n).map(|i| (PI * i as f32 / n as f32).sin()).collect();
    let mut time = vec![C::default(); n];
    let mut spectrum = time.clone();
    let count = mode.names().len() - 1;
    let mut parts = vec![time.clone(); count];
    let mut overlap = parts.clone();
    let mut bins: Vec<_> = (0..=n / 2)
        .map(|_| Bin {
            mid: C::default(),
            side: C::default(),
            magnitude: 0.,
            history: 0.,
            voice: 0.,
            strike: 0.,
            harmonic: 0.,
        })
        .collect();
    let mut energy = [0f64; 6];
    let mut support = vec![0.; bins.len()];
    let resolution = RATE as f32 / n as f32;
    let mut bytes = vec![0; hop * 8];
    let mut received = 0i64;
    let mut start = hop as i64 - n as i64;
    let mut ended = false;
    while !ended || start < received {
        let mut len = 0;
        while !ended && len < bytes.len() {
            let read = input.read(&mut bytes[len..])?;
            ended = read == 0;
            len += read;
        }
        ensure!(len % 8 == 0, "Incomplete stereo data");
        received += (len / 8) as i64;
        time.copy_within(hop.., 0);
        time[n - hop..].fill(C::default());
        for (frame, sample) in bytes[..len]
            .as_chunks::<8>()
            .0
            .iter()
            .zip(&mut time[n - hop..])
        {
            let left = f32::from_le_bytes(frame[..4].try_into()?);
            let right = f32::from_le_bytes(frame[4..].try_into()?);
            ensure!(
                left.is_finite() && right.is_finite(),
                "Invalid audio samples"
            );
            *sample = C::new((left + right) * 0.5, (left - right) * 0.5);
        }
        for i in 0..n {
            spectrum[i] = time[i] * window[i];
        }
        fft.process(&mut spectrum);
        for (k, bin) in bins.iter_mut().enumerate() {
            bin.update(spectrum[k], spectrum[(n - k) % n]);
        }
        harmonic_support(&bins, resolution, &mut support);
        for k in 0..bins.len() {
            let neighbors = &bins[k.saturating_sub(6)..(k + 7).min(bins.len())];
            let mean = (neighbors.iter().map(|b| b.magnitude).sum::<f32>() - bins[k].magnitude)
                / (neighbors.len() - 1) as f32;
            let bin = &mut bins[k];
            let masks = bin.masks(k as f32 * resolution, mean, mode, support[k]);
            let vocal = bin.mid * masks[0];
            let mid = bin.mid - vocal;
            let remaining = (mid.norm_sqr() + bin.side.norm_sqr()) as f64;
            let centered = vocal.norm_sqr() as f64;
            energy[0] += centered * support[k] as f64;
            energy[5] += centered * (1. - support[k]) as f64;
            for i in 1..5 {
                energy[i] += remaining * masks[i] as f64;
            }
            energy[5] += remaining * (1. - masks[1..].iter().sum::<f32>()).max(0.) as f64;
            for (i, part) in parts.iter_mut().enumerate() {
                let (m, s) = if i == 0 {
                    (vocal, C::default())
                } else {
                    (mid * masks[i], bin.side * masks[i])
                };
                part[k] = m + C::i() * s;
                if k > 0 && k < n / 2 {
                    part[n - k] = m.conj() + C::i() * s.conj();
                }
            }
        }
        for (part, out) in parts.iter_mut().zip(&mut overlap) {
            inverse.process(part);
            out.copy_within(hop.., 0);
            out[n - hop..].fill(C::default());
            // Four overlapping sine windows sum to two after analysis and synthesis.
            for i in 0..n {
                out[i] += part[i] * (window[i] / (2 * n) as f32);
            }
        }
        if start >= 0 {
            for (j, &original) in time[..hop.min((received - start) as usize)]
                .iter()
                .enumerate()
            {
                let mut frame = [[0.; 2]; 6];
                let mut residual = original;
                for (i, out) in overlap.iter().enumerate() {
                    let sample = out[j];
                    frame[i] = [sample.re + sample.im, sample.re - sample.im];
                    residual -= sample;
                }
                frame[count] = [residual.re + residual.im, residual.re - residual.im];
                tracks.write(&frame)?;
            }
        }
        start += hop as i64;
        if start > 0 {
            progress(start.min(received) as u64);
        }
    }
    ensure!(
        received > 0,
        "No audio found. Choose a supported file with an audio track."
    );
    let total = energy.iter().sum::<f64>();
    Ok(energy.map(|v| 100. * v / total.max(1e-12)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    #[test]
    fn centered_tone_requires_overtones_for_voice_detection() -> Result<()> {
        for harmonics in [false, true] {
            let dir = tempfile::tempdir()?;
            let mut tracks = Tracks::new(Mode::Six, &dir)?;
            let mut input = Vec::new();
            for i in 0..RATE {
                let phase = TAU * 330. * i as f32 / RATE as f32;
                let mut sample = 0.3 * phase.sin();
                if harmonics {
                    sample += 0.13 * (phase * 2.).sin() + 0.08 * (phase * 3.).sin();
                }
                input.extend_from_slice(&sample.to_le_bytes());
                input.extend_from_slice(&sample.to_le_bytes());
            }
            let scores = split(input.as_slice(), &mut tracks, |_| {})?;
            if harmonics {
                assert!(scores[0] > 50., "{scores:?}");
            } else {
                assert!(scores[0] < 3., "{scores:?}");
            }
        }
        Ok(())
    }
}
