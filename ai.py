"""The location AI (GeoCLIP). Optional: the app also works when it is not installed.

GeoCLIP compares a photo with 100,000 known positions and gives every position a probability.
It runs in a process of its own. Loading it keeps Python busy for several seconds, and in the
same process that would freeze the app window.
"""
import base64
import importlib.util
import io
import math
import multiprocessing
import os
import threading

KEEP = 20_000  # positions sent to the app; the rest are too unlikely to matter


def load_model():
    """Return two functions: one guesses where a photo was taken, one compares it with street pictures."""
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
    return guess, make_compare(model.image_encoder.CLIP.vision_model, device)


def cut_views(image, is_round, device, size=224):
    """Square views of a picture, as (degrees to the right of its middle, pixels). A round picture gives eight."""
    import numpy
    import torch
    from torch.nn.functional import grid_sample, interpolate

    pixels = torch.from_numpy(numpy.asarray(image).copy()).to(device).permute(2, 0, 1).float()[None] / 255
    if is_round:  # bend the round picture back into flat views, 90 degrees wide
        line = torch.linspace(-1, 1, size, device=device)
        down, right = torch.meshgrid(line, line, indexing="ij")
        height = torch.atan2(0.15 - down, torch.sqrt(1 + right * right)) / (math.pi / 2)
        views = []
        for turn in range(0, 360, 45):
            across = (torch.atan(right) / math.pi + turn / 180 + 1) % 2 - 1
            views.append((turn, grid_sample(pixels, torch.stack([across, -height], -1)[None], align_corners=False, padding_mode="border")[0]))
        return views
    h, w = pixels.shape[2:]
    side = min(h, w)
    starts = [(w - side) // 2] if w <= side * 1.15 else [0, (w - side) // 2, w - side]
    top = (h - side) // 2
    return [(0, interpolate(pixels[:, :, top:top + side, x:x + side], (size, size), mode="bilinear", antialias=True)[0]) for x in starts]


def make_compare(vision, device):
    """Return compare(photo, [(facts, picture bytes), ...]) -> the most similar street pictures.

    The AI describes each of the 256 small squares of a view with a list of numbers. Two squares belong together
    when each is the other's best partner. The more pairs there are and the more alike they look, the higher the score.
    """
    import torch
    from PIL import Image, ImageOps

    mean = torch.tensor([0.4815, 0.4578, 0.4082], device=device).view(3, 1, 1)
    spread = torch.tensor([0.2686, 0.2613, 0.2758], device=device).view(3, 1, 1)
    squares = torch.arange(256, device=device)

    def read(data):
        image = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
        image.thumbnail((2048, 2048))
        return image

    def describe(views):
        with torch.autocast(device, dtype=torch.float16, enabled=device == "cuda"):
            seen = vision(pixel_values=torch.stack([(pixels - mean) / spread for _, pixels in views])).last_hidden_state[:, 1:]
        return torch.nn.functional.normalize(seen.float(), dim=2)

    def alike(mine, theirs):
        """Scores with one row per view of the photo and one column per view of the street picture."""
        rows = []
        for one in mine:
            table = torch.einsum("ad,nbd->nab", one, theirs)
            partner, back = table.argmax(2), table.argmax(1)
            both = back.gather(1, partner) == squares
            rows.append((both * (table.amax(2) - 0.5).clamp(min=0)).sum(1))
        return torch.stack(rows)

    @torch.no_grad()
    def compare(photo, pictures):
        mine = describe(cut_views(read(photo), False, device))
        found = []
        for facts, data in pictures:
            try:
                image = read(data)
            except (OSError, ValueError, Image.DecompressionBombError):
                continue
            views = cut_views(image, facts["round"], device)
            scores = alike(mine, describe(views)).amax(0)
            best = int(scores.argmax())
            turn = views[best][0]
            heading = None if facts["heading"] is None else (float(facts["heading"]) + turn) % 360
            found.append((float(scores[best]), {**facts, "heading": heading}, image, best))
        found.sort(key=lambda item: item[0], reverse=True)
        return [{**facts, "score": round(score, 1), "view": preview(cut_views(image, facts["round"], device, 480)[best][1])}
                for score, facts, image, best in found[:40]]

    return compare


def preview(pixels):
    """The compared view as a small JPEG, written as text for the page."""
    from PIL import Image

    out = io.BytesIO()
    Image.fromarray((pixels.clamp(0, 1) * 255).byte().permute(1, 2, 0).cpu().numpy()).save(out, "JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()


def work(pipe):
    """The AI process: load once, then answer photos until the app closes."""
    try:
        guess, compare = load_model()
    except Exception as error:
        pipe.send(("failed", f"{type(error).__name__}: {error}"))
        return
    pipe.send(("ready", ""))
    while True:
        try:
            task, *what = pipe.recv()
        except EOFError:
            return
        try:
            pipe.send(("ok", (compare if task == "compare" else guess)(*what)))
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
        return self._ask("guess", photo)

    def compare(self, photo, pictures):
        """Return the street pictures that look most like the photo, best first. `pictures` holds (facts, bytes)."""
        return self._ask("compare", photo, pictures)

    def _ask(self, *task):
        if self.wait() != "ready":
            raise RuntimeError(self.problem or "The location AI is not installed.")
        with self._turn:
            try:
                self._pipe.send(task)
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
