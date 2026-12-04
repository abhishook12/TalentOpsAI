"""
morning_check.py — TalentOps Ultra-Fast Start-of-Day Health Check
=================================================================
Runs ALL checks in parallel. Completes in <30 seconds.
Usage:
    python morning_check.py              # Full check + Chrome refresh
    python morning_check.py --no-refresh # Skip Chrome tab refresh
    python morning_check.py --quiet      # Minimal output (CI mode)
"""

import sys
import os
import json
import time
import ctypes
import ctypes.wintypes
import threading
import subprocess
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime

WORKSPACE = os.path.dirname(os.path.abspath(__file__))
if WORKSPACE not in sys.path:
    sys.path.insert(0, WORKSPACE)

SKIP_REFRESH = "--no-refresh" in sys.argv
QUIET = "--quiet" in sys.argv

# ── Colour helpers ───────────────────────────────────────────────────────────
GREEN  = "\033[92m"
YELLOW = "\033[93m"
RED    = "\033[91m"
CYAN   = "\033[96m"
BOLD   = "\033[1m"
RESET  = "\033[0m"

def ok(msg):   return f"{GREEN}✅ {msg}{RESET}"
def warn(msg): return f"{YELLOW}⚠️  {msg}{RESET}"
def err(msg):  return f"{RED}❌ {msg}{RESET}"
def hdr(msg):  return f"{CYAN}{BOLD}{msg}{RESET}"

# ── Parallel result store ────────────────────────────────────────────────────
results = {}
issues  = []
lock    = threading.Lock()

def store(key, value):
    with lock:
        results[key] = value

def flag(severity, msg):
    with lock:
        issues.append((severity, msg))

# ── CHECK FUNCTIONS (all run concurrently) ───────────────────────────────────

def check_ports():
    """Check ports 5173 (Vite) and 8000 (FastAPI) in one go."""
    import socket
    statuses = {}
    for port in (5173, 8000):
        try:
            s = socket.create_connection(("127.0.0.1", port), timeout=2)
            s.close()
            statuses[port] = True
        except Exception:
            statuses[port] = False
            flag("HIGH", f"Port {port} is NOT reachable — server may be down")
    store("ports", statuses)


def check_api_endpoints():
    """Hit all API endpoints at once using threads."""
    endpoints = {
        "ping":     "http://127.0.0.1:8000/ping",
        "health":   "http://127.0.0.1:8000/health",
        "sentinel": "http://127.0.0.1:8000/api/security/sentinel-status",
        "teams":    "http://127.0.0.1:8000/teams/daily-status",
        "chrome":   "http://127.0.0.1:8000/system/chrome-tabs/status",
    }
    api_results = {}

    def fetch(key, url):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "TalentOpsMorningCheck/2.0"})
            with urllib.request.urlopen(req, timeout=4) as resp:
                data = json.loads(resp.read().decode())
                api_results[key] = {"ok": True, "data": data}
        except Exception as e:
            api_results[key] = {"ok": False, "error": str(e)}
            flag("HIGH", f"API /{key} failed: {e}")

    threads = [threading.Thread(target=fetch, args=(k, v)) for k, v in endpoints.items()]
    for t in threads: t.start()
    for t in threads: t.join(timeout=5)

    # Validate health data
    h = api_results.get("health", {}).get("data", {})
    if h.get("database") != "connected":
        flag("HIGH", f"Database NOT connected: {h.get('database', 'unknown')}")
    records = h.get("components", {}).get("recruiter_store", {}).get("records", 0)
    if records < 1000:
        flag("MEDIUM", f"RecruiterStore only has {records} records — may not be loaded")

    # Validate teams
    td = api_results.get("teams", {}).get("data", {})
    if td.get("is_weekday") and td.get("status") not in ("COMPLETED", "RUNNING"):
        flag("MEDIUM", f"Teams daily collection status: {td.get('status')} — not running/completed today")

    store("api", api_results)


