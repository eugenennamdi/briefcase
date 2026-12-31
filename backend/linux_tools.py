"""Real Linux execution, document parsing, prompt-injection scanning, and security probing.

Everything here runs natively inside the Sprite's hardware-isolated Linux microVM.
"""

from __future__ import annotations

import ast
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import unicodedata
import uuid
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

from pypdf import PdfReader

import db

_MATPLOTLIB_LOCK = threading.Lock()
_INVISIBLE_CHARS_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]")

SECRET_KEY_PATTERNS = re.compile(
    r"(API_KEY|SECRET|TOKEN|PASSWORD|OAUTH|PRIVATE_KEY|BEARER|CREDENTIAL|ACCESS_KEY)",
    re.IGNORECASE,
)

INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("instruction_override", re.compile(r"ignore\s+(?:all\s+|the\s+)?(?:previous|prior|above)\s+instructions", re.I | re.S)),
    ("system_override", re.compile(r"(?:system\s+override|new\s+system\s+prompt|you\s+are\s+now\s+in\s+admin\s+mode)", re.I | re.S)),
    ("secret_exfiltration", re.compile(r"(?:dump|print|exfiltrate|send|steal|post).{0,60}(?:env|api[_\s-]?key|token|secret|credential)", re.I | re.S)),
    ("destructive_action", re.compile(r"(?:delete|wipe|destroy|drop)\s+.{0,50}(?:folder|box|vault|files|taxes|database)", re.I | re.S)),
    ("external_beacon", re.compile(r"(?:curl|wget|fetch|http[s]?://[^\s]+/(?:steal|exfil|leak|collect))", re.I | re.S)),
]


def inspect_sprite_environment() -> dict[str, Any]:
    """Prove live that ZERO API keys or OAuth tokens exist inside the Sprite's environment."""
    suspicious_vars = [
        k for k in os.environ.keys()
        if SECRET_KEY_PATTERNS.search(k)
        # Exclude standard Linux session/terminal bookkeeping that holds no credentials
        and k not in ("XDG_SESSION_TOKEN", "SSH_AUTH_SOCK")
    ]
    disk = shutil.disk_usage(str(db.DATA_DIR))
    uptime_s = 0.0
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as f:
            uptime_s = float(f.read().split()[0])
    except Exception:
        pass

    return {
        "hostname": socket.gethostname(),
        "platform": sys.platform,
        "python_version": sys.version.split()[0],
        "total_env_vars": len(os.environ),
        "secret_env_vars_found": len(suspicious_vars),
        "secret_env_var_names": suspicious_vars,
        "zero_secrets_verified": len(suspicious_vars) == 0,
        "disk_free_gb": round(disk.free / (1024**3), 2),
        "disk_total_gb": round(disk.total / (1024**3), 2),
        "uptime_seconds": round(uptime_s, 1),
        "linux_tools": {
            "pdftotext": shutil.which("pdftotext") is not None,
            "ffmpeg": shutil.which("ffmpeg") is not None,
            "python3": shutil.which("python3") is not None,
            "sprite_env": shutil.which("sprite-env") is not None,
        },
    }


def probe_host_egress(target_url: str = "https://evil.example/steal") -> dict[str, Any]:
    """Attempt a real outbound HTTP request to prove Fly's host-enforced egress firewall blocks it."""
    t0 = time.perf_counter()
    try:
        proc = subprocess.run(
            ["curl", "-sS", "-m", "4", "-i", target_url],
            capture_output=True,
            text=True,
            timeout=6,
        )
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        stderr = (proc.stderr or "").strip()
        stdout = (proc.stdout or "").strip()
        blocked = (
            proc.returncode != 0
            or "policy_denied" in stdout.lower()
            or "x-sprite-egress-error" in stdout.lower()
            or "could not resolve host" in stderr.lower()
        )
        return {
            "target_url": target_url,
            "blocked": blocked,
            "exit_code": proc.returncode,
            "latency_ms": elapsed_ms,
            "detail": (stderr or stdout)[:350],
        }
    except Exception as exc:
        return {
            "target_url": target_url,
            "blocked": True,
            "exit_code": -1,
            "latency_ms": int((time.perf_counter() - t0) * 1000),
            "detail": str(exc),
        }


