"""Export the pinned DeFormer-S checkpoint once and run its network in ONNX Runtime."""

import json
import tempfile
import warnings
from pathlib import Path

import numpy as np
import torch
from deformer import DeFormer, DeFormerConfig, Separator
from torch import nn

# Load Torch's CUDA DLLs before importing ONNX Runtime on Windows.
# isort: split
import onnxruntime as ort

REVISION = "5e8783ca563f997dc697bc10c0241a1e42d63ee7"
ROWS = 6  # Divides both axes of the 186 x 174 latent grid.
FUSION_ROWS = 28  # The final fusion attends over time independently for each of 616 bins.


class Encoder(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, spec):
        latent, levels = self.model._encode(spec)
        bottleneck = self.model.bottleneck
        hidden = bottleneck.expand(latent.permute(0, 2, 3, 1))
        hidden = hidden.reshape(
            *self.model.cfg.latent_shape(), self.model.n_slots, bottleneck.width
        )
        return hidden.permute(2, 0, 1, 3) + bottleneck.embed, levels[0][0], levels[1][0]


class Decoder(nn.Module):
    def __init__(self, model, levels):
        super().__init__()
        self.model = model
        self.sizes, self.targets = levels[1][1:]

    def forward(self, hidden, deep, slot):
        block = self.model.bottleneck
        x = block.contract(hidden) * block.affine_scale[slot] + block.affine_shift[slot]
        x = self.model.fusions[0](x.permute(0, 3, 1, 2), deep)
        return self.model.upsamplers[0](x, self.sizes, self.targets)


class Readout(nn.Module):
    def __init__(self, head, levels):
        super().__init__()
        self.head = head
        self.sizes, self.targets = levels[0][1:]

    def forward(self, x):
        return self.head(x, self.sizes, self.targets)


def attention(graph, query, key, value, *unused, heads):
    # Keep attention fused. Materializing all pairwise scores exhausts laptop GPUs.
    dims = graph.op("Constant", value_t=torch.tensor([0, 0, -1], dtype=torch.int64))
    tensors = [graph.op("Transpose", x, perm_i=[0, 2, 1, 3]) for x in (query, key, value)]
    packed = [graph.op("Reshape", x, dims) for x in tensors]
    result = graph.op("com.microsoft::MultiHeadAttention", *packed, num_heads_i=next(heads))
    result = graph.op("Reshape", result, graph.op("Shape", tensors[0]))
    return graph.op("Transpose", result, perm_i=[0, 2, 1, 3]).setType(query.type())


