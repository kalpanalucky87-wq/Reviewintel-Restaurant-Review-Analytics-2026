"""Standalone 5-hour soak test monitor for ReviewIntel FastAPI backend.

Logs process health (CPU %, RSS MB, open handles, uptime), PostgreSQL connections,
endpoint response codes/latencies, and periodic Agentic AI milestone runs into:
- logs/soak_test.csv (every 5 minutes)
- logs/soak_monitor.log
- logs/crashes.log (if server crashes and requires auto-restart)
"""

import argparse
import csv
import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
import os
from pathlib import Path
import subprocess
import sys
import time
from typing import Dict, Optional, Tuple

import httpx
from sqlalchemy import text

ROOT_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT_DIR / "backend"
LOGS_DIR = ROOT_DIR / "logs"
CSV_PATH = LOGS_DIR / "soak_test.csv"
MONITOR_LOG_PATH = LOGS_DIR / "soak_monitor.log"
CRASH_LOG_PATH = LOGS_DIR / "crashes.log"
SERVER_LOG_PATH = LOGS_DIR / "server.log"

sys.path.insert(0, str(BACKEND_DIR))
from app.db.session import engine  # noqa: E402

BASE_URL = "http://127.0.0.1:8000"
MONITOR_EMAIL = "soak_monitor@reviewintel.in"
MONITOR_PASSWORD = "soak-monitor-password-2026"
RESTAURANT_ID = 609

INTERVAL_SECONDS = 300  # 5 minutes
TOTAL_DURATION_SECONDS = 5 * 3600 + 60  # 5h + 1m safety margin so 5h00m sample is captured
MILESTONE_HOURS = (1, 3, 5)


class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
    _fields_ = [
        ("cb", wintypes.DWORD),
        ("PageFaultCount", wintypes.DWORD),
        ("PeakWorkingSetSize", ctypes.c_size_t),
        ("WorkingSetSize", ctypes.c_size_t),
        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
        ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
        ("PagefileUsage", ctypes.c_size_t),
        ("PeakPagefileUsage", ctypes.c_size_t),
    ]


class FILETIME(ctypes.Structure):
    _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
psapi = ctypes.WinDLL("psapi", use_last_error=True)
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
PROCESS_VM_READ = 0x0010


def _ft_to_seconds(ft: FILETIME) -> float:
    raw = (ft.dwHighDateTime << 32) | ft.dwLowDateTime
    return raw / 10_000_000.0


def _ft_to_unix(ft: FILETIME) -> float:
    # FILETIME epoch is 1601-01-01; Unix epoch delta is 11644473600s
    return _ft_to_seconds(ft) - 11644473600.0


def log_msg(msg: str) -> None:
    line = f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] {msg}\n"
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    with open(MONITOR_LOG_PATH, "a", encoding="utf-8") as f:
        f.write(line)


def find_listening_pid(port: int = 8000) -> Optional[int]:
    try:
        out = subprocess.check_output(
            ["netstat", "-ano", "-p", "TCP"],
            text=True,
            timeout=5,
        )
        needle = f":{port}"
        for line in out.splitlines():
            parts = line.split()
            if len(parts) >= 5 and parts[1].endswith(needle) and parts[3].upper() == "LISTENING":
                if parts[4].isdigit():
                    return int(parts[4])
    except Exception:
        pass
    try:
        out = subprocess.check_output(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                f"(Get-NetTCPConnection -LocalPort {port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess)",
            ],
            text=True,
            timeout=20,
        ).strip()
        return int(out) if out.isdigit() else None
    except Exception:
        return None


