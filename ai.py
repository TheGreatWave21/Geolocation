"""The location AI (GeoCLIP). Optional: the app also works when it is not installed.

GeoCLIP compares a photo with 100,000 known positions and gives every position a probability.
It runs in a process of its own. Loading it keeps Python busy for several seconds, and in the
same process that would freeze the app window.
"""
import importlib.util
import io
import multiprocessing
import os
import threading

KEEP = 20_000  # positions sent to the app; the rest are too unlikely to matter


def load_model():
    """Return a function that turns photo bytes into [[lat, lon, probability], ...]."""
    os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
    import torch
    from geoclip import GeoCLIP
    from huggingface_hub import snapshot_download
    from PIL import Image
    from transformers.utils import logging

    logging.disable_progress_bar()
    try:  # use the saved model without asking the internet
        backbone = snapshot_download("openai/clip-vit-large-patch14", local_files_only=True)
    except Exception:
        backbone = None  # not saved yet: download it
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = GeoCLIP(clip_path=backbone).to(device).eval()
    normal = torch.nn.functional.normalize
    with torch.no_grad():  # the positions never change, so describe them only once
        positions = model.gps_gallery.to(device)
        described = torch.cat([normal(model.location_encoder(part), dim=1) for part in positions.split(10_000)])

    def guess(photo):
        image = Image.open(io.BytesIO(photo)).convert("RGB")
        with torch.no_grad():
            pixels = model.image_encoder.preprocess_image(image).to(device)
            chance = (model.logit_scale.exp() * normal(model.image_encoder(pixels), dim=1) @ described.T).softmax(dim=1)[0]
            best = chance.topk(KEEP)
        return [[round(lat, 4), round(lon, 4), p]
                for (lat, lon), p in zip(positions[best.indices].cpu().tolist(), best.values.cpu().tolist())]

    blank = io.BytesIO()
    Image.new("RGB", (64, 64)).save(blank, "JPEG")
    guess(blank.getvalue())  # the first use is slow, so do it now and not with the user's photo
    return guess


def work(pipe):
    """The AI process: load once, then answer photos until the app closes."""
    try:
        guess = load_model()
    except Exception as error:
        pipe.send(("failed", f"{type(error).__name__}: {error}"))
        return
    pipe.send(("ready", ""))
    while True:
        try:
            photo = pipe.recv()
        except EOFError:
            return
        try:
            pipe.send(("ok", guess(photo)))
        except OSError:
            pipe.send(("unreadable", None))
        except Exception as error:
            pipe.send(("error", f"{type(error).__name__}: {error}"))


class LocationAI:
    def __init__(self):
        self.state = "off"  # off, loading, ready or failed
        self.problem = ""
        self._loaded = threading.Event()
        self._turn = threading.Lock()  # one photo at a time

    def start(self):
        if importlib.util.find_spec("geoclip") is None:
            self._loaded.set()
            return
        self.state = "loading"
        context = multiprocessing.get_context("spawn")
        self._pipe, other_end = context.Pipe()
        context.Process(target=work, args=(other_end,), daemon=True).start()
        other_end.close()  # so that we notice when the AI process stops
        threading.Thread(target=self._wait, daemon=True).start()

    def _wait(self):
        try:
            self.state, self.problem = self._pipe.recv()
        except (EOFError, OSError):
            self.state, self.problem = "failed", "The AI process stopped while loading."
        self._loaded.set()

    def wait(self):
        self._loaded.wait()
        return self.state

    def guess(self, photo):
        """Return [[lat, lon, probability], ...], most likely first."""
        if self.wait() != "ready":
            raise RuntimeError(self.problem or "The location AI is not installed.")
        with self._turn:
            try:
                self._pipe.send(photo)
                kind, result = self._pipe.recv()
            except (EOFError, OSError) as error:
                self.state, self.problem = "failed", "The AI process stopped. Restart the app."
                raise RuntimeError(self.problem) from error
        if kind == "unreadable":
            raise ValueError("The AI cannot read this photo.")
        if kind == "error":
            raise RuntimeError(result)
        return result


if __name__ == "__main__":
    ai = LocationAI()
    ai.start()
    print("Location AI:", ai.wait(), ai.problem)
    raise SystemExit(ai.state != "ready")
