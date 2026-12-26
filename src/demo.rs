//! An original, multitrack synth loop. The demo exposes the dry parts
//! directly so the player is usable even before FFmpeg is installed.
use crate::{RATE, Tracks};
use anyhow::Result;
use std::f32::consts::TAU;

fn wave(cycles: f32) -> f32 {
    (TAU * cycles).sin()
}
fn pitch(note: i32) -> f32 {
    440. * 2f32.powf((note - 69) as f32 / 12.)
}
fn fade(t: f32) -> f32 {
    t.clamp(0., 1.)
}

pub fn generate(tracks: &mut Tracks, progress: impl Fn(u32, u32)) -> Result<()> {
    let chords = [
        [53, 57, 60, 64],
        [48, 55, 59, 64],
        [55, 59, 62, 69],
        [45, 52, 55, 60],
    ];
    let tune = [
        69, 72, 76, 74, 72, 67, 64, 67, 71, 74, 79, 76, 72, 69, 67, 64,
    ];
    let mut random = 54321u32;
    let mut prev = 0.;
    let frames = 64 * RATE;
    for i in 0..frames {
        let t = i as f32 / RATE as f32;
        let bar = (t / 2.) as usize;
        let chord = chords[bar % 4];
        let beat = t % 0.5;
        let phrase = bar % 8;
        let step = (t * 2.) as usize;
        let chorus = matches!(bar, 8..=13 | 22..=29);
        let gain = fade(t * 3.) * fade((64. - t) * 0.7);
        let mut parts = [[0.; 2]; 6];
        let lead = t % 0.5;
        let note = tune[step % 16];
        let v = pitch(note) * lead + 0.045 * wave(5.2 * t);
        let breath = fade(lead * 15.) * fade((0.47 - lead) * 8.) * (0.78 + 0.22 * wave(t * 0.68));
        let emphasis = [
            0.85, 0.52, 1., 0.35, 0.72, 0.91, 0.56, 0., 0.42, 0.84, 0.68, 0., 1., 0.73, 0., 0.28,
        ];
        if !matches!(bar, 0 | 1 | 7 | 15 | 16 | 17 | 21 | 30 | 31) {
            let voice = if chorus { 0.14 } else { 0.09 }
                * emphasis[step % 16]
                * breath
                * (wave(v) + 0.4 * wave(2. * v) + 0.24 * wave(3. * v) + 0.13 * wave(5. * v));
            parts[0] = [voice; 2];
        }
        random = random.wrapping_mul(1664525).wrapping_add(1013904223);
        let noise = (random as i32) as f32 / i32::MAX as f32;
        let hat = (noise - prev) * 0.046 * (-53. * (t % 0.25)).exp();
        prev = noise;
        let kick = wave(51. * beat + 2.8 * (1. - (-45. * beat).exp())) * 0.34 * (-13. * beat).exp();
        let snare = (0.19 * noise + 0.07 * wave(185. * beat)) * (-19. * beat).exp();
        if !matches!(bar, 0 | 16 | 17 | 31) {
            let drums =
                hat + if t % 1. >= 0.5 {
                    snare
                } else {
                    kick * if chorus { 1. } else { 0.7 }
                } + if chorus && phrase >= 4 {
                    0.36 * kick
                } else {
                    0.
                };
            parts[1] = [drums; 2];
        }
        let b = pitch(chord[0] - 24 + if step % 4 == 3 { 12 } else { 0 }) * beat;
        let bass = 0.21
            * [1., 0.57, 0.76, 0.33, 1., 0., 0.74, 0.5][step % 8]
            * if chorus { 1. } else { 0.62 }
            * (wave(b) + 0.24 * wave(2. * b))
            * fade(beat * 26.)
            * fade((0.49 - beat) * 14.)
            * (-2.6 * beat).exp();
        if !matches!(bar, 0 | 1 | 2 | 15 | 16 | 17 | 18 | 31) {
            parts[2] = [bass; 2];
        }
        let pick = t % 0.25;
        let g = pitch(chord[[0, 2, 1, 3, 2, 1, 3, 1][(t * 4.) as usize % 8]] + 12) * pick;
        let pluck = (wave(g) + 0.31 * wave(2. * g) + 0.14 * wave(3. * g))
            * (-14. * pick).exp()
            * fade(pick * 150.)
            * fade((0.25 - pick) * 60.);
        if !matches!(phrase, 2 | 3 | 6) {
            parts[3] = [0.074 * pluck, 0.039 * pluck];
        }
        let key = t % 2.;
        for note in chord {
            let f = pitch(note);
            let piano = (wave(f * key) + 0.27 * wave(2.003 * f * key))
                * (-2. * key).exp()
                * fade(key * 90.)
                * fade((2. - key) * 10.);
            let pad = fade(key * 2.) * fade((2. - key) * 2.) * if chorus { 0.034 } else { 0.015 };
            for ch in 0..2 {
                parts[4][ch] += piano * [0.034, 0.053][ch] * [1., 0.74, 0.52, 0.85][bar % 4];
                parts[5][ch] += pad * wave(f * key + [0.19, -0.2][ch] * key);
            }
        }
        let last = tracks.files.len() - 1;
        for ch in 0..2 {
            parts[last][ch] = parts[last..].iter().map(|p| p[ch]).sum();
        }
        for p in &mut parts[..=last] {
            for s in p {
                *s *= gain;
            }
        }
        tracks.write(&parts)?;
        if (i + 1) % RATE == 0 {
            progress(i + 1, frames);
        }
    }
    Ok(())
}