def sample_windows_process(pid: int) -> Dict[str, Optional[float]]:
    """Read RSS MB, open handle count, uptime seconds, and CPU % over 0.5s using Win32 APIs."""
    handle = kernel32.OpenProcess(
        PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, False, pid
    )
    if not handle:
        handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return {"rss_mb": None, "handles": None, "uptime_s": None, "cpu_pct": None}

    try:
        pmc = PROCESS_MEMORY_COUNTERS()
        pmc.cb = ctypes.sizeof(pmc)
        rss_mb = None
        if psapi.GetProcessMemoryInfo(handle, ctypes.byref(pmc), pmc.cb):
            rss_mb = round(pmc.WorkingSetSize / (1024 * 1024), 2)

        h_count = wintypes.DWORD(0)
        handles = None
        if kernel32.GetProcessHandleCount(handle, ctypes.byref(h_count)):
            handles = int(h_count.value)

        c1, e1, k1, u1 = FILETIME(), FILETIME(), FILETIME(), FILETIME()
        c2, e2, k2, u2 = FILETIME(), FILETIME(), FILETIME(), FILETIME()
        uptime_s = None
        cpu_pct = None
        if kernel32.GetProcessTimes(
            handle, ctypes.byref(c1), ctypes.byref(e1), ctypes.byref(k1), ctypes.byref(u1)
        ):
            uptime_s = round(max(0.0, time.time() - _ft_to_unix(c1)), 1)
            time.sleep(0.5)
            if kernel32.GetProcessTimes(
                handle, ctypes.byref(c2), ctypes.byref(e2), ctypes.byref(k2), ctypes.byref(u2)
            ):
                cpu_delta = (_ft_to_seconds(k2) + _ft_to_seconds(u2)) - (
                    _ft_to_seconds(k1) + _ft_to_seconds(u1)
                )
                n_cpus = os.cpu_count() or 1
                cpu_pct = round(max(0.0, (cpu_delta / (0.5 * n_cpus)) * 100.0), 2)

        return {"rss_mb": rss_mb, "handles": handles, "uptime_s": uptime_s, "cpu_pct": cpu_pct}
    finally:
        kernel32.CloseHandle(handle)


def get_pg_connections() -> int:
    try:
        with engine.connect() as conn:
            val = conn.execute(
                text(
                    "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()"
                )
            ).scalar()
            return int(val or 0)
    except Exception:
        return -1


def get_auth_headers(client: httpx.Client) -> Dict[str, str]:
    r = client.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": MONITOR_EMAIL, "password": MONITOR_PASSWORD},
        timeout=10,
    )
    if r.status_code == 401:
        r = client.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "full_name": "Soak Monitor",
                "restaurant_name": "Mane Thindi",
                "email": MONITOR_EMAIL,
                "password": MONITOR_PASSWORD,
                "region": "Banashankari, Bangalore",
            },
            timeout=10,
        )
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def restart_server(reason: str) -> Optional[int]:
    """Record crash in logs/crashes.log and restart FastAPI writing to logs/server.log."""
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    tail = ""
    if SERVER_LOG_PATH.exists():
        lines = SERVER_LOG_PATH.read_text(encoding="utf-8", errors="replace").splitlines()[-25:]
        tail = "\n".join(lines)

    with open(CRASH_LOG_PATH, "a", encoding="utf-8") as cf:
        cf.write(f"=== CRASH DETECTED {ts} ===\nReason: {reason}\nLast server log lines:\n{tail}\n\n")

    py_exe = str(BACKEND_DIR / "venv" / "Scripts" / "python.exe")
    runner = (
        "import os, sys, time; "
        f"f=open(r'{SERVER_LOG_PATH}','a',encoding='utf-8',buffering=1); "
        "f.write(f'\\n=== AUTO-RESTART ' + time.strftime('%Y-%m-%d %H:%M:%S') + f' PID={os.getpid()} ===\\n'); "
        "f.flush(); os.dup2(f.fileno(),1); os.dup2(f.fileno(),2); sys.stdout=f; sys.stderr=f; "
        "import uvicorn; uvicorn.run('app.main:app', host='127.0.0.1', port=8000)"
    )
    proc = subprocess.Popen(
        [py_exe, "-u", "-c", runner],
        cwd=str(BACKEND_DIR),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        close_fds=True,
        creationflags=0x00000008 | 0x00000200 | 0x08000000,
    )
    log_msg(f"Crash recovery spawned PID={proc.pid} (reason: {reason})")
    for _ in range(20):
        time.sleep(1)
        try:
            if httpx.get(f"{BASE_URL}/api/health", timeout=2).status_code == 200:
                log_msg(f"Crash recovery healthy on PID={proc.pid}")
                return find_listening_pid(8000) or proc.pid
        except Exception:
            pass
    return find_listening_pid(8000)


