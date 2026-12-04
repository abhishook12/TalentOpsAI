import os
import sys
import re
import json
import hashlib
import threading
import subprocess
import logging
from difflib import SequenceMatcher
from typing import List, Dict, Any, Optional, Set
from dataclasses import dataclass, asdict

logger = logging.getLogger("scout.ocr_engine")

# Local spelling references for regional text already observed in the location line.
_INDIAN_METRO_STATES = {
    "bangalore": "Karnataka", "bengaluru": "Karnataka", "mysuru": "Karnataka",
    "mumbai": "Maharashtra", "pune": "Maharashtra", "chennai": "Tamil Nadu",
    "hyderabad": "Telangana", "kolkata": "West Bengal", "ahmedabad": "Gujarat",
}


def _corroborated_region(city, country, readings):
    state = _INDIAN_METRO_STATES.get(city.strip().casefold()) if country == "India" else None
    if not state:
        return None
    for reading in readings:
        text = reading.partition(",")[2].removesuffix(country).strip(" ,")
        # Windows OCR commonly joins the letters r+n into m.
        spelling = text.casefold().replace("4", "a")
        if len(spelling) >= 5 and any(SequenceMatcher(None, spelling, variant).ratio() >= .76
                                      for variant in (state.lower(), state.lower().replace("rn", "m"))):
            return state
    return None


@dataclass
class TextDiffResult:
    added_lines: List[str]
    removed_lines: List[str]
    overlap_count: int
    overlap_ratio: float
    is_scroll: bool
    has_meaningful_new_text: bool

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


