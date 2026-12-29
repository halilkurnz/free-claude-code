"""Run the unmodified ACE-Step API server, loading weights with less RAM.

- main model: straight to the GPU instead of RAM first
- text encoder: bfloat16, kept and run on the CPU, which leaves 1.2 GB more GPU memory for the song
- reference audio: encoded in 6-second pieces instead of 15
"""
import os, runpy, sys

ROOT = os.environ["TREND_ACE_ROOT"]


def follow_parent(pid):
    """Close with Trend Avci, even if it crashes, so the engine never keeps the memory."""
    import ctypes
    import threading
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype = ctypes.c_void_p
    k.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    handle = k.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
    if not handle:
        os._exit(1)

    def wait():
        k.WaitForSingleObject(handle, 0xFFFFFFFF)
        os._exit(0)

    threading.Thread(target=wait, daemon=True).start()


if os.name == "nt" and os.environ.get("TREND_PID", "").isdigit():
    follow_parent(int(os.environ["TREND_PID"]))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "acestep"))
import torch
from transformers import AutoModel

import json
import transformers.modeling_utils as mu

DT = {"BF16": torch.bfloat16, "F16": torch.float16, "F32": torch.float32, "F64": torch.float64,
      "I64": torch.int64, "I32": torch.int32, "I8": torch.int8, "U8": torch.uint8, "BOOL": torch.bool}


class _Slice:
    def __init__(self, owner, name):
        self.o, self.n, self.i = owner, name, owner.h[name]

    def get_dtype(self):
        return self.i["dtype"]

    def get_shape(self):
        return self.i["shape"]

    def __getitem__(self, idx):
        t = self.o.get_tensor(self.n)
        return t if idx is Ellipsis else t[idx]


class StreamOpen:
    """safe_open replacement: plain reads, one tensor at a time, no whole-file mapping."""

    def __init__(self, path, framework="pt", device="cpu"):
        self.f = open(path, "rb")
        n = int.from_bytes(self.f.read(8), "little")
        self.h = json.loads(self.f.read(n))
        self.base = 8 + n
        self.meta = self.h.pop("__metadata__", None)
        self.dev = device

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.f.close()

    def metadata(self):
        return self.meta

    def keys(self):
        return list(self.h)

    def get_slice(self, name):
        return _Slice(self, name)

    def get_tensor(self, name):
        i = self.h[name]
        a, b = i["data_offsets"]
        if a == b:
            return torch.empty(i["shape"], dtype=DT[i["dtype"]], device=self.dev)
        buf = bytearray(b - a)
        self.f.seek(self.base + a)
        if self.f.readinto(buf) != b - a:
            raise OSError("short read: " + name)
        return torch.frombuffer(buf, dtype=DT[i["dtype"]]).reshape(i["shape"]).to(self.dev)


mu.safe_open = StreamOpen

_orig = AutoModel.from_pretrained.__func__


def from_pretrained(cls, path, *args, **kw):
    name = os.path.basename(str(path))
    if name.startswith("acestep-v15"):
        kw["device_map"] = {"": 0}
    elif name.startswith("Qwen3-Embedding"):
        kw["torch_dtype"] = torch.bfloat16
    print(f"[lowmem] {name}: {kw}", flush=True)
    model = _orig(cls, path, *args, **kw)
    if name.startswith("Qwen3-Embedding"):
        model.to = lambda *a, **k: model  # the server would move it to the GPU
    return model


AutoModel.from_pretrained = classmethod(from_pretrained)

from acestep.core.generation.handler.conditioning_embed import ConditioningEmbedMixin
from acestep.core.generation.handler.vae_encode import VaeEncodeMixin


def infer_text_embeddings(self, ids):
    with torch.inference_mode():
        out = self.text_encoder(input_ids=ids.cpu()).last_hidden_state
        return out.to(self.device).to(self.dtype)


def infer_lyric_embeddings(self, ids):
    with torch.inference_mode():
        return self.text_encoder.embed_tokens(ids.cpu()).to(self.device).to(self.dtype)


_encode = VaeEncodeMixin.tiled_encode


def tiled_encode(self, audio, chunk_size=None, overlap=None, offload_latent_to_cpu=True):
    if chunk_size is None and overlap is None:
        chunk_size, overlap = 48000 * 6, 48000
    return _encode(self, audio, chunk_size, overlap, offload_latent_to_cpu)


ConditioningEmbedMixin.infer_text_embeddings = infer_text_embeddings
ConditioningEmbedMixin.infer_lyric_embeddings = infer_lyric_embeddings
VaeEncodeMixin.tiled_encode = tiled_encode
script = os.path.join(ROOT, "acestep", "api_server.py")
sys.argv = [script, "--host", "127.0.0.1", "--port", "8001"]
runpy.run_path(script, run_name="__main__")
