"""Geolocation as a Windows app: its own window, icon and taskbar entry."""
import ctypes
import sys
import threading
from pathlib import Path

import app

ROOT = Path(__file__).resolve().parent
ICON = ROOT / "web" / "icon.ico"
TITLE = "Geolocation"
PORT = 8710
# Windows groups windows and shortcuts by this name. Without it, the taskbar would show "Python".
APP_ID = "TheGreatWave21.Geolocation"


def make_shortcut():
    """Create the Start menu entry and give it the same app name as the window."""
    import pythoncom
    from win32com.propsys import propsys, pscon
    from win32com.shell import shell, shellcon

    folder = Path(shell.SHGetFolderPath(0, shellcon.CSIDL_PROGRAMS, None, 0))
    link = pythoncom.CoCreateInstance(shell.CLSID_ShellLink, None, pythoncom.CLSCTX_INPROC_SERVER, shell.IID_IShellLink)
    link.SetPath(str(ROOT / ".venv" / "Scripts" / "pythonw.exe"))  # pythonw: no black console window
    link.SetArguments(f'"{ROOT / "desktop.py"}"')
    link.SetWorkingDirectory(str(ROOT))
    link.SetIconLocation(str(ICON), 0)
    link.SetDescription("Find out where a photo was taken")
    store = link.QueryInterface(propsys.IID_IPropertyStore)
    store.SetValue(pscon.PKEY_AppUserModel_ID, propsys.PROPVARIANTType(APP_ID))
    store.Commit()
    target = folder / f"{TITLE}.lnk"
    link.QueryInterface(pythoncom.IID_IPersistFile).Save(str(target), 0)
    print("Shortcut:", target)


def already_running():
    """Claim a name that only one program can own. Windows frees it when the app ends."""
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateMutexW(None, False, APP_ID)
    return ctypes.get_last_error() == 183  # 183 = the name exists already


def show_running_window():
    """Bring the open app to the front.

    The title alone is not enough: an Explorer window of this folder is called "Geolocation" too.
    """
    user32 = ctypes.windll.user32
    window, kind = 0, ctypes.create_unicode_buffer(100)
    while window := user32.FindWindowExW(0, window, None, TITLE):
        user32.GetClassNameW(window, kind, 100)
        if kind.value.startswith("WindowsForms"):  # the kind of window pywebview opens
            if user32.IsIconic(window):  # minimised
                user32.ShowWindow(window, 9)  # 9 = restore
            user32.SetForegroundWindow(window)
            return


class StreetView:
    """Opens Google Street View in a second window. The page calls `street_view` when the user asks for it."""

    # pywebview offers every public name of this class to the page, so the rest starts with "_".
    def __init__(self):
        self._window = None

    def street_view(self, url):
        import webview

        if not str(url).startswith("https://www.google.com/maps/@?api=1&map_action=pano&"):
            return False
        if self._window:
            self._window.load_url(url)
            self._window.restore()
        else:
            screen = webview.screens[0]
            self._window = webview.create_window("Street View", url, width=screen.width // 2, height=screen.height - 80,
                                                 x=screen.width // 2, y=20)
            self._window.events.closed += self._forget
        return True

    def _forget(self):
        self._window = None

    def _close(self):
        if self._window:
            self._window.destroy()


def main():
    if "--make-shortcut" in sys.argv:
        return make_shortcut()
    ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_ID)
    if already_running():
        return show_running_window()
    import webview

    try:
        server = app.make_server(PORT)
    except OSError:  # the port is busy, for example because app.py runs in a terminal
        server = app.make_server(0)
    app.AI.start()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    street = StreetView()
    window = webview.create_window(TITLE, f"http://127.0.0.1:{server.server_address[1]}/", width=1500, height=950,
                          min_size=(900, 640), maximized=True, background_color="#000000", js_api=street)
    window.events.closed += street._close  # the app ends only when no window is left
    webview.start(icon=str(ICON))
    server.shutdown()
    return None


if __name__ == "__main__":
    main()