def check_processes():
    """Check all required processes in one pass."""
    import psutil
    targets = {
        "uvicorn":    {"match": "uvicorn", "label": "FastAPI Backend"},
        "supervisor": {"match": "talentops_supervisor", "label": "OS Supervisor"},
        "scout":      {"match": "scout_desktop.app", "label": "Desktop Scout"},
        "node":       {"match": "node", "label": "Vite Frontend"},
        "vitel":      {"match": "Vitelglobal", "label": "Vitel Global (Softphone)"},
        "outlook":    {"match": "OUTLOOK", "label": "Microsoft Outlook"},
        "teams":      {"match": "ms-teams", "label": "Microsoft Teams"},
    }
    found = {k: [] for k in targets}

    for proc in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            name = proc.info["name"] or ""
            cmd  = " ".join(proc.info["cmdline"] or [])
            for key, cfg in targets.items():
                if cfg["match"].lower() in name.lower() or cfg["match"].lower() in cmd.lower():
                    found[key].append(proc.info["pid"])
        except Exception:
            pass

    for key, cfg in targets.items():
        if not found[key]:
            sev = "HIGH" if key in ("uvicorn", "supervisor", "node") else "MEDIUM"
            flag(sev, f"{cfg['label']} is NOT running")

    store("processes", found)


def check_scheduled_tasks():
    """Check Windows Task Scheduler entries."""
    try:
        out = subprocess.check_output(
            ["schtasks", "/query", "/fo", "CSV", "/nh"],
            timeout=5, stderr=subprocess.DEVNULL
        ).decode("utf-8", errors="ignore")
        tasks = {}
        for line in out.splitlines():
            if "TalentOps" in line:
                parts = [p.strip('"') for p in line.split('","')]
                if len(parts) >= 3:
                    tasks[parts[0]] = parts[-1]  # name: status
        store("tasks", tasks)
        for name, status in tasks.items():
            if "Disabled" in status or "Could not" in status:
                flag("MEDIUM", f"Scheduled task '{name}' is {status}")
    except Exception as e:
        store("tasks", {"error": str(e)})
        flag("LOW", f"Could not read scheduled tasks: {e}")


