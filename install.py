"""Install the app: a private Python environment in .venv and a Start menu shortcut.

    python install.py            full app with the location AI (several GB)
    python install.py --no-ai    without the AI; questions, search and fitting still work
"""
import argparse
import shutil
import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENV = ROOT / ".venv"
PYTHON = ENV / "Scripts" / "python.exe"
NVIDIA_PACKAGES = "https://download.pytorch.org/whl/cu128"


def run(*command):
    subprocess.run([str(PYTHON), *command], check=True)


def main():
    parser = argparse.ArgumentParser(description="Install the Geolocation app")
    parser.add_argument("--no-ai", action="store_true", help="skip the location AI")
    options = parser.parse_args()
    if sys.platform != "win32":
        sys.exit("The app window and shortcut are for Windows. Elsewhere, use: python app.py")
    if not PYTHON.exists():
        print("Creating .venv ...", flush=True)
        venv.create(ENV, with_pip=True)
    print("Installing the app window ...", flush=True)
    run("-m", "pip", "install", "-q", "-r", str(ROOT / "requirements.txt"))
    if not options.no_ai:
        print("Installing the location AI. This can take several minutes ...", flush=True)
        if shutil.which("nvidia-smi"):  # the graphics card version is much faster
            run("-m", "pip", "install", "-q", "torch", "torchvision", "--index-url", NVIDIA_PACKAGES)
        run("-m", "pip", "install", "-q", "-r", str(ROOT / "requirements-ai.txt"))
        print("Loading the AI once, so that it works offline later ...", flush=True)
        run(str(ROOT / "ai.py"))
    run(str(ROOT / "desktop.py"), "--make-shortcut")
    print("Done. Open 'Geolocation' from the Start menu.")
    print("To keep it on the taskbar: right-click its icon while it runs and choose 'Pin to taskbar'.")


if __name__ == "__main__":
    main()
