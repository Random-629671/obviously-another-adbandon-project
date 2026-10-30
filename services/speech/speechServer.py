import os
import sys
import argparse
import threading
import torch
import wave
import tempfile
from fastapi import FastAPI, HTTPException, Header, Depends
from pydantic import BaseModel
import uvicorn

app = FastAPI(title="Companion Bot Speech Daemon")

AUTH_TOKEN = os.environ.get("INTERNAL_AUTH_TOKEN", "")

stt_lock = threading.RLock()
stt_model_instance = None
stt_model_path_cached = None

tts_lock = threading.RLock()
tts_model_instance = None
tts_model_path_cached = None

def verify_token(authorization: str = Header(None), x_auth_token: str = Header(None)):
    if not AUTH_TOKEN:
        return True
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
        if token == AUTH_TOKEN:
            return True
    if x_auth_token == AUTH_TOKEN:
        return True
    raise HTTPException(status_code=401, detail="Unauthorized: Invalid or missing token")

class TranscribeRequest(BaseModel):
    file_path: str
    model_dir: str

class SynthesizeRequest(BaseModel):
    text: str
    tone: str
    output_path: str
    model_type: str = "piper"
    model_dir: str

def load_stt_model(model_dir: str):
    global stt_model_instance, stt_model_path_cached
    with stt_lock:
        if stt_model_instance is None or stt_model_path_cached != model_dir:
            if not os.path.exists(model_dir):
                raise FileNotFoundError(f"STT model directory not found: {model_dir}")
            
            from faster_whisper import WhisperModel

            device = "cuda" if torch.cuda.is_available() else "cpu"
            compute_type = "float16" if device == "cuda" else "int8"
            print(f"[SPEECH SERVER] Loading WhisperModel from {model_dir} on device {device} ({compute_type})...")
            stt_model_instance = WhisperModel(model_dir, device=device, compute_type=compute_type)
            stt_model_path_cached = model_dir
        return stt_model_instance

def load_tts_model(model_path: str):
    global tts_model_instance, tts_model_path_cached
    with tts_lock:
        if tts_model_instance is None or tts_model_path_cached != model_path:
            if not os.path.exists(model_path):
                raise FileNotFoundError(f"TTS model file not found: {model_path}")
            
            from piper import PiperVoice

            use_cuda = torch.cuda.is_available()
            print(f"[SPEECH SERVER] Loading PiperVoice from {model_path} (use_cuda={use_cuda})...")
            tts_model_instance = PiperVoice.load(model_path=model_path, use_cuda=use_cuda)
            tts_model_path_cached = model_path
        return tts_model_instance

@app.get("/health")
def health():
    return {
        "status": "healthy",
        "stt_loaded": stt_model_instance is not None,
        "tts_loaded": tts_model_instance is not None
    }

@app.post("/transcribe", dependencies=[Depends(verify_token)])
def transcribe(req: TranscribeRequest):
    if not os.path.exists(req.file_path):
        raise HTTPException(status_code=400, detail=f"Audio file not found: {req.file_path}")
    try:
        with stt_lock:
            model = load_stt_model(req.model_dir)
            segments, info = model.transcribe(req.file_path, beam_size=5)
            full_text = "".join(segment.text for segment in segments)
        return {"text": full_text.strip()}
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/synthesize", dependencies=[Depends(verify_token)])
def synthesize(req: SynthesizeRequest):
    if not req.text or not req.text.strip():
        raise HTTPException(status_code=400, detail="Text to synthesize cannot be empty.")
    try:
        # Bảo vệ chống Path Traversal: Cho phép ghi trong thư mục tạm hệ thống hoặc thư mục data/ của dự án
        temp_dir = os.path.realpath(tempfile.gettempdir())
        resolved_output = os.path.realpath(req.output_path)
        project_root = os.path.realpath(os.path.join(os.path.dirname(__file__), "..", ".."))
        project_data_dir = os.path.realpath(os.path.join(project_root, "data"))

        temp_dir_prefix = temp_dir if temp_dir.endswith(os.sep) else temp_dir + os.sep
        data_dir_prefix = project_data_dir if project_data_dir.endswith(os.sep) else project_data_dir + os.sep

        is_safe = (resolved_output.startswith(temp_dir_prefix) or 
                   resolved_output.startswith(data_dir_prefix) or 
                   resolved_output == temp_dir or 
                   resolved_output == project_data_dir)

        if not is_safe:
            raise HTTPException(
                status_code=403,
                detail="Access denied: Output path must be within the system temporary directory or project data directory."
            )

        os.makedirs(os.path.dirname(resolved_output), exist_ok=True)
        if req.model_type == "piper":
            with tts_lock:
                voice = load_tts_model(req.model_dir)
                with wave.open(resolved_output, "wb") as wf:
                    voice.synthesize_wav(req.text, wf)
            return {"status": "success", "output_path": resolved_output}
        else:
            raise HTTPException(status_code=400, detail=f"Unknown model type: {req.model_type}")
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5002)
    parser.add_argument("--auth_token", default="")
    parser.add_argument("--preload_stt", default="")
    parser.add_argument("--preload_tts", default="")
    args = parser.parse_args()

    if args.auth_token:
        AUTH_TOKEN = args.auth_token

    if args.preload_stt and os.path.exists(args.preload_stt):
        try:
            load_stt_model(args.preload_stt)
        except Exception as e:
            print(f"[SPEECH SERVER] Deferred STT preloading: {e}")

    if args.preload_tts and os.path.exists(args.preload_tts):
        try:
            load_tts_model(args.preload_tts)
        except Exception as e:
            print(f"[SPEECH SERVER] Deferred TTS preloading: {e}")

    print(f"[SPEECH SERVER] Starting Speech Daemon on {args.host}:{args.port}")
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")
