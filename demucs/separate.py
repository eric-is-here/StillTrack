"""Separate one local upload with Demucs or Meta's DeFormer-S."""

import logging
import sys
import traceback
import wave

try:
    import numpy as np
    import torch
    from huggingface_hub import constants
    from huggingface_hub.errors import LocalEntryNotFoundError
except ImportError:
    traceback.print_exc()
    sys.exit(3)


DEFORMER_STEMS = {
    "vocals": "Vocals",
    "drums": "Drums",
    "bass": "Bass",
    "piano": "Piano",
    "ac_guitar": "Acoustic Guitar",
    "e_guitar": "Electric Guitar",
    "wind": "Wind",
    "pitched_perc": "Pitched Percussion",
    "keys": "Keys",
    "sitar": "Sitar",
    "sfx": "SFX",
    "strings": "Strings",
}


def load_demucs(name, device):
    from demucs.api import Separator

    # Prefer the cached weights without checking the network on every track.
    offline = constants.HF_HUB_OFFLINE
    constants.HF_HUB_OFFLINE = True
    try:
        return Separator(model="hf://" + name, device=device)
    except LocalEntryNotFoundError:
        if offline:
            raise
    finally:
        constants.HF_HUB_OFFLINE = offline
    return Separator(model="hf://" + name, device=device)


def progress(percent, stage):
    print(f"progress {percent} {stage}", flush=True)


def separate_deformer(mix, device):
    from contextlib import nullcontext
    from pathlib import Path

    # The Rust worker stages both embedded modules in a private job directory.
    sys.path.insert(0, str(Path(__file__).parent))
    from deformer_onnx import OnnxSeparator

    # A non-default stream keeps the ONNX kernels and tensor layout copies ordered.
    stream = torch.cuda.stream(torch.cuda.Stream()) if device == "cuda" else nullcontext()
    with stream:
        separator = OnnxSeparator(device, progress)
        progress(10, "ONNX separation on GPU" if device == "cuda" else "ONNX separation on CPU")
        parts = separator.separate_tensor(mix)
    stems = dict(zip(separator.cfg.sources, parts, strict=True))
    if stems.keys() != DEFORMER_STEMS.keys():
        raise ValueError("Unexpected DeFormer-S instrument families")
    if not torch.isfinite(parts).all():
        raise RuntimeError("Invalid values from ONNX inference")
    return {label: stems[key] for key, label in DEFORMER_STEMS.items()}


def track_demucs(separator):
    models = getattr(separator.model, "models", [separator.model])
    strides = [int((1 - separator._overlap) * int(m.samplerate * m.segment)) for m in models]

    def completed(event):
        if event["state"] != "end":
            return
        index = event["model_idx_in_bag"]
        covered = min(event["segment_offset"] + strides[index], event["audio_length"])
        fraction = (index + covered / event["audio_length"]) / len(strides)
        stage = "Separating stems"
        if len(strides) > 1:
            stage = f"Separating with model {index + 1} of {len(strides)}"
        progress(10 + int(80 * fraction), stage)

    separator.update_parameter(callback=completed)


def separate(model, mix, device):
    if model == "deformer_s":
        try:
            return separate_deformer(mix, device)
        except ImportError:
            traceback.print_exc()
            sys.exit(3)
        except Exception as error:
            # ONNX Runtime raises provider-specific exceptions on CUDA failures.
            if device == "cuda":
                raise RuntimeError("DeFormer-S ONNX GPU inference failed") from error
            raise
    try:
        separator = load_demucs(model, device)
    except ImportError:
        traceback.print_exc()
        sys.exit(3)
    except torch.cuda.OutOfMemoryError:
        raise
    except Exception:
        logging.getLogger(__name__).exception("Failed to load Demucs model %s", model)
        sys.exit(2)

    progress(10, "Separating on GPU" if device == "cuda" else "Separating on CPU")
    track_demucs(separator)
    _, stems = separator.separate_tensor(mix)
    return {name.title(): part for name, part in stems.items()}


def analysis(stems):
    # Match the Rust analysis order. Leave unmodeled instruments unscored.
    energy = {name: part.square().sum().item() for name, part in stems.items()}
    total = max(sum(energy.values()), 1e-12)
    order = DEFORMER_STEMS.values() if len(stems) == 12 else (
        "Vocals", "Drums", "Bass", "Guitar", "Piano", "Other"
    )
    return ",".join(
        f"{100 * energy[name] / total:.2f}" if name in energy else ""
        for name in order
    )


def group_stems(stems, names):
    if "Instrumental" in names:
        vocals = stems.pop("Vocals")
        return {"Vocals": vocals, "Instrumental": sum(stems.values())}
    if len(stems) == 12 and "Other" in names:
        if "Guitar" in names:
            stems["Guitar"] = stems.pop("Acoustic Guitar") + stems.pop("Electric Guitar")
        grouped = {name: stems.pop(name) for name in names if name != "Other"}
        grouped["Other"] = sum(stems.values())
        return grouped
    return stems


def main(model, *names):
    samples = np.fromfile("mix.f32", dtype="<f4").reshape(-1, 2)
    if not np.isfinite(samples).all():
        raise ValueError("Invalid audio samples")
    mix = torch.from_numpy(samples.T)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    try:
        stems = separate(model, mix, device)
    except RuntimeError:
        if device != "cuda":
            raise
        traceback.print_exc()
        # Retry from the original mix after releasing the failed GPU session.
        device = "cpu"
        stems = None
    if stems is None:
        progress(5, "Retrying on CPU")
        torch.cuda.empty_cache()
        stems = separate(model, mix, device)
    progress(90, "Analyzing instruments")
    scores = analysis(stems)
    stems = group_stems(stems, names)

    # One common gain preserves the relative levels when stems are mixed back.
    peak = max(part.abs().max().item() for part in stems.values())
    scale = min(32768.0, 32767.0 / max(peak, 1e-8))
    for index, name in enumerate(names):
        progress(91 + 4 * index // len(names), f"Writing stem {index + 1} of {len(names)}")
        part = stems[name]
        if part.shape != (2, len(samples)) or not torch.isfinite(part).all():
            raise ValueError(f"Invalid {name} stem")
        pcm = (part.T * scale).round().clamp(-32768, 32767).to(torch.int16)
        with wave.open(name, "wb") as output:
            output.setparams((2, 2, 44100, len(samples), "NONE", "NONE"))
            output.writeframes(pcm.numpy().tobytes())
    print("result", device, scores)


if __name__ == "__main__":
    main(*sys.argv[1:])
