"""Download and verify the MMS forced-alignment model.

Usage: python mms_align_setup.py <marker-file>

The model goes into $HF_HOME (the app points this at its own storage folder). The marker file is
written only after the model loads and a short test alignment runs, so a half-finished install is
never reported as ready.
"""
import os
import sys

MODEL_ID = os.environ.get("UCS_ALIGNER_MODEL", "MahmoudAshraf/mms-300m-1130-forced-aligner")


def main() -> None:
    marker = sys.argv[1] if len(sys.argv) > 1 else None

    import numpy as np
    import torch
    import uroman
    from huggingface_hub import snapshot_download
    from transformers import AutoModelForCTC, AutoTokenizer

    if os.path.isdir(MODEL_ID):
        print(f"Using the model folder {MODEL_ID}", flush=True)
    else:
        print("Downloading the MMS alignment model (about 1.2 GB)", flush=True)
        # The repository also holds a second copy of the weights (pytorch_model.bin); skip it.
        snapshot_download(MODEL_ID, allow_patterns=["*.json", "model.safetensors"])

    print("Checking the model", flush=True)
    model = AutoModelForCTC.from_pretrained(MODEL_ID).eval()
    AutoTokenizer.from_pretrained(MODEL_ID)
    uroman.Uroman().romanize_string("آپ کیسے ہیں", lcode="urd")
    with torch.inference_mode():
        out = model(torch.from_numpy(np.zeros((1, 16000), dtype=np.float32))).logits
    if out.shape[0] != 1:
        raise RuntimeError("The alignment model did not produce output.")

    if marker:
        os.makedirs(os.path.dirname(marker), exist_ok=True)
        with open(marker, "w", encoding="utf-8") as f:
            f.write(MODEL_ID)
    print("Model ready.", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # noqa: BLE001
        print(f"Aligner setup failed: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