def timed_request(
    client: httpx.Client, method: str, path: str, headers: Dict[str, str], json_body=None
) -> Tuple[int, float]:
    t0 = time.perf_counter()
    try:
        resp = client.request(method, f"{BASE_URL}{path}", headers=headers, json=json_body, timeout=25)
        ms = round((time.perf_counter() - t0) * 1000.0, 1)
        return resp.status_code, ms
    except Exception as exc:
        ms = round((time.perf_counter() - t0) * 1000.0, 1)
        log_msg(f"Request error on {method} {path}: {exc!r}")
        return 0, ms


def run_soak(
    duration_seconds: int = TOTAL_DURATION_SECONDS,
    interval_seconds: int = INTERVAL_SECONDS,
    origin_epoch: Optional[float] = None,
    done_milestones: Optional[set] = None,
) -> None:
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    header = [
        "timestamp",
        "elapsed_seconds",
        "elapsed_hhmmss",
        "server_pid",
        "server_uptime_s",
        "cpu_pct",
        "rss_mb",
        "open_handles",
        "pg_connections",
        "health_status",
        "health_ms",
        "dashboard_status",
        "dashboard_ms",
        "sentiment_status",
        "sentiment_ms",
        "assistant_status",
        "assistant_ms",
        "report_status",
        "report_ms",
        "milestone_note",
    ]
    write_header = not CSV_PATH.exists() or CSV_PATH.stat().st_size == 0
    if write_header:
        with open(CSV_PATH, "w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerow(header)

    start_epoch = origin_epoch if origin_epoch is not None else time.time()
    milestones_done = set(done_milestones or ())
    client = httpx.Client()
    headers = {}
    sample_idx = 0
    latest_report_id: Optional[int] = None

    log_msg(f"Soak monitor active: duration={duration_seconds}s interval={interval_seconds}s start_epoch={start_epoch:.1f} done={sorted(milestones_done)}")

    questions = [
        "What do customers say about the menu items and dishes?",
        "How is the taste and quality of masala dosa and coffee?",
        "What complaints appear most often in reviews?",
        "How fast is the counter service?",
    ]

    try:
        while True:
            loop_start = time.time()
            elapsed_s = round(max(0.0, loop_start - start_epoch), 1)
            hh = int(elapsed_s // 3600)
            mm = int((elapsed_s % 3600) // 60)
            ss = int(elapsed_s % 60)
            elapsed_str = f"{hh:02d}:{mm:02d}:{ss:02d}"

            h_st, h_ms = timed_request(client, "GET", "/api/health", headers)
            pid = find_listening_pid(8000)
            if h_st != 200 and pid is None:
                time.sleep(3)
                h_st, h_ms = timed_request(client, "GET", "/api/health", headers)
                pid = find_listening_pid(8000)
                if h_st != 200 and pid is None:
                    pid = restart_server("Health probe failed and no process listening on port 8000")
                    h_st, h_ms = timed_request(client, "GET", "/api/health", headers)

            proc_stats = sample_windows_process(pid) if pid else {"rss_mb": None, "handles": None, "uptime_s": None, "cpu_pct": None}
            pg_conns = get_pg_connections()

            if not headers:
                try:
                    headers = get_auth_headers(client)
                except Exception as exc:
                    log_msg(f"Auth acquisition failed: {exc!r}")

            d_st, d_ms = timed_request(client, "GET", f"/api/dashboard/summary?restaurant_id={RESTAURANT_ID}", headers)
            s_st, s_ms = timed_request(client, "GET", f"/api/sentiment/summary?restaurant_id={RESTAURANT_ID}", headers)
            q_text = questions[sample_idx % len(questions)]
            a_st, a_ms = timed_request(
                client,
                "POST",
                "/api/assistant/query",
                headers,
                {"restaurant_id": RESTAURANT_ID, "question": q_text},
            )

            # Realistic report traffic: read history/report & every 6th tick (30 min) generate a monthly report
            if latest_report_id is None or sample_idx % 6 == 0:
                t_rep0 = time.perf_counter()
                try:
                    rep_resp = client.post(
                        f"{BASE_URL}/api/reports/generate",
                        headers=headers,
                        json={"restaurant_id": RESTAURANT_ID, "report_type": "monthly"},
                        timeout=25,
                    )
                    rep_ms = round((time.perf_counter() - t_rep0) * 1000.0, 1)
                    rep_st = rep_resp.status_code
                    if rep_st in (200, 201):
                        latest_report_id = rep_resp.json().get("id")
                except Exception as exc:
                    rep_ms = round((time.perf_counter() - t_rep0) * 1000.0, 1)
                    rep_st = 0
                    log_msg(f"Report generate error: {exc!r}")
            else:
                rep_st, rep_ms = timed_request(client, "GET", f"/api/reports/{latest_report_id}", headers)

            milestone_note = ""
            for mh in MILESTONE_HOURS:
                if mh not in milestones_done and elapsed_s >= mh * 3600 - 30:
                    milestones_done.add(mh)
                    try:
                        ag_resp = client.post(
                            f"{BASE_URL}/api/agent/analyze",
                            headers=headers,
                            json={"restaurant_id": RESTAURANT_ID},
                            timeout=25,
                        )
                        if ag_resp.status_code == 200:
                            tasks = ag_resp.json().get("tasks", [])
                            cats = [t.get("category") for t in tasks]
                            no_dups = len(cats) == len(set(cats))
                            milestone_note = f"{mh}h_agent_ok(tasks={len(tasks)},no_dups={no_dups})"
                        else:
                            milestone_note = f"{mh}h_agent_status_{ag_resp.status_code}"
                    except Exception as exc:
                        milestone_note = f"{mh}h_agent_err_{exc!r}"
                    log_msg(f"Milestone {mh}h check: {milestone_note}")

            row = [
                datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                elapsed_s,
                elapsed_str,
                pid or "",
                proc_stats["uptime_s"] if proc_stats["uptime_s"] is not None else "",
                proc_stats["cpu_pct"] if proc_stats["cpu_pct"] is not None else "",
                proc_stats["rss_mb"] if proc_stats["rss_mb"] is not None else "",
                proc_stats["handles"] if proc_stats["handles"] is not None else "",
                pg_conns,
                h_st,
                h_ms,
                d_st,
                d_ms,
                s_st,
                s_ms,
                a_st,
                a_ms,
                rep_st,
                rep_ms,
                milestone_note,
            ]
            with open(CSV_PATH, "a", newline="", encoding="utf-8") as f:
                csv.writer(f).writerow(row)

            sample_idx += 1
            if elapsed_s >= duration_seconds:
                log_msg(f"Completed target soak duration ({elapsed_s}s >= {duration_seconds}s).")
                break

            sleep_for = max(5.0, interval_seconds - (time.time() - loop_start))
            time.sleep(sleep_for)
    finally:
        client.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="5-hour soak test monitor for ReviewIntel API")
    parser.add_argument("--duration", type=int, default=TOTAL_DURATION_SECONDS)
    parser.add_argument("--interval", type=int, default=INTERVAL_SECONDS)
    parser.add_argument("--origin-epoch", type=float, default=None)
    parser.add_argument("--done-milestones", type=str, default="")
    args = parser.parse_args()
    done_set = {int(x) for x in args.done_milestones.split(",") if x.strip().isdigit()}
    run_soak(
        duration_seconds=args.duration,
        interval_seconds=args.interval,
        origin_epoch=args.origin_epoch,
        done_milestones=done_set,
    )