def check_resource_gauges():
    """Check Supabase DB size, Render health, Tavily budget, disk .tmp orphans."""
    results_local = {}

    # 1. Supabase DB size via SQLAlchemy
    try:
        import sys as _sys
        if WORKSPACE not in _sys.path:
            _sys.path.insert(0, WORKSPACE)
        from dotenv import load_dotenv
        load_dotenv(os.path.join(WORKSPACE, "backend", ".env"))
        from sqlalchemy import create_engine, text as sa_text
        db_url = os.environ.get("DATABASE_URL", "")
        if db_url:
            eng = create_engine(
                db_url.replace("postgresql+psycopg://", "postgresql://"),
                pool_pre_ping=True, connect_args={"connect_timeout": 6},
                pool_size=1, max_overflow=0
            )
            with eng.connect() as conn:
                mb = float(conn.execute(sa_text(
                    "SELECT round(pg_database_size(current_database()) / 1024.0 / 1024.0, 2)"
                )).scalar())
                staging = int(conn.execute(sa_text("SELECT COUNT(*) FROM discovery_staging")).scalar())
                pending = int(conn.execute(sa_text(
                    "SELECT COUNT(*) FROM discovery_staging WHERE processing_status IN ('pending','review')"
                )).scalar())
            eng.dispose()
            pct = round(mb / 500.0 * 100, 1)
            results_local["db"] = {"mb": mb, "pct": pct, "staging_rows": staging, "pending_rows": pending}
            if pct >= 80:
                flag("HIGH", f"Supabase DB at {pct}% ({mb} MB / 500 MB) — CRITICAL, inserts may be blocked")
            elif pct >= 60:
                flag("MEDIUM", f"Supabase DB at {pct}% ({mb} MB / 500 MB) — housekeeping recommended")
    except Exception as e:
        results_local["db"] = {"error": str(e)}

    # 2. Render backend reachability
    import ssl
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    t = time.time()
    try:
        req = urllib.request.Request(
            "https://talentopsai-1.onrender.com/ping",
            headers={"User-Agent": "TalentOpsMorningCheck/2.0"}
        )
        with urllib.request.urlopen(req, timeout=12, context=ctx) as r:
            ms = round((time.time() - t) * 1000)
            results_local["render"] = {"status": r.status, "ms": ms, "cold_start": ms > 5000}
            if ms > 5000:
                flag("MEDIUM", f"Render cold-start detected ({ms}ms) — keep-alive may have lapsed")
    except Exception as e:
        ms = round((time.time() - t) * 1000)
        results_local["render"] = {"status": "DOWN", "error": str(e), "ms": ms}
        flag("HIGH", f"Render backend DOWN — API proxy is broken for live site users")

    # 3. Vercel frontend reachability
    t = time.time()
    try:
        req = urllib.request.Request(
            "https://talentops.vercel.app",
            headers={"User-Agent": "TalentOpsMorningCheck/2.0"}
        )
        with urllib.request.urlopen(req, timeout=8, context=ctx) as r:
            ms = round((time.time() - t) * 1000)
            results_local["vercel"] = {"status": r.status, "ms": ms}
    except Exception as e:
        results_local["vercel"] = {"status": "DOWN", "error": str(e)}
        flag("HIGH", f"Vercel frontend DOWN: {e}")

    # 4. Tavily budget state
    try:
        tavily_path = os.path.join(WORKSPACE, "backend", "data", "tavily_quota_state.json")
        if os.path.exists(tavily_path):
            with open(tavily_path) as f:
                td = json.load(f)
            total_today = sum(td.get("usage", {}).values())
            exhausted = sum(1 for v in td.get("usage", {}).values() if v >= 28)
            results_local["tavily"] = {
                "date": td.get("date"),
                "calls_today": total_today,
                "exhausted_keys": exhausted,
                "cap_per_key": 28
            }
            if exhausted >= 30:
                flag("HIGH", f"Tavily: {exhausted}/35 keys exhausted today — enrichment degraded")
            elif exhausted >= 20:
                flag("MEDIUM", f"Tavily: {exhausted}/35 keys used up today")
        else:
            results_local["tavily"] = {"note": "No usage yet today"}
    except Exception as e:
        results_local["tavily"] = {"error": str(e)}

    # 5. Orphan .tmp files check
    try:
        data_dir = os.path.join(WORKSPACE, "backend", "data")
        orphans = []
        for fname in os.listdir(data_dir):
            if ".parquet." in fname and fname.endswith(".update.tmp"):
                fpath = os.path.join(data_dir, fname)
                age_h = round((time.time() - os.path.getmtime(fpath)) / 3600, 1)
                size_mb = round(os.path.getsize(fpath) / 1024 / 1024, 1)
                orphans.append({"file": fname, "age_h": age_h, "size_mb": size_mb})
        results_local["orphan_tmps"] = orphans
        if orphans:
            total_mb = sum(o["size_mb"] for o in orphans)
            flag("LOW", f"{len(orphans)} orphaned .parquet.tmp files ({total_mb:.0f} MB) — run resource_guardian.py --cleanup")
    except Exception as e:
        results_local["orphan_tmps"] = {"error": str(e)}

    store("resources", results_local)


def check_database_integrity():
    """Quick DB integrity check via API health endpoint (already fetched)."""
    # This is cheap — just validates what we already pulled from /health
    # We add a secondary check on the state files
    state_files = {
        "teams_state":  os.path.join(WORKSPACE, "backend", "data", "teams_daily_collection_state.json"),
        "chrome_state": os.path.join(WORKSPACE, "backend", "data", "chrome_tabs_refresh_state.json"),
    }
    file_results = {}
    today = datetime.now().strftime("%Y-%m-%d")
    for key, path in state_files.items():
        if os.path.exists(path):
            try:
                with open(path, "r") as f:
                    data = json.load(f)
                file_results[key] = {"exists": True, "date": data.get("date"), "status": data.get("status")}
            except Exception as e:
                file_results[key] = {"exists": True, "error": str(e)}
                flag("LOW", f"State file {key} corrupted: {e}")
        else:
            file_results[key] = {"exists": False}
    store("db_state_files", file_results)