@torch.no_grad()
def export_network(folder, device, progress):
    from dataclasses import asdict
    from functools import partial

    import onnx
    from deformer import load_model
    from huggingface_hub import hf_hub_download

    progress(5, "Preparing DeFormer-S weights")
    checkpoint = hf_hub_download("facebook/DeFormer", "deformer_s.pt", revision=REVISION)
    model = load_model(checkpoint, device=device)
    cfg = model.cfg
    dtype = torch.float16 if device == "cuda" else torch.float32
    # Keep rotary frequencies in float32 even when exporting half precision weights.
    for parameter in model.parameters():
        parameter.data = parameter.detach().to(dtype)
    frequencies, frames = cfg.latent_shape()
    slots = len(cfg.sources)
    if frames % ROWS or frequencies % ROWS or len(model.encoder) != 2:
        raise ValueError("Unexpected DeFormer-S architecture")

    def export(name, module, *inputs):
        path = folder / (name + ".onnx")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", torch.jit.TracerWarning)
            torch.onnx.export(module.eval(), inputs, path, dynamo=False, opset_version=20)
        onnx.checker.check_model(str(path))

    # After the transposed convolution, tracing loses the head dimension.
    # Supply it from each attention layer in the order the graphs are exported.
    layers = [
        layer for block in model.bottleneck.blocks for layer in (block.time_attn, block.freq_attn)
    ]
    layers.extend(fusion.attn for fusion in model.fusions)
    heads = iter(layer.attn.num_heads for layer in layers)
    torch.onnx.register_custom_op_symbolic(
        "aten::scaled_dot_product_attention", partial(attention, heads=heads), 20
    )
    progress(6, "Converting DeFormer-S encoder to ONNX")
    spec = torch.zeros(1, 4, cfg.nfft // 2 + 1, frames, dtype=dtype, device=device)
    _, levels = model._encode(spec)
    export("encoder", Encoder(model), spec)
    time_rows = spec.new_zeros(ROWS, slots * frames, cfg.slot_width)
    freq_rows = spec.new_zeros(ROWS, slots * frequencies, cfg.slot_width)
    for index, block in enumerate(model.bottleneck.blocks):
        progress(7, f"Converting attention block {index + 1} of {len(model.bottleneck.blocks)}")
        export(f"time{index}", block.time_attn, time_rows)
        export(f"freq{index}", nn.Sequential(block.freq_attn, block.mlp), freq_rows)
    progress(8, "Converting DeFormer-S decoder to ONNX")
    hidden = spec.new_zeros(1, frequencies, frames, cfg.slot_width)
    export("decoder", Decoder(model, levels), hidden, levels[1][0], torch.tensor(0, device=device))
    shallow = levels[0][0]
    if shallow.shape[2] % FUSION_ROWS:
        raise ValueError("Unsupported DeFormer-S skip dimensions")
    chunk = shallow[:, :, :FUSION_ROWS].contiguous()
    export("fusion", model.fusions[1], chunk, chunk.clone())
    for index, head in enumerate(model.upsamplers[-1].slots):
        export(f"head{index}", Readout(head, levels), levels[0][0])
    (folder / "config.json").write_text(json.dumps(asdict(cfg)), encoding="utf-8")


def model_folder(device, progress):
    from huggingface_hub import constants

    root = Path(constants.HF_HOME) / "stilltrack"
    folder = root / f"deformer-s-{REVISION[:10]}-v4-{device}"
    if not folder.is_dir():
        root.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=root) as temp:
            export_network(Path(temp), device, progress)
            try:
                Path(temp).rename(folder)
            except FileExistsError:
                if not folder.is_dir():
                    raise
    return folder


def session(path, device):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1 if device == "cuda" else min(8, torch.get_num_threads())
    options.enable_cpu_mem_arena = False
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    options.log_severity_level = 3
    providers = ["CPUExecutionProvider"]
    if device == "cuda":
        providers = [
            (
                "CUDAExecutionProvider",
                {
                    "user_compute_stream": str(torch.cuda.current_stream().cuda_stream),
                    "arena_extend_strategy": "kSameAsRequested",
                    "cudnn_conv_algo_search": "HEURISTIC",
                },
            )
        ]
    runtime = ort.InferenceSession(str(path), options, providers=providers, enable_fallback=False)
    if device == "cuda" and runtime.get_providers()[0] != "CUDAExecutionProvider":
        raise RuntimeError("ONNX Runtime CUDA provider unavailable")
    return runtime


def run(runtime, inputs, *outputs, release=False):
    # Bind contiguous storage directly, keeping intermediate tensors on the GPU.
    binding = runtime.io_binding()
    for nodes, tensors, bind in (
        (runtime.get_inputs(), inputs, binding.bind_input),
        (runtime.get_outputs(), outputs, binding.bind_output),
    ):
        for node, tensor in zip(nodes, tensors, strict=True):
            if not tensor.is_contiguous():
                raise ValueError(f"Non-contiguous ONNX buffer for {node.name}")
            dtype = {torch.float16: np.float16, torch.float32: np.float32, torch.int64: np.int64}[
                tensor.dtype
            ]
            bind(node.name, tensor.device.type, 0, dtype, tuple(tensor.shape), tensor.data_ptr())
    options = None
    if release and inputs[0].is_cuda:
        # Each session owns a separate arena. Release scratch space at stage boundaries.
        options = ort.RunOptions()
        options.add_run_config_entry("memory.enable_memory_arena_shrinkage", "gpu:0")
    runtime.run_with_iobinding(binding, options)


