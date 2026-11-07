"""Download and verify a faster-whisper model with pause/resume support.

The regular faster-whisper call downloads through Hugging Face. Newer
huggingface_hub versions use process-unique temporary files and Xet storage, so
pausing by killing the process throws the partial data away. This helper keeps
the download process alive while a pause flag exists and resumes the same HTTP
stream, while also recovering partial files left by an earlier run.
"""

from __future__ import annotations

import argparse
import hashlib
import http.client
import os
import re
import socket
import sys
import time
import urllib.error
import urllib.request

CHUNK_SIZE = 1024 * 1024
REPORT_EVERY = 32 * 1024 * 1024
HEX64 = re.compile(r"^[0-9a-f]{64}$")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("model")
    parser.add_argument("--pause-file", default=os.environ.get("UCS_WHISPER_PAUSE_FILE", ""))
    args = parser.parse_args()

    # Xet downloads can hang on some Windows setups and do not expose a stable
    # partial file. The standard HTTP path supports range requests and resume.
    os.environ["HF_HUB_DISABLE_XET"] = "1"
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")

    pause_file = args.pause_file or None
    paused = False
    last_report = [0]

    def wait_if_paused() -> None:
        nonlocal paused
        if not pause_file:
            return
        while os.path.exists(pause_file):
            if not paused:
                print("Download paused. Waiting to resume...", flush=True)
                paused = True
            time.sleep(0.5)
        if paused:
            print("Resuming download...", flush=True)
            paused = False

    def report(position: int, filename: str) -> None:
        if position - last_report[0] >= REPORT_EVERY:
            last_report[0] = position
            print(f"Downloading {filename}: {position // (1024 * 1024)} MB", flush=True)

    def blob_hash_for(path: str) -> str | None:
        prefix = os.path.basename(path).split(".", 1)[0].lower()
        return prefix if HEX64.match(prefix) else None

    def remove_stale_partials(directory: str, blob_hash: str, keep: str) -> None:
        try:
            names = os.listdir(directory)
        except OSError:
            return
        for name in names:
            if name == keep:
                continue
            if name.startswith(blob_hash + ".") and name.endswith(".incomplete"):
                try:
                    os.remove(os.path.join(directory, name))
                except OSError:
                    pass

    def seed_from_previous_download(temp_file, expected_size: int | None) -> int:
        path = temp_file.name
        if temp_file.tell() != 0:
            return temp_file.tell()
        blob_hash = blob_hash_for(path)
        if not blob_hash:
            return 0
        directory = os.path.dirname(path)
        base = os.path.basename(path)
        candidates: list[tuple[int, str]] = []
        try:
            for name in os.listdir(directory):
                if name == base or not name.startswith(blob_hash + ".") or not name.endswith(".incomplete"):
                    continue
                candidate = os.path.join(directory, name)
                try:
                    size = os.path.getsize(candidate)
                except OSError:
                    continue
                if size > 0 and (expected_size is None or size <= expected_size):
                    candidates.append((size, candidate))
        except OSError:
            return 0

        if not candidates:
            remove_stale_partials(directory, blob_hash, base)
            return 0

        size, source = max(candidates)
        # Keep the best partial and drop smaller leftovers before copying, so an
        # interrupted seed does not leave two large partials on disk.
        for _, candidate in candidates:
            if candidate == source:
                continue
            try:
                os.remove(candidate)
            except OSError:
                pass
        print(f"Keeping {size // (1024 * 1024)} MB from the previous download...", flush=True)
        copied = 0
        try:
            with open(source, "rb") as handle:
                while copied < size:
                    wait_if_paused()
                    chunk = handle.read(min(8 * 1024 * 1024, size - copied))
                    if not chunk:
                        break
                    temp_file.write(chunk)
                    copied += len(chunk)
            temp_file.flush()
        except OSError:
            copied = 0

        if copied != size:
            try:
                temp_file.seek(0)
                temp_file.truncate()
                temp_file.flush()
            except OSError:
                pass
            return 0

        remove_stale_partials(directory, blob_hash, base)
        last_report[0] = copied
        return copied

    def verify(path: str, expected_size: int | None, blob_hash: str | None) -> bool:
        if expected_size is not None:
            try:
                if os.path.getsize(path) != expected_size:
                    return False
            except OSError:
                return False
        if not blob_hash:
            return True
        digest = hashlib.sha256()
        try:
            with open(path, "rb") as handle:
                for chunk in iter(lambda: handle.read(8 * 1024 * 1024), b""):
                    wait_if_paused()
                    digest.update(chunk)
        except OSError:
            return False
        return digest.hexdigest() == blob_hash

    def resumable_http_get(
        url,
        temp_file,
        *,
        resume_size=0,
        headers=None,
        expected_size=None,
        displayed_filename=None,
        tqdm_class=None,
        _nb_retries=5,
        _tqdm_bar=None,
    ):
        del tqdm_class, _nb_retries, _tqdm_bar
        filename = displayed_filename or os.path.basename(url.split("?", 1)[0]) or "model"
        wait_if_paused()
        if temp_file.tell() == 0 and resume_size == 0:
            seeded = seed_from_previous_download(temp_file, expected_size)
            if seeded:
                print(f"Resuming at {seeded // (1024 * 1024)} MB.", flush=True)
        elif resume_size > 0 and temp_file.tell() == 0:
            temp_file.seek(resume_size)

        retries_without_data = 0
        verifications = 0
        while True:
            # Download (or finish) the file, retrying transient network errors.
            while True:
                wait_if_paused()
                position = temp_file.tell()
                request_headers = {str(key): str(value) for key, value in (headers or {}).items()}
                request_headers.setdefault("User-Agent", "urdu-caption-studio")
                if position > 0:
                    request_headers["Range"] = f"bytes={position}-"
                got_data = False
                try:
                    request = urllib.request.Request(url, headers=request_headers)
                    with urllib.request.urlopen(request, timeout=120) as response:
                        status = getattr(response, "status", response.getcode())
                        if status == 416 and expected_size is not None and position >= expected_size:
                            break
                        if status not in (200, 206):
                            raise OSError(f"Unexpected HTTP status {status}")
                        if position > 0 and status == 200:
                            # The server ignored our Range request, so start over cleanly.
                            temp_file.seek(0)
                            temp_file.truncate()
                            temp_file.flush()
                            position = 0
                        while True:
                            wait_if_paused()
                            chunk = response.read(CHUNK_SIZE)
                            if not chunk:
                                break
                            temp_file.write(chunk)
                            temp_file.flush()
                            got_data = True
                            retries_without_data = 0
                            report(temp_file.tell(), filename)
                    break
                except urllib.error.HTTPError as exc:
                    if exc.code == 416 and expected_size is not None and position >= expected_size:
                        break
                    if got_data:
                        retries_without_data = 0
                        print(f"Download interrupted ({exc}). Resuming...", flush=True)
                        continue
                    retries_without_data += 1
                    if retries_without_data > 5:
                        raise
                    print(f"Download interrupted ({exc}). Retrying...", flush=True)
                    time.sleep(min(retries_without_data, 5))
                except (urllib.error.URLError, http.client.HTTPException, TimeoutError, socket.timeout, OSError) as exc:
                    if got_data:
                        retries_without_data = 0
                        print(f"Download interrupted ({exc}). Resuming...", flush=True)
                        continue
                    retries_without_data += 1
                    if retries_without_data > 5:
                        raise
                    print(f"Download interrupted ({exc}). Retrying...", flush=True)
                    time.sleep(min(retries_without_data, 5))

            temp_file.flush()
            position = temp_file.tell()
            if expected_size is not None and position != expected_size:
                raise OSError(f"Download ended at {position} of {expected_size} bytes")
            blob_hash = blob_hash_for(temp_file.name)
            if expected_size is not None and expected_size >= 64 * 1024 * 1024 and blob_hash:
                if not verify(temp_file.name, expected_size, blob_hash):
                    verifications += 1
                    if verifications > 1:
                        raise OSError("The downloaded model failed its integrity check.")
                    print("The downloaded file did not match its checksum. Downloading it again...", flush=True)
                    temp_file.seek(0)
                    temp_file.truncate()
                    temp_file.flush()
                    last_report[0] = 0
                    continue
            temp_file.seek(0, os.SEEK_END)
            return

    import huggingface_hub.file_download as file_download

    file_download.http_get = resumable_http_get

    from faster_whisper import WhisperModel

    WhisperModel(args.model, device="cpu", compute_type="int8")
    print("Model ready.", flush=True)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(130)
    except Exception as exc:
        print(f"Model setup failed: {exc}", file=sys.stderr, flush=True)
        raise SystemExit(1)