def refresh_chrome_tabs():
    """Refresh all Chrome tabs in background — attaches to WinSta0/Default desktop properly."""
    if SKIP_REFRESH:
        store("chrome_refresh", {"skipped": True})
        return

    try:
        user32 = ctypes.windll.user32
        h_winsta = user32.OpenWindowStationW("WinSta0", False, 0x037F)
        if h_winsta:
            user32.SetProcessWindowStation(h_winsta)
        h_desk = user32.OpenDesktopW("Default", 0, False, 0x01FF)
        if h_desk:
            user32.SetThreadDesktop(h_desk)

        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.wintypes.BOOL, ctypes.wintypes.HWND, ctypes.wintypes.LPARAM)

        chrome_hwnds = []
        def enum_cb(hwnd, lparam):
            class_buff = ctypes.create_unicode_buffer(256)
            user32.GetClassNameW(hwnd, class_buff, 256)
            if class_buff.value == "Chrome_WidgetWin_1":
                length = user32.GetWindowTextLengthW(hwnd)
                if length > 0:
                    buff = ctypes.create_unicode_buffer(length + 1)
                    user32.GetWindowTextW(hwnd, buff, length + 1)
                    if user32.IsWindowVisible(hwnd) and "Chrome" in buff.value and not buff.value.startswith("Antigravity"):
                        chrome_hwnds.append((hwnd, buff.value))
            return True

        user32.EnumWindows(WNDENUMPROC(enum_cb), 0)

        if not chrome_hwnds:
            store("chrome_refresh", {"windows": 0, "tabs_refreshed": 0, "note": "No Chrome windows found"})
            return

        import comtypes, comtypes.client
        comtypes.CoInitialize()
        try:
            comtypes.client.GetModule("UIAutomationCore.dll")
            from comtypes.gen.UIAutomationClient import (
                CUIAutomation, IUIAutomation, TreeScope_Descendants,
                UIA_TabItemControlTypeId, UIA_ControlTypePropertyId,
                UIA_SelectionItemPatternId, IUIAutomationSelectionItemPattern,
                UIA_InvokePatternId, IUIAutomationInvokePattern, UIA_ButtonControlTypeId,
            )
            uia = comtypes.client.CreateObject(CUIAutomation, interface=IUIAutomation)
            tab_cond = uia.CreatePropertyCondition(UIA_ControlTypePropertyId, UIA_TabItemControlTypeId)
            btn_cond = uia.CreatePropertyCondition(UIA_ControlTypePropertyId, UIA_ButtonControlTypeId)

            VK_F5, KEYEVENTF_KEYUP = 0x74, 0x0002
            total_refreshed = 0
            window_details = []

            for hwnd, win_title in chrome_hwnds:
                try:
                    elem = uia.ElementFromHandle(hwnd)
                    if not elem:
                        continue
                    tabs = elem.FindAll(TreeScope_Descendants, tab_cond)
                    tab_count = tabs.Length if tabs else 0
                    if tab_count == 0:
                        continue

                    # Find reload button
                    reload_invoker = None
                    btns = elem.FindAll(TreeScope_Descendants, btn_cond)
                    if btns:
                        for b_idx in range(btns.Length):
                            b = btns.GetElement(b_idx)
                            if (b.CurrentName or "").strip().lower() in ("reload", "reload this page", "refresh"):
                                inv = b.GetCurrentPattern(UIA_InvokePatternId)
                                if inv:
                                    reload_invoker = inv.QueryInterface(IUIAutomationInvokePattern)
                                    break

                    # Collect tab elements + find original active tab
                    tab_elements = []
                    original_idx = 0
                    for t_idx in range(tab_count):
                        tab_el = tabs.GetElement(t_idx)
                        tab_elements.append(tab_el)
                        sel_pat = tab_el.GetCurrentPattern(UIA_SelectionItemPatternId)
                        if sel_pat:
                            sel_it = sel_pat.QueryInterface(IUIAutomationSelectionItemPattern)
                            if sel_it.CurrentIsSelected:
                                original_idx = t_idx

                    refreshed_in_win = 0
                    for t_idx, tab_el in enumerate(tab_elements):
                        try:
                            sel_pat = tab_el.GetCurrentPattern(UIA_SelectionItemPatternId)
                            if sel_pat:
                                sel_it = sel_pat.QueryInterface(IUIAutomationSelectionItemPattern)
                                sel_it.Select()
                                time.sleep(0.3)
                            if reload_invoker:
                                try:
                                    reload_invoker.Invoke()
                                except Exception:
                                    user32.keybd_event(VK_F5, 0, 0, 0)
                                    time.sleep(0.03)
                                    user32.keybd_event(VK_F5, 0, KEYEVENTF_KEYUP, 0)
                            else:
                                user32.keybd_event(VK_F5, 0, 0, 0)
                                time.sleep(0.03)
                                user32.keybd_event(VK_F5, 0, KEYEVENTF_KEYUP, 0)
                            refreshed_in_win += 1
                            total_refreshed += 1
                            time.sleep(0.4)  # slightly faster than 0.5
                        except Exception:
                            pass

                    # Restore original tab
                    try:
                        if original_idx < len(tab_elements):
                            orig_pat = tab_elements[original_idx].GetCurrentPattern(UIA_SelectionItemPatternId)
                            if orig_pat:
                                orig_pat.QueryInterface(IUIAutomationSelectionItemPattern).Select()
                    except Exception:
                        pass

                    window_details.append({"title": win_title, "tabs": tab_count, "refreshed": refreshed_in_win})

                except Exception:
                    pass

            store("chrome_refresh", {
                "status": "COMPLETED",
                "windows": len(chrome_hwnds),
                "tabs_refreshed": total_refreshed,
                "details": window_details
            })

            # Persist state
            state_path = os.path.join(WORKSPACE, "backend", "data", "chrome_tabs_refresh_state.json")
            os.makedirs(os.path.dirname(state_path), exist_ok=True)
            with open(state_path, "w") as f:
                json.dump({
                    "date": datetime.now().strftime("%Y-%m-%d"),
                    "timestamp": datetime.now().isoformat(),
                    "trigger_source": "MORNING_CHECK_SCRIPT",
                    "status": "COMPLETED",
                    "windows_scanned": len(chrome_hwnds),
                    "tabs_refreshed": total_refreshed,
                    "window_details": window_details,
                }, f, indent=2)

        finally:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass
            if h_desk:
                try: user32.CloseDesktop(h_desk)
                except Exception: pass

    except Exception as e:
        store("chrome_refresh", {"status": "FAILED", "error": str(e)})
        flag("LOW", f"Chrome tab refresh failed: {e}")