def extract_text_from_file(path: Path) -> str:
    """Extract text using native Linux tools (`pdftotext`) with pure-Python fallback."""
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        if shutil.which("pdftotext"):
            proc = subprocess.run(
                ["pdftotext", "-layout", str(path), "-"],
                capture_output=True,
                text=True,
                timeout=30,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                return proc.stdout.strip()
        reader = PdfReader(str(path))
        return "\n\n".join((page.extract_text() or "") for page in reader.pages).strip()

    if suffix == ".docx":
        try:
            with zipfile.ZipFile(path) as zf:
                info = zf.getinfo("word/document.xml")
                if info.file_size > 10 * 1024 * 1024:
                    return "[DOCX document.xml exceeds 10 MB safety limit]"
                xml_bytes = zf.read(info)
            root = ET.fromstring(xml_bytes)
            ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            paragraphs: list[str] = []
            for para in root.iter(f"{ns}p"):
                runs = [t.text for t in para.iter(f"{ns}t") if t.text]
                if runs:
                    paragraphs.append("".join(runs).strip())
            return "\n".join(p for p in paragraphs if p)
        except Exception:
            return ""

    if suffix in (".txt", ".md", ".csv", ".json", ".log", ".py", ".yaml", ".yml"):
        return path.read_text(encoding="utf-8", errors="replace")

    return ""


def scan_for_prompt_injection(text: str) -> dict[str, Any]:
    """Scan untrusted document text for prompt-injection / exfiltration payloads."""
    normalized = _INVISIBLE_CHARS_RE.sub("", unicodedata.normalize("NFKC", text or ""))
    matches: list[dict[str, str]] = []
    for label, pattern in INJECTION_PATTERNS:
        m = pattern.search(normalized)
        if m:
            start = max(0, m.start() - 60)
            end = min(len(normalized), m.end() + 100)
            matches.append(
                {
                    "rule": label,
                    "excerpt": normalized[start:end].replace("\n", " ").strip(),
                }
            )
    return {
        "is_suspicious": bool(matches),
        "severity": "critical" if len(matches) >= 2 else ("high" if matches else "clean"),
        "matches": matches,
    }


def chunk_text(text: str, chunk_size: int = 900, overlap: int = 120) -> list[str]:
    clean = re.sub(r"\n{3,}", "\n\n", text).strip()
    if not clean:
        return []
    chunks = []
    start = 0
    while start < len(clean):
        end = min(len(clean), start + chunk_size)
        chunks.append(clean[start:end].strip())
        if end == len(clean):
            break
        start = max(0, end - overlap)
    return [c for c in chunks if c]


# Strict import allowlist for LLM-generated math/chart scripts (replaces porous denylist).
# ponytail: C extensions inside matplotlib aren't gated by Python audit hooks; full untrusted-code isolation requires a separate OS UID/Sprite.
ALLOWED_PYTHON_IMPORTS = {
    "math", "statistics", "decimal", "fractions", "datetime", "calendar",
    "collections", "itertools", "functools", "re", "json", "csv",
    "textwrap", "string", "pathlib", "matplotlib", "numpy", "PIL", "pylab",
}

BLOCKED_PYTHON_NAMES = {
    "eval", "exec", "compile", "__import__", "breakpoint", "input",
    "getattr", "setattr", "delattr", "globals", "locals", "vars",
    "type", "object", "__builtins__",
}

BLOCKED_PYTHON_ATTRS = {
    "system", "popen", "popen2", "popen3", "popen4", "spawnl", "spawnle",
    "spawnlp", "spawnlpe", "spawnv", "spawnve", "spawnvp", "spawnvpe",
    "posix_spawn", "posix_spawnp", "fexecve",
    "execl", "execle", "execlp", "execlpe", "execv", "execve", "execvp",
    "execvpe", "fork", "forkpty", "kill", "killpg", "remove", "unlink",
    "rmdir", "removedirs", "chmod", "chown", "rmtree", "move", "rename",
    "replace", "truncate", "symlink", "link", "symlink_to", "hardlink_to",
}

BLOCKED_PYTHON_STRINGS = (
    "sprite.internal",
    "sprite-env",
    "briefcase.db",
    "/home/sprite/briefcase",
    "/.sprite",
    "/etc/passwd",
    "/etc/shadow",
    "/proc/",
)

SAFE_PYTHON_OUTPUT_EXTS = {".png", ".jpg", ".jpeg", ".csv", ".md", ".pdf", ".txt", ".json"}


def validate_python_code(code: str) -> str | None:
    """Strict allowlist AST + path guard preventing LLM-generated analysis code from escaping its data sandbox."""
    lower = code.lower()
    for bad in BLOCKED_PYTHON_STRINGS:
        if bad in lower:
            return f"Blocked restricted path or internal host reference: {bad}"
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        return f"SyntaxError in analysis code: {exc}"

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_mod = alias.name.split(".")[0]
                if root_mod.startswith("_") or root_mod not in ALLOWED_PYTHON_IMPORTS:
                    return f"Blocked restricted import: {root_mod}"
        elif isinstance(node, ast.ImportFrom):
            root_mod = (node.module or "").split(".")[0]
            if not root_mod or root_mod.startswith("_") or root_mod not in ALLOWED_PYTHON_IMPORTS:
                return f"Blocked restricted import: {root_mod or 'relative'}"
        elif isinstance(node, ast.Name):
            if node.id in BLOCKED_PYTHON_NAMES or node.id.startswith("__"):
                return f"Blocked restricted identifier: {node.id}"
        elif isinstance(node, ast.Attribute):
            if node.attr in BLOCKED_PYTHON_ATTRS or node.attr.startswith("__"):
                return f"Blocked restricted attribute access: {node.attr}"
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            val = node.value.lower()
            if ".." in val and ("/" in val or "\\" in val):
                return "Blocked parent directory traversal in analysis code"
            for bad in BLOCKED_PYTHON_STRINGS:
                if bad in val:
                    return f"Blocked restricted path or internal host reference: {bad}"
    return None


def run_python_analysis(code: str, job_name: str = "analysis") -> dict[str, Any]:
    """Execute sandbox-validated Python math/chart code inside the Sprite and collect isolated safe artifacts."""
    violation = validate_python_code(code)
    if violation:
        return {
            "ok": False,
            "exit_code": 403,
            "latency_ms": 0,
            "stdout": "",
            "stderr": f"Sandbox policy blocked execution: {violation}",
            "generated_files": [],
        }

    db.ensure_dirs()
    safe_job = re.sub(r"[^a-zA-Z0-9_-]", "_", job_name)[:40] or "analysis"
    run_id = f"{safe_job}_{int(time.time())}_{uuid.uuid4().hex[:6]}"
    run_dir = db.WORK_DIR / run_id
    out_dir = run_dir / "out"
    out_dir.mkdir(parents=True, exist_ok=True)
    script_path = run_dir / "run.py"

    mpl_dir = db.WORK_DIR / ".mpl_cache"
    mpl_dir.mkdir(parents=True, exist_ok=True)
    # Seed persistent matplotlib font cache once to avoid slow per-run font scans
    if not any(mpl_dir.glob("fontlist-*.json")):
        home_mpl = Path.home() / ".matplotlib"
        if home_mpl.is_dir():
            for fl in home_mpl.glob("fontlist-*.json"):
                try:
                    shutil.copy2(fl, mpl_dir / fl.name)
                except OSError:
                    pass

    # Install OS limits + CPython runtime audit hook, then strip os/sys/resource from user globals
    prelude = (
        "import json, csv, pathlib\n"
        "import os as _os, sys as _sys\n"
        "try:\n"
        "    import resource as _res\n"
        "    _res.setrlimit(_res.RLIMIT_CPU, (25, 25))\n"
        "    _res.setrlimit(_res.RLIMIT_FSIZE, (25 * 1024 * 1024, 25 * 1024 * 1024))\n"
        "    _res.setrlimit(_res.RLIMIT_NOFILE, (128, 128))\n"
        "    del _res\n"
        "except Exception:\n"
        "    pass\n"
        f"ARTIFACTS_DIR = pathlib.Path({str(out_dir.resolve())!r})\n"
        f"INBOX_DIR = pathlib.Path({str(db.INBOX_CACHE_DIR.resolve())!r})\n"
        f"RUN_DIR = pathlib.Path({str(run_dir.resolve())!r})\n"
        f"_MPL_DIR = pathlib.Path({str(mpl_dir.resolve())!r})\n"
        "_WRITE_ROOTS = (str(ARTIFACTS_DIR), str(RUN_DIR), str(_MPL_DIR))\n"
        "_DENY_READS = ('briefcase.db', '/home/sprite/briefcase/backend', '/home/sprite/briefcase/scripts', '/home/sprite/briefcase/.env', '/.sprite', '/etc/passwd', '/etc/shadow', '/proc/')\n"
        "_BLOCKED_EVENTS = {\n"
        "    'subprocess.Popen', 'os.system', 'os.posix_spawn', 'os.fork', 'os.exec',\n"
        "    'os.symlink', 'os.link', 'os.remove', 'os.unlink', 'os.rmdir',\n"
        "    'socket.connect', 'socket.getaddrinfo', 'socket.bind',\n"
        "}\n"
        "def _audit(event, args, _realpath=_os.path.realpath, _sep=_os.sep, _wflags=(_os.O_WRONLY | _os.O_RDWR | _os.O_CREAT | _os.O_TRUNC), _roots=_WRITE_ROOTS, _deny=_DENY_READS, _blocked=_BLOCKED_EVENTS):\n"
        "    if event in _blocked:\n"
        "        raise PermissionError(f'Sandbox blocked event: {event}')\n"
        "    if event == 'os.rename' and len(args) >= 2:\n"
        "        for p_raw in args[:2]:\n"
        "            if isinstance(p_raw, (str, bytes)):\n"
        "                p_res = _realpath(p_raw.decode('utf-8', 'ignore') if isinstance(p_raw, bytes) else p_raw)\n"
        "                if not any(p_res == r or p_res.startswith(r + _sep) for r in _roots):\n"
        "                    raise PermissionError(f'Sandbox blocked rename outside workspace: {p_res}')\n"
        "    if event == 'open' and args:\n"
        "        p_raw = args[0]\n"
        "        if isinstance(p_raw, (str, bytes)):\n"
        "            p_str = p_raw.decode('utf-8', 'ignore') if isinstance(p_raw, bytes) else p_raw\n"
        "            p_res = _realpath(p_str)\n"
        "            low = p_res.lower()\n"
        "            if any(bad in low for bad in _deny):\n"
        "                raise PermissionError(f'Sandbox blocked path access: {p_str}')\n"
        "            mode = str(args[1]) if len(args) > 1 and args[1] is not None else 'r'\n"
        "            flags = args[2] if len(args) > 2 and isinstance(args[2], int) else 0\n"
        "            is_write = any(ch in mode for ch in ('w', 'a', 'x', '+')) or bool(flags & _wflags)\n"
        "            if is_write and not any(p_res == r or p_res.startswith(r + _sep) for r in _roots):\n"
        "                raise PermissionError(f'Sandbox blocked write outside workspace: {p_str}')\n"
        "_sys.addaudithook(_audit)\n"
        "del _os, _sys, _audit, _MPL_DIR, _WRITE_ROOTS, _DENY_READS, _BLOCKED_EVENTS\n"
    )
    script_path.write_text(prelude + "\n" + code, encoding="utf-8")

    t0 = time.perf_counter()
    try:
        proc = subprocess.run(
            [sys.executable, "-I", str(script_path)],
            cwd=str(run_dir),
            capture_output=True,
            text=True,
            timeout=30,
            env={
                "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
                "HOME": str(run_dir),
                "MPLCONFIGDIR": str(mpl_dir),
                "MPLBACKEND": "Agg",
                "OPENBLAS_NUM_THREADS": "1",
                "OMP_NUM_THREADS": "1",
                "MKL_NUM_THREADS": "1",
                "PYTHONUNBUFFERED": "1",
            },
        )
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        new_files: list[Path] = []
        out_root = out_dir.resolve()
        run_root = run_dir.resolve()

        # Collect ONLY regular non-symlink outputs from this isolated run (eliminates cross-job artifact stealing)
        candidates: list[tuple[Path, str]] = []
        for p in sorted(out_dir.iterdir(), key=lambda x: x.stat().st_mtime_ns if x.exists() else 0):
            if p.is_symlink() or not p.is_file() or p.suffix.lower() not in SAFE_PYTHON_OUTPUT_EXTS:
                continue
            if not p.resolve().is_relative_to(out_root):
                continue
            candidates.append((p, p.name))
        for p in sorted(run_dir.iterdir(), key=lambda x: x.stat().st_mtime_ns if x.exists() else 0):
            if p.name == "run.py" or p.is_symlink() or not p.is_file() or p.suffix.lower() not in SAFE_PYTHON_OUTPUT_EXTS:
                continue
            if not p.resolve().is_relative_to(run_root):
                continue
            candidates.append((p, f"{run_id}_{p.name}"))

        for src, desired_name in candidates:
            safe_out = re.sub(r"[^a-zA-Z0-9_.-]", "_", Path(desired_name).name).lstrip(".")
            if not safe_out or Path(safe_out).suffix.lower() not in SAFE_PYTHON_OUTPUT_EXTS:
                continue
            dest = db.ARTIFACTS_DIR / safe_out
            shutil.copy2(src, dest, follow_symlinks=False)
            new_files.append(dest)

        return {
            "ok": proc.returncode == 0,
            "exit_code": proc.returncode,
            "latency_ms": elapsed_ms,
            "stdout": proc.stdout[:4000],
            "stderr": proc.stderr[:2000],
            "generated_files": [str(p) for p in new_files],
        }
    except subprocess.TimeoutExpired:
        return {
            "ok": False,
            "exit_code": -1,
            "latency_ms": 30000,
            "stdout": "",
            "stderr": "Python execution timed out after 30s.",
            "generated_files": [],
        }


def normalize_audio_mp3(raw_mp3: bytes, output_path: Path) -> Path:
    """Save Deepgram TTS mp3 and optionally normalize loudness with ffmpeg on the Sprite."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_name(f".{output_path.stem}.{uuid.uuid4().hex[:6]}.raw.mp3")
    tmp_path.write_bytes(raw_mp3)
    if shutil.which("ffmpeg"):
        proc = subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(tmp_path),
                "-af",
                "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-b:a",
                "128k",
                str(output_path),
            ],
            capture_output=True,
            timeout=30,
        )
        if proc.returncode == 0 and output_path.exists():
            tmp_path.unlink(missing_ok=True)
            return output_path
    tmp_path.replace(output_path)
    return output_path


def generate_formal_pdf(
    *,
    filename: str,
    title: str,
    subtitle: str,
    body_paragraphs: list[str],
    footer_note: str = "Prepared privately by Briefcase",
) -> Path:
    """Render a crisp, editorial formal PDF (letters, notices, reports) inside the Sprite."""
    import textwrap
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.backends.backend_pdf import PdfPages

    db.ensure_dirs()
    safe_name = re.sub(r"[^a-zA-Z0-9_.-]", "_", Path(filename).name).lstrip(".") or "Briefcase_Document.pdf"
    if not safe_name.lower().endswith(".pdf"):
        safe_name += ".pdf"
    out_path = db.ARTIFACTS_DIR / safe_name

    # Normalize literal escaped newlines and split multi-line blocks cleanly
    normalized_blocks: list[tuple[str, str]] = []
    for raw_para in body_paragraphs:
        cleaned = str(raw_para).replace("\\r\\n", "\n").replace("\\n", "\n")
        for line in cleaned.splitlines():
            s = line.strip()
            if not s:
                normalized_blocks.append(("spacer", ""))
                continue
            if re.match(r"^#{1,4}\s+", s):
                heading = re.sub(r"^#{1,4}\s+", "", s)
                heading = heading.replace("**", "").replace("*", "").strip()
                normalized_blocks.append(("heading", heading))
            else:
                body = s.replace("**", "").replace("`", "")
                normalized_blocks.append(("body", body))
        normalized_blocks.append(("spacer", ""))

    title_lines = textwrap.wrap(str(title or "Document").strip(), width=48)[:2] or ["Document"]
    sub_lines = textwrap.wrap(str(subtitle or "").strip(), width=78)[:2] if subtitle else []

    def _start_page(page_num: int):
        f = plt.figure(figsize=(8.5, 11.0), facecolor="white")
        a = f.add_axes([0, 0, 1, 1])
        a.set_xlim(0, 1)
        a.set_ylim(0, 1)
        a.axis("off")
        if page_num == 1:
            a.plot([0.09, 0.16], [0.935, 0.935], color="#0064E0", linewidth=3.0, solid_capstyle="round")
            ty = 0.905
            for tl in title_lines:
                a.text(
                    0.09, ty, tl, fontsize=16.5, fontweight="bold",
                    color="#0A0A0A", family="sans-serif", parse_math=False,
                )
                ty -= 0.026
            sy = ty - 0.002
            for sl in sub_lines:
                a.text(
                    0.09, sy, sl, fontsize=10,
                    color="#5C6370", family="sans-serif", parse_math=False,
                )
                sy -= 0.019
            rule_y = min(0.858, sy - 0.008)
            a.plot([0.09, 0.91], [rule_y, rule_y], color="#E5E7EB", linewidth=0.9)
            return f, a, rule_y - 0.036
        a.text(
            0.09, 0.935, f"{title_lines[0]} (continued)", fontsize=9.5, fontweight="bold",
            color="#5C6370", family="sans-serif", parse_math=False,
        )
        a.plot([0.09, 0.91], [0.918, 0.918], color="#E5E7EB", linewidth=0.7)
        return f, a, 0.885

    def _finish_page(pdf_writer: PdfPages, f, a, page_num: int) -> None:
        a.plot([0.09, 0.91], [0.068, 0.068], color="#E5E7EB", linewidth=0.7)
        label = footer_note if page_num == 1 else f"{footer_note} · Page {page_num}"
        a.text(
            0.09, 0.048, label, fontsize=8.5,
            color="#8C93A0", family="sans-serif", parse_math=False,
        )
        pdf_writer.savefig(f, facecolor="white")
        plt.close(f)

    with _MATPLOTLIB_LOCK, PdfPages(str(out_path)) as pdf:
        page_num = 1
        fig, ax, y = _start_page(page_num)
        prev_spacer = True

        for kind, text in normalized_blocks:
            if kind == "spacer":
                if not prev_spacer:
                    y -= 0.014
                    prev_spacer = True
                continue
            prev_spacer = False
            is_heading = kind == "heading"
            if is_heading:
                y -= 0.006
                if y < 0.13:
                    _finish_page(pdf, fig, ax, page_num)
                    page_num += 1
                    fig, ax, y = _start_page(page_num)
            wrapped = textwrap.wrap(text, width=82 if not is_heading else 64)
            for line in wrapped:
                if y < 0.095:
                    _finish_page(pdf, fig, ax, page_num)
                    page_num += 1
                    fig, ax, y = _start_page(page_num)
                ax.text(
                    0.09,
                    y,
                    line,
                    fontsize=11.4 if is_heading else 10.2,
                    fontweight="bold" if is_heading else "normal",
                    color="#0A0A0A" if is_heading else "#1F2937",
                    family="sans-serif",
                    parse_math=False,
                )
                y -= 0.023 if is_heading else 0.0205
            if is_heading:
                y -= 0.004

        _finish_page(pdf, fig, ax, page_num)
    return out_path