class OcrEngine:
    def __init__(self, helper_path: Optional[str] = None):
        self.helper_path = helper_path or os.path.join(os.path.dirname(__file__), "ocr_helper.ps1")
        self._ocr_cache: Dict[str, List[str]] = {}
        self._last_lines: List[str] = []
        self._last_ocr_time: float = 0.0
        self.cooldown_sec: float = 0.2  # Reduced from 1.5s to 0.2s due to 15x faster daemon
        self._lock = threading.Lock()
        self._daemon_proc: Optional[subprocess.Popen] = None
        self._daemon_lock = threading.Lock()
        self._init_daemon()

    @staticmethod
    def _timed_readline(proc: subprocess.Popen, timeout_sec: float) -> Optional[str]:
        """Reads a single line from proc.stdout with a strict timeout to prevent hangs."""
        import queue
        q: queue.Queue[Optional[str]] = queue.Queue()

        def _reader():
            try:
                if proc.stdout:
                    line = proc.stdout.readline()
                    q.put(line)
                else:
                    q.put(None)
            except Exception:
                q.put(None)

        t = threading.Thread(target=_reader, daemon=True)
        t.start()
        try:
            return q.get(timeout=timeout_sec)
        except queue.Empty:
            return None

    def _init_daemon(self):
        """Starts persistent PowerShell OCR worker daemon with non-blocking timeout."""
        if not os.path.exists(self.helper_path):
            return

        try:
            cmd = [
                "powershell",
                "-WindowStyle", "Hidden",
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy", "Bypass",
                "-File", self.helper_path,
                "-Daemon",
            ]

            startupinfo = None
            creationflags = 0
            if sys.platform == "win32":
                creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
                startupinfo = subprocess.STARTUPINFO()
                startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
                startupinfo.wShowWindow = subprocess.SW_HIDE

            proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                startupinfo=startupinfo,
                creationflags=creationflags,
            )

            # Wait for ready signal with strict 2.0s non-blocking timeout
            ready_line = self._timed_readline(proc, timeout_sec=2.0)
            if ready_line and "DAEMON_READY" in ready_line:
                self._daemon_proc = proc
                logger.info("⚡ Persistent WinRT OCR Daemon initialized successfully (Ready in <25ms)")
            else:
                logger.warning("OCR daemon init timed out or unexpected greeting: %s (using single-shot)", ready_line)
                try:
                    proc.kill()
                except Exception:
                    pass
                self._daemon_proc = None
        except Exception as e:
            logger.warning("Failed to start persistent OCR daemon: %s (using single-shot)", e)
            self._daemon_proc = None

    def is_daemon_alive(self) -> bool:
        """Returns True if the persistent daemon subprocess is currently active."""
        with self._daemon_lock:
            return bool(self._daemon_proc and self._daemon_proc.poll() is None)

    def close(self):
        """Terminates persistent daemon on application shutdown."""
        with self._daemon_lock:
            if self._daemon_proc:
                try:
                    if self._daemon_proc.stdin:
                        self._daemon_proc.stdin.write("QUIT\n")
                        self._daemon_proc.stdin.flush()
                    self._daemon_proc.terminate()
                    self._daemon_proc.wait(timeout=1.0)
                except Exception:
                    try:
                        self._daemon_proc.kill()
                    except Exception:
                        pass
                self._daemon_proc = None

    def _file_hash(self, path: str) -> str:
        """Computes quick SHA256 of file header/stat to avoid re-OCR identical screenshots."""
        try:
            with open(path, "rb") as source:
                return hashlib.sha256(source.read()).hexdigest()
        except Exception:
            return path

    def _run_single_shot(self, image_path: str) -> List[str]:
        """Fallback single-shot execution if daemon is unavailable."""
        cmd = [
            "powershell",
            "-WindowStyle", "Hidden",
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy", "Bypass",
            "-File", self.helper_path,
            "-ImagePath", image_path,
        ]

        startupinfo = None
        creationflags = 0
        if sys.platform == "win32":
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            startupinfo.wShowWindow = subprocess.SW_HIDE

        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=8.0,
            startupinfo=startupinfo,
            creationflags=creationflags,
        )
        return self._parse_ocr_json(result.stdout)

    def _parse_ocr_json(self, stdout: str) -> List[str]:
        stdout = stdout.strip()
        if stdout.startswith("{") and stdout.endswith("}"):
            clean_stdout = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", stdout)
            data = json.loads(clean_stdout, strict=False)
            raw_lines = data.get("lines", [])
            self._layout = (raw_lines, data.get("positions", []), data.get("width", 0))
            return [
                re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", l).strip()
                for l in raw_lines
                if l and len(re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", l).strip()) > 1
            ]
        return []

    def _preprocess_for_ocr(self, image_path: str) -> str:
        """
        Preprocesses image for better OCR accuracy:
        1. 2x LANCZOS upscale (5-7px letters → 10-14px — dramatically better recognition)
        2. Grayscale conversion (eliminates ClearType RGB subpixel fringing)
        3. Adaptive thresholding (clean binary black/white text edges)
        Returns path to preprocessed temp image, or original path if preprocessing fails.
        """
        try:
            from PIL import Image, ImageFilter, ImageOps
            with Image.open(image_path) as source:
                img = source.convert("RGB")

            # Skip preprocessing if image is already large (e.g. pre-upscaled crop)
            if img.width >= 3000 and img.height >= 2000:
                return image_path

            # 2x LANCZOS upscale for sharper glyph edges
            new_w = img.width * 2
            new_h = img.height * 2
            img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

            # Convert to grayscale to eliminate ClearType RGB subpixel colors
            img = img.convert("L")

            # Contrast-stretch: normalize pixel range to full 0-255
            img = ImageOps.autocontrast(img, cutoff=0.5)

            # Sharpen to restore edge crispness after upscale
            img = img.filter(ImageFilter.SHARPEN)

            # Save preprocessed image alongside original
            prep_path = image_path.rsplit(".", 1)[0] + "_prep.png"
            img.save(prep_path, format="PNG")
            return prep_path

        except Exception as e:
            logger.debug("Image preprocessing failed: %s (using raw image)", e)
            return image_path

    def _profile_detail(self, image_path, name):
        """Read the text block surrounding the named heading at higher resolution."""
        import tempfile
        from PIL import Image, ImageOps
        lines, positions, width = self._layout
        if not width or not name:
            return []
        with Image.open(image_path) as frame:
            scale = frame.width / width
            for line, (px, py, ph) in zip(lines, positions):
                if not re.fullmatch(re.escape(name) + r"(?:\s*[@✓✔·•].*)?", line.strip(), re.I):
                    continue
                x, y, h = round(px * scale), round(py * scale), max(8, round(ph * scale))
                if y < frame.height * .14 or x < 6 or y < 5:
                    continue
                # Find the gutter separating the profile from the sidebar.
                bg = frame.getpixel((x - 4, y))
                right = x
                gap = 0
                for col in range(x, frame.width):
                    if any(frame.getpixel((col, row)) == bg for row in
                           range(max(0, y-h), min(frame.height, y+4*h), 3)):
                        right, gap = col + 1, 0
                    else:
                        gap += 1
                        if gap >= 12:
                            break
                if right - x < frame.width * .25:
                    continue
                crop = frame.crop((x-4, y-6, right, min(frame.height, y+11*h))).convert("L")
                if crop.resize((1,1), Image.Resampling.BOX).getpixel((0,0)) < 110:
                    crop = ImageOps.invert(crop)
                factor = min(4, 4000 / crop.width)
                with tempfile.TemporaryDirectory() as directory:
                    target = os.path.join(directory, "detail.png")
                    crop.resize((round(crop.width*factor), round(crop.height*factor)), Image.Resampling.LANCZOS).save(target)
                    return self._run_single_shot(target)
        return []

    def extract_text_from_image(self, image_path: str, profile_name: str = "") -> List[str]:
        """
        Runs Windows Media OCR on the given image file path completely silently.
        Uses persistent high-speed WinRT daemon (<25ms) with single-shot fallback.
        Applies image preprocessing (2x upscale + grayscale + contrast) for accuracy.
        Guaranteed ZERO console window popups via CREATE_NO_WINDOW and SW_HIDE.
        """
        if not os.path.exists(image_path):
            return []

        cache_key = (self._file_hash(image_path), profile_name)
        if cache_key in self._ocr_cache:
            return list(self._ocr_cache[cache_key])

        import time
        self._lock.acquire()

        prep_path = None
        try:
            if cache_key in self._ocr_cache:
                return list(self._ocr_cache[cache_key])
            self._last_ocr_time = time.time()
            clean_lines = []
            self._layout = ([], [], 0)

            # Preprocess image for better OCR accuracy
            prep_path = self._preprocess_for_ocr(image_path)
            ocr_input_path = prep_path if prep_path != image_path else image_path

            # Fast path: Persistent daemon IPC with strict timeout
            with self._daemon_lock:
                if self._daemon_proc and self._daemon_proc.poll() is None:
                    try:
                        if self._daemon_proc.stdin:
                            self._daemon_proc.stdin.write(ocr_input_path + "\n")
                            self._daemon_proc.stdin.flush()
                        response_line = self._timed_readline(self._daemon_proc, timeout_sec=3.0)
                        if response_line:
                            clean_lines = self._parse_ocr_json(response_line)
                        else:
                            logger.warning("OCR daemon timed out (>3.0s) on %s; resetting daemon", image_path)
                            try:
                                self._daemon_proc.kill()
                            except Exception:
                                pass
                            self._daemon_proc = None
                    except Exception as de:
                        logger.debug("Daemon IPC read error: %s (falling back)", de)
                        clean_lines = []

            # Fallback path if daemon returned empty or was down
            if not clean_lines:
                clean_lines = self._run_single_shot(ocr_input_path)
                # Auto-restart daemon if it exited
                if not self._daemon_proc or self._daemon_proc.poll() is not None:
                    self._init_daemon()

            if clean_lines:
                if profile_name:
                    try:
                        detail = self._profile_detail(image_path, profile_name)
                        if any(re.match(re.escape(profile_name) + r"(?:\s|$)", line, re.I) for line in detail):
                            original_places = [line for line in clean_lines if "contact info" in line.casefold()]
                            if len(original_places) == 1:
                                original = original_places[0]
                                for i, line in enumerate(detail):
                                    if "contact info" not in line.casefold() or line == original:
                                        continue
                                    if original.count(",") > line.count(","):
                                        detail[i] = original
                                    else:
                                        first = re.split(r"\s+contact info", original, flags=re.I)[0].strip()
                                        second = re.split(r"\s+contact info", line, flags=re.I)[0].strip()
                                        city = first.partition(",")[0]
                                        country = first.rsplit(" ", 1)[-1]
                                        if city == second.partition(",")[0] and country in {"India", "Ireland", "Canada", "Australia"} and second.endswith(" " + country):
                                            region = _corroborated_region(city, country, (first, second))
                                            place = ", ".join(filter(None, (city, region, country)))
                                            detail[i] = f"{place}   Contact info"
                            # Retain the original pass for independent spelling corroboration.
                            clean_lines = detail + clean_lines
                    except (OSError, ValueError, subprocess.SubprocessError) as err:
                        logger.debug("Profile detail read unavailable: %s", err)
                self._ocr_cache[cache_key] = clean_lines
                self._last_lines = clean_lines
                if len(self._ocr_cache) > 40:
                    oldest_key = next(iter(self._ocr_cache))
                    del self._ocr_cache[oldest_key]
                return clean_lines

        except Exception as e:
            logger.debug("Windows OCR exception: %s", e)
        finally:
            self._lock.release()
            # Clean up preprocessed temp file
            if prep_path and prep_path != image_path:
                try:
                    os.remove(prep_path)
                except Exception:
                    pass

        return []

    def compute_text_diff(self, previous_lines: List[str], current_lines: List[str]) -> TextDiffResult:
        """
        Compares two sets of OCR text lines to detect new information, overlap,
        and scroll continuation events.
        """
        if not previous_lines:
            return TextDiffResult(
                added_lines=list(current_lines),
                removed_lines=[],
                overlap_count=0,
                overlap_ratio=0.0,
                is_scroll=False,
                has_meaningful_new_text=bool(current_lines),
            )

        prev_set: Set[str] = set(previous_lines)
        curr_set: Set[str] = set(current_lines)

        added = [line for line in current_lines if line not in prev_set]
        removed = [line for line in previous_lines if line not in curr_set]
        overlap = [line for line in current_lines if line in prev_set]

        total_unique = len(prev_set | curr_set)
        overlap_ratio = len(overlap) / max(total_unique, 1)

        # A scroll is characterized by moderate-to-high overlap (e.g. >= 30%) with newly added lines
        is_scroll = bool(overlap_ratio >= 0.25 and len(added) > 0 and len(removed) > 0)
        has_meaningful_new_text = len(added) > 0

        return TextDiffResult(
            added_lines=added,
            removed_lines=removed,
            overlap_count=len(overlap),
            overlap_ratio=overlap_ratio,
            is_scroll=is_scroll,
            has_meaningful_new_text=has_meaningful_new_text,
        )