# ── MAIN RUNNER ───────────────────────────────────────────────────────────────

def main():
    t_start = time.time()

    if not QUIET:
        now = datetime.now().strftime("%A, %B %d, %Y — %I:%M %p")
        print(f"\n{hdr('═' * 60)}")
        print(f"{hdr('  TalentOps Morning Health Check')}")
        print(f"{hdr('  ' + now)}")
        print(f"{hdr('═' * 60)}\n")
        print("  Running all checks in parallel...\n")

    # Launch ALL checks simultaneously
    tasks = {
        "ports":     check_ports,
        "api":       check_api_endpoints,
        "processes": check_processes,
        "tasks":     check_scheduled_tasks,
        "db":        check_database_integrity,
        "chrome":    refresh_chrome_tabs,   # runs in parallel while everything else checks
        "resources": check_resource_gauges, # Supabase size + Render + Vercel + Tavily + disk
    }

    with ThreadPoolExecutor(max_workers=len(tasks)) as executor:
        futures = {executor.submit(fn): name for name, fn in tasks.items()}
        for future in as_completed(futures):
            name = futures[future]
            try:
                future.result()
            except Exception as e:
                flag("MEDIUM", f"Check '{name}' raised exception: {e}")

    elapsed = round(time.time() - t_start, 1)

    # ── Build Report ───────────────────────────────────────────────────────────
    ports   = results.get("ports", {})
    api     = results.get("api", {})
    procs   = results.get("processes", {})
    tasks_r = results.get("tasks", {})
    state_f = results.get("db_state_files", {})
    chrome  = results.get("chrome_refresh", {})
    res     = results.get("resources", {})

    # Helpers
    def p(key):   return "🟢" if procs.get(key) else "🔴"
    def a(key):   return "🟢" if api.get(key, {}).get("ok") else "🔴"
    def pt(port): return "🟢" if ports.get(port) else "🔴"

    h = api.get("health", {}).get("data", {})
    td = api.get("teams", {}).get("data", {})
    cr = api.get("chrome", {}).get("data", {})
    sen = api.get("sentinel", {}).get("data", {})

    records = h.get("components", {}).get("recruiter_store", {}).get("records", "?")

    if not QUIET:
        print(hdr("─── 1. Frontend & Backend Servers ─────────────────────"))
        print(f"  {pt(5173)} Vite Frontend     :5173   {p('node')} node process")
        print(f"  {pt(8000)} FastAPI Backend    :8000   {p('uvicorn')} uvicorn process")
        print()

        print(hdr("─── 2. API Health ──────────────────────────────────────"))
        print(f"  {a('ping')}  /ping                   {a('health')}  /health → {h.get('status','?')} | DB: {h.get('database','?')}")
        print(f"  {a('sentinel')}  Security Sentinel   uptime {sen.get('uptime_seconds','?')}s, {sen.get('active_banned_ips_count',0)} banned IPs")
        print()

        print(hdr("─── 3. Database & Data Integrity ───────────────────────"))
        print(f"  🟢  RecruiterStore     {records:,} records loaded" if isinstance(records, int) else f"  🟢  RecruiterStore     {records} records")
        teams_st = state_f.get("teams_state", {})
        chrome_st = state_f.get("chrome_state", {})
        print(f"  {'🟢' if teams_st.get('status') in ('COMPLETED','RUNNING') else '🟡'}  Teams state        {teams_st.get('status','?')} ({teams_st.get('date','?')})")
        print(f"  {'🟢' if chrome_st.get('status') == 'COMPLETED' else '🟡'}  Chrome state       {chrome_st.get('status','?')} ({chrome_st.get('date','?')})")
        print()

        print(hdr("─── 4. Autonomous Engines & Sentinel ───────────────────"))
        print(f"  {p('supervisor')} OS Supervisor          {p('scout')} Desktop Scout (×{len(procs.get('scout',[]))} nodes)")
        sentinel_ok = api.get("sentinel", {}).get("ok", False)
        print(f"  {'🟢' if sentinel_ok else '🔴'} Engine Immunity Sentinel   {'operational' if sentinel_ok else 'NOT responding'}")
        for name, state in tasks_r.items():
            if isinstance(state, str):
                print(f"  🟢 Scheduled Task: {name} → {state}")
        print()

        print(hdr("─── 5. Email Intelligence Gate ─────────────────────────"))
        staged   = td.get("candidates_staged", "?")
        promoted = td.get("candidates_promoted", "?")
        last_p   = td.get("last_person_collected", "?")
        print(f"  🟢  Staged today:    {staged}  |  Promoted: {promoted}")
        print(f"  🟢  Last collected:  {last_p}")
        print()

        print(hdr("─── 6. Desktop Workstation Apps ────────────────────────"))
        print(f"  {p('vitel')}  Vitel Global (Softphone)")
        print(f"  {p('outlook')}  Microsoft Outlook")
        print(f"  {p('teams')}  Microsoft Teams")
        print()

        print(hdr("─── 7. Teams Daily Collection ──────────────────────────"))
        is_wkday = td.get("is_weekday", False)
        t_status = td.get("status", "?")
        print(f"  {'🟢' if t_status in ('COMPLETED','RUNNING') else '🟡'}  Status: {t_status}  |  Weekday: {'Yes' if is_wkday else 'No (Weekend)'}")
        print(f"      Messages scanned: {td.get('messages_scanned','?')}  |  Trigger: {td.get('trigger_source','?')}")
        print()

        print(hdr("─── 8. Chrome Tabs Wakeup & Refresh ────────────────────"))
        if chrome.get("skipped"):
            print(f"  ⏭️   Skipped (--no-refresh flag)")
        elif chrome.get("status") == "COMPLETED":
            print(f"  🟢  Refreshed {chrome.get('tabs_refreshed',0)} tabs across {chrome.get('windows',0)} window(s)  ✓")
            for wd in chrome.get("details", []):
                print(f"      └─ \"{wd.get('title','?')[:55]}\" — {wd.get('refreshed',0)}/{wd.get('tabs',0)} tabs")
        elif chrome.get("windows", 0) == 0:
            print(f"  🟡  No Chrome windows detected on screen")
        else:
            print(f"  🔴  Refresh failed: {chrome.get('error','unknown')}")
        print()

        print(hdr("─── 9. Resource Gauges (Monthly Quota Health) ──────────"))
        # Vercel + Render live site
        v   = res.get("vercel", {})
        r_bk= res.get("render", {})
        v_icon = "🟢" if v.get("status") == 200 else "🔴"
        r_down = r_bk.get("status") not in (200, "200")
        r_cold = r_bk.get("cold_start", False)
        r_icon = "🔴" if r_down else ("🟡" if r_cold else "🟢")
        print(f"  {v_icon}  Vercel frontend    talentops.vercel.app  {v.get('ms','?')}ms")
        render_note = f"DOWN — {r_bk.get('error','?')}" if r_down else (f"cold-start {r_bk.get('ms')}ms" if r_cold else f"{r_bk.get('ms','?')}ms")
        print(f"  {r_icon}  Render API backend talentopsai-1.onrender.com  {render_note}")

        # Supabase DB gauge
        db_r = res.get("db", {})
        if "mb" in db_r:
            db_mb  = db_r["mb"]
            db_pct = db_r["pct"]
            bar    = "█" * int(db_pct / 5) + "░" * (20 - int(db_pct / 5))
            db_icon= "🔴" if db_pct >= 80 else ("🟡" if db_pct >= 60 else "🟢")
            print(f"  {db_icon}  Supabase DB  [{bar}] {db_mb} MB / 500 MB ({db_pct}%)")
            print(f"      staging rows: {db_r.get('staging_rows','?'):,}  |  pending: {db_r.get('pending_rows','?'):,}")
        else:
            print(f"  🟡  Supabase DB: {db_r.get('error','unavailable')}")

        # Tavily budget
        tv = res.get("tavily", {})
        if "calls_today" in tv:
            exhausted = tv.get("exhausted_keys", 0)
            calls     = tv.get("calls_today", 0)
            keys_ok   = 35 - exhausted
            tv_icon   = "🔴" if exhausted >= 30 else ("🟡" if exhausted >= 15 else "🟢")
            print(f"  {tv_icon}  Tavily budget      {calls} calls today  |  {keys_ok}/35 keys available  |  cap: 28/key/day")
        else:
            print(f"  🟢  Tavily budget      No calls logged today yet")

        # Orphan .tmp files
        orphans = res.get("orphan_tmps", [])
        if isinstance(orphans, list) and orphans:
            total_mb = sum(o.get("size_mb", 0) for o in orphans)
            print(f"  🟡  Orphaned .tmp      {len(orphans)} files ({total_mb:.0f} MB) — run: python resource_guardian.py --cleanup")
        else:
            print(f"  🟢  Orphaned .tmp      None")
        print()

        # ── Issues summary ─────────────────────────────────────────────────────
        print(hdr("─── 10. Issues & Anomalies ─────────────────────────────"))
        if not issues:
            print(f"  🟢  No issues detected — all systems nominal")
        else:
            for sev, msg in sorted(issues, key=lambda x: ["HIGH","MEDIUM","LOW"].index(x[0])):
                icon = "🔴" if sev == "HIGH" else ("🟡" if sev == "MEDIUM" else "🔵")
                print(f"  {icon}  [{sev}] {msg}")
        print()

        # ── Footer ─────────────────────────────────────────────────────────────
        score = "🟢 ALL SYSTEMS GO" if not any(s == "HIGH" for s, _ in issues) else "🔴 ACTION REQUIRED"
        print(hdr("═" * 60))
        print(f"  {score}   ⏱  Completed in {BOLD}{elapsed}s{RESET}")
        print(hdr("═" * 60))
        print()

    else:
        # Quiet / CI mode — single-line summary
        highs = sum(1 for s, _ in issues if s == "HIGH")
        meds  = sum(1 for s, _ in issues if s == "MEDIUM")
        print(f"TalentOps Health: {'OK' if highs==0 else 'FAIL'} | {elapsed}s | records={records} | HIGH={highs} MEDIUM={meds}")

    return 1 if any(s == "HIGH" for s, _ in issues) else 0


if __name__ == "__main__":
    sys.exit(main())
