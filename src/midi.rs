use anyhow::Result;
use basic_pitch::{
    BasicPitch, NoteParams, Posteriorgram, Posteriorgrams,
    constants::{
        AUDIO_SAMPLE_RATE, MODEL_OUTPUT_CONTOUR, MODEL_OUTPUT_NOTE, MODEL_OUTPUT_ONSET,
        N_FREQ_BINS_CONTOURS, N_FREQ_BINS_NOTES,
    },
    midi::{
        TICKS_PER_BEAT,
        midly::{MetaMessage, MidiMessage, TrackEvent, TrackEventKind},
        note_events_to_midi,
    },
    model::{Backend, MODEL_ONNX},
    notes::NoteEvent,
};
use ort::{session::Session, value::TensorRef};
use rustfft::{FftPlanner, num_complex::Complex32};
use std::{fs::File, io::Write, sync::Mutex};

// Run the bundled Basic Pitch model through the project's ONNX Runtime.
struct PitchModel(Mutex<Session>);

impl Backend for PitchModel {
    fn predict_window(&self, window: &[f32]) -> basic_pitch::Result<Posteriorgrams> {
        let failure = |error: ort::Error| basic_pitch::Error::backend("ONNX", error);
        let tensor =
            TensorRef::from_array_view(([1usize, window.len(), 1], window)).map_err(failure)?;
        let mut session = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let result = session.run(ort::inputs![tensor]).map_err(failure)?;
        let activations = |name: &str, bins| {
            let output = result
                .get(name)
                .ok_or_else(|| basic_pitch::Error::backend("ONNX", format!("Missing {name}")))?;
            let (_, values) = output.try_extract_tensor::<f32>().map_err(failure)?;
            Posteriorgram::from_vec(values.to_vec(), bins)
        };
        Posteriorgrams::new(
            activations(MODEL_OUTPUT_NOTE, N_FREQ_BINS_NOTES)?,
            activations(MODEL_OUTPUT_ONSET, N_FREQ_BINS_NOTES)?,
            activations(MODEL_OUTPUT_CONTOUR, N_FREQ_BINS_CONTOURS)?,
        )
    }
}

#[derive(Default)]
pub struct Transcriber {
    model: Option<BasicPitch>,
}

impl Transcriber {
    pub fn write(&mut self, name: &str, samples: &[f32], mut file: File) -> Result<usize> {
        let duration = samples.len() as f64 / f64::from(AUDIO_SAMPLE_RATE);
        let mut notes = if name == "Drums" {
            drum_hits(samples)
        } else if samples.iter().all(|s| *s == 0.) {
            Vec::new()
        } else {
            if self.model.is_none() {
                let session = Session::builder()?
                    .with_intra_threads(2)?
                    .commit_from_memory(MODEL_ONNX)?;
                self.model = Some(BasicPitch::with_backend(PitchModel(Mutex::new(session))));
            }
            let params = NoteParams {
                bend_offset: -1,
                ..Default::default()
            };
            self.model
                .as_ref()
                .unwrap()
                .transcribe_with(samples, &params)?
                .notes
        };
        notes.retain_mut(|note| {
            note.end_s = note.end_s.min(duration);
            note.start_s < note.end_s
        });
        let mut midi = note_events_to_midi(&notes, &Default::default())?;
        let (channel, program) = match name {
            "Vocals" => (0, 53),
            "Bass" => (1, 33),
            "Guitar" | "Acoustic Guitar" => (2, 25),
            "Piano" => (3, 0),
            "Electric Guitar" => (5, 27),
            "Wind" => (6, 73),
            "Pitched Percussion" => (7, 12),
            "Keys" => (8, 4),
            "Drums" => (9, 0),
            "Sitar" => (10, 104),
            "SFX" => (11, 96),
            "Strings" => (12, 48),
            _ => (4, 0),
        };
        // Basic Pitch uses 120 BPM. Preserve trailing silence so every stem ends at the crop boundary.
        let length = (duration * 2. * f64::from(TICKS_PER_BEAT)).round() as u32;
        for track in &mut midi.tracks {
            let mut ticks = 0u32;
            for event in track {
                match &mut event.kind {
                    TrackEventKind::Midi {
                        channel: ch,
                        message,
                    } => {
                        *ch = channel.into();
                        if let MidiMessage::ProgramChange { program: patch } = message {
                            *patch = program.into();
                        }
                    }
                    TrackEventKind::Meta(MetaMessage::EndOfTrack) => {
                        event.delta = length.saturating_sub(ticks).into();
                    }
                    _ => {}
                }
                ticks += event.delta.as_int();
            }
        }
        let track = midi.tracks.last_mut().unwrap();
        track.insert(
            0,
            TrackEvent {
                delta: 0.into(),
                kind: TrackEventKind::Meta(MetaMessage::TrackName(name.as_bytes())),
            },
        );
        let mut bytes = Vec::new();
        midi.write(&mut bytes)
            .map_err(|e| anyhow::anyhow!(e.to_string()))?;
        file.write_all(&bytes)?;
        Ok(notes.len())
    }
}

// Percussion has no stable fundamental. Detect sharp rises in three frequency bands
// and map them to General MIDI kick, snare and closed hi-hat on channel 10.
fn drum_hits(samples: &[f32]) -> Vec<NoteEvent> {
    const WINDOW: usize = 512;
    const HOP: usize = 128;
    let fft = FftPlanner::new().plan_fft_forward(WINDOW);
    let mut buffer = [Complex32::default(); WINDOW];
    let weights = std::array::from_fn::<_, WINDOW, _>(|i| {
        (std::f32::consts::PI * i as f32 / WINDOW as f32)
            .sin()
            .powi(2)
    });
    let mut prior = [0f32; 3];
    let mut peaks = [0f32; 3];
    let mut attacks = Vec::new();
    for center in (0..samples.len()).step_by(HOP) {
        for (i, bin) in buffer.iter_mut().enumerate() {
            let index = (center + i).wrapping_sub(WINDOW / 2);
            *bin = Complex32::new(samples.get(index).copied().unwrap_or(0.) * weights[i], 0.);
        }
        fft.process(&mut buffer);
        let mut attack = [0.; 3];
        for (band, range) in [1..4, 4..70, 70..240].into_iter().enumerate() {
            let level = buffer[range]
                .iter()
                .map(|z| z.norm_sqr())
                .sum::<f32>()
                .sqrt();
            attack[band] = (level - prior[band]).max(0.);
            peaks[band] = peaks[band].max(attack[band]);
            prior[band] = level;
        }
        attacks.push(attack);
    }
    let mut notes = Vec::new();
    let mut next = [0; 3];
    for (frame, attack) in attacks.iter().enumerate() {
        let neighbors = &attacks[frame.saturating_sub(3)..(frame + 4).min(attacks.len())];
        for (band, pitch) in [36, 38, 42].into_iter().enumerate() {
            let strength = attack[band] / peaks[band].max(0.1);
            if frame < next[band]
                || strength < 0.14
                || neighbors.iter().any(|a| a[band] > attack[band])
            {
                continue;
            }
            let start_s = (frame * HOP) as f64 / f64::from(AUDIO_SAMPLE_RATE);
            notes.push(NoteEvent {
                start_frame: frame,
                end_frame: frame + 7,
                start_s,
                end_s: start_s + 0.04,
                pitch,
                amplitude: strength.sqrt(),
                pitch_bends: None,
            });
            next[band] = frame + 9;
        }
    }
    notes
}