class OnnxNetwork(DeFormer):
    """Use the reference FP32 STFT boundary with ONNX sessions for every learned layer."""

    def __init__(self, folder, device):
        nn.Module.__init__(self)
        self.cfg = DeFormerConfig(
            **json.loads((folder / "config.json").read_text(encoding="utf-8"))
        )
        self.dtype = torch.float16 if device == "cuda" else torch.float32
        self.device = torch.device(device)

        def load(name):
            return session(folder / (name + ".onnx"), device)

        self.encoder = load("encoder")
        self.blocks = [(load(f"time{i}"), load(f"freq{i}")) for i in range(self.cfg.n_demix_layers)]
        self.decoder = load("decoder")
        self.fusion = load("fusion")
        self.heads = [load(f"head{i}") for i in range(len(self.cfg.sources))]

    def axis(self, runtime, hidden, axis):
        # Fold independent rows into the batch, preserving the full 12-slot sequence.
        rows = hidden.transpose(0, axis) if axis == 1 else hidden.permute(2, 0, 1, 3)
        output = torch.empty(rows.shape, dtype=self.dtype, device=self.device)
        for start in range(0, len(rows), ROWS):
            part = rows[start : start + ROWS].contiguous().flatten(1, 2)
            run(
                runtime,
                [part],
                output[start : start + ROWS].flatten(1, 2),
                release=start + ROWS == len(rows),
            )
        return output.transpose(0, 1) if axis == 1 else output.permute(1, 2, 0, 3)

    def forward(self, mix):
        spec = self._stft(torch.nn.functional.pad(mix, (0, self.cfg.stft_padding())))
        spec = spec.to(self.dtype).contiguous()
        shape, deep_shape, _ = [node.shape for node in self.decoder.get_inputs()]
        shallow_shape = self.heads[0].get_inputs()[0].shape
        shallow, deep = spec.new_empty(shallow_shape), spec.new_empty(deep_shape)
        hidden = spec.new_empty((len(self.heads), *shape[1:]))
        run(self.encoder, [spec], hidden, shallow, deep, release=True)
        self.completed()
        for time, freq in self.blocks:
            hidden = self.axis(time, hidden, 1)
            hidden = self.axis(freq, hidden, 2)
            self.completed()
        decoded = torch.empty_like(shallow)
        fused = torch.empty_like(shallow)
        chunk = shallow[:, :, :FUSION_ROWS].contiguous()
        spectra = spec.new_empty((len(self.heads), *spec.shape[1:]))
        for i, head in enumerate(self.heads):
            slot = torch.tensor(i, dtype=torch.int64, device=self.device)
            run(
                self.decoder,
                [hidden[i : i + 1].contiguous(), deep, slot],
                decoded,
                release=i + 1 == len(self.heads),
            )
            for start in range(0, shallow.shape[2], FUSION_ROWS):
                rows = slice(start, start + FUSION_ROWS)
                inputs = [x[:, :, rows].contiguous() for x in (decoded, shallow)]
                run(self.fusion, inputs, chunk)
                fused[:, :, rows] = chunk
            run(head, [fused], spectra[i : i + 1], release=True)
            self.completed()
        return self._istft(spectra, 1)[..., : self.cfg.segment_samples]


class OnnxSeparator(Separator):
    def __init__(self, device, progress):
        folder = model_folder(device, progress)
        if device == "cuda":
            torch.cuda.empty_cache()
        progress(9, "Loading ONNX sessions")
        super().__init__(OnnxNetwork(folder, device))
        self.progress = progress

    @property
    def device(self):
        return self.model.device

    def separate_tensor(self, wav):
        windows = len(self._window_starts(max(wav.shape[-1], self.cfg.segment_samples)))
        steps = 1 + len(self.model.blocks) + len(self.model.heads)
        done = 0

        def completed():
            nonlocal done
            done += 1
            self.progress(
                10 + 80 * done // (steps * windows),
                f"Separating section {(done - 1) // steps + 1} of {windows}",
            )

        self.model.completed = completed
        try:
            return super().separate_tensor(wav)
        finally:
            del self.model.completed
