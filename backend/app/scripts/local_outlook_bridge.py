import os
import time
import requests
import win32com.client
import pythoncom
import logging
import argparse
import sys
import json
import threading
import uvicorn
from outlook_local_server import app as local_api_app

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s'
)
logger = logging.getLogger("OutlookBridge")

BRIDGE_VERSION = "2.0.0"

class BridgeState:
    def __init__(self):
        self.uptime_start = time.time()
        self.consecutive_errors = 0
        self.last_heartbeat = 0
        self.auth_token = None

def get_auth_token(base_url, email, password):
    logger.info(f"Authenticating as {email}...")
    try:
        # Check standard auth routes in case there is a prefix
        res = requests.post(f"{base_url}/auth/login", json={"email": email, "password": password}, timeout=10)
        if res.status_code == 404:
            res = requests.post(f"{base_url}/api/v1/auth/login", json={"email": email, "password": password}, timeout=10)
            
        if res.status_code == 200:
            token = res.json().get("token")
            logger.info("Authentication successful.")
            return token
        else:
            logger.error(f"Authentication failed: HTTP {res.status_code} - {res.text}")
            return None
    except Exception as e:
        logger.error(f"Authentication network error: {e}")
        return None

def get_auth_token_bypass(base_url, email):
    logger.info(f"Authenticating via dev bypass for {email}...")
    try:
        res = requests.post(f"{base_url}/api/bridge/auth-bypass", json={"email": email}, timeout=10)
        if res.status_code == 200:
            token = res.json().get("token")
            logger.info("Dev authentication successful.")
            return token
        else:
            logger.error(f"Dev authentication failed: HTTP {res.status_code} - {res.text}")
            return None
    except Exception as e:
        logger.error(f"Authentication network error: {e}")
        return None

def send_email_via_outlook(task, outlook, target_account=None):
    """Sends a single email using the provided Outlook application instance."""
    try:
        mail = outlook.CreateItem(0) # 0 = olMailItem
        from_email = task.get("from_email")
        
        # 1. Match configured Outlook accounts to from_email if not already passed
        matching_account = target_account
        if not matching_account and from_email:
            try:
                for acc in outlook.Session.Accounts:
                    if acc.SmtpAddress and acc.SmtpAddress.lower() == str(from_email).lower():
                        matching_account = acc
                        break
            except Exception:
                pass

        if matching_account:
            mail.SendUsingAccount = matching_account
            
        # 2. NEVER set SentOnBehalfOfName for external Gmail/Yahoo/personal domains.
        # Setting SentOnBehalfOfName on an account without delegated Exchange permissions
        # causes Outlook/Exchange to stamp 'outlook_[HEX]@outlook.com on behalf of ...'.
        # Only set SentOnBehalfOfName if the account domain matches from_email domain (delegated mailbox).
        if from_email and matching_account:
            try:
                account_addr = str(getattr(matching_account, 'SmtpAddress', ''))
                account_domain = account_addr.split('@')[-1].lower() if '@' in account_addr else ""
                from_domain = str(from_email).split('@')[-1].lower() if '@' in str(from_email) else ""
                if account_domain and account_domain == from_domain and str(from_email).lower() != account_addr.lower():
                    mail.SentOnBehalfOfName = str(from_email)
            except Exception:
                pass

        # 3. Always add ReplyRecipients so replies cleanly route to the desired address
        if from_email and not str(from_email).lower().startswith("outlook_"):
            try:
                mail.ReplyRecipients.Add(str(from_email))
            except Exception:
                pass

        mail.To = task.get("to_email", "")
        mail.Subject = task.get("subject", "")
        mail.HTMLBody = task.get("html_body", "")
        mail.Send()
        return True, None
    except Exception as e:
        return False, str(e)

def post_results(base_url, token, results):
    """Report a chunk of send results back to the backend."""
    try:
        headers = {"Authorization": f"Bearer {token}"}
        post_res = requests.post(f"{base_url}/api/bridge/results", json={"results": results}, headers=headers, timeout=15)
        
        # Try without /api if 404
        if post_res.status_code == 404:
            post_res = requests.post(f"{base_url}/bridge/results", json={"results": results}, headers=headers, timeout=15)
            
        if post_res.status_code == 200:
            logger.info(f"Reported results for {len(results)} email(s).")
            return True
        else:
            logger.error(f"Failed to report results: HTTP {post_res.status_code} - {post_res.text}")
            return False
    except Exception as e:
        logger.error(f"Network error reporting results: {e}")
        return False

def run_inner_loop(base_url, token, state):
    # Initialize COM for the main thread
    pythoncom.CoInitialize()

    try:
        outlook = win32com.client.Dispatch("Outlook.Application")
        namespace = outlook.GetNamespace("MAPI")
        logger.info("Successfully connected to local Outlook application.")
    except Exception as e:
        logger.error(f"Failed to connect to Outlook: {e}")
        logger.error("Please ensure Microsoft Outlook is installed and configured on this machine.")
        # Return False to trigger supervisor retry logic with backoff
        return False

    heartbeat_interval = 30  # Egress-safe heartbeat (Rule 13)
    headers = {"Authorization": f"Bearer {token}"}
    
    # 0. Verify Isolation - Check if local Outlook matches backend OAuth connected email
    target_email = None
    target_account = None
    try:
        status_res = requests.get(f"{base_url}/api/bridge/status", headers=headers, timeout=10)
        if status_res.status_code == 200:
            target_email = status_res.json().get("connected_email")
    except Exception as e:
        logger.warning(f"Could not fetch connected email from backend: {e}")
        
    if target_email:
        logger.info(f"Backend expects emails to be sent from: {target_email}")
        found = False
        try:
            accounts = list(namespace.Accounts)
            for account in accounts:
                if account.SmtpAddress.lower() == target_email.lower():
                    target_account = account
                    found = True
                    logger.info(f"Verified local Outlook account matches: {target_email}")
                    break
            if not found and accounts:
                # If /api/bridge/status fell back to the user's TalentOps login Gmail,
                # use the active logged-in Outlook Classic account on this PC.
                target_account = accounts[0]
                logger.info(f"Using active local Outlook account: {target_account.SmtpAddress}")
            elif not found:
                logger.error("CRITICAL: No email accounts found in local Outlook Classic.")
                return False
        except Exception as e:
            logger.warning(f"Could not iterate Outlook accounts for verification: {e}")

    while True:
        # 1. Heartbeat
        current_time = time.time()
        if current_time - state.last_heartbeat >= heartbeat_interval:
            try:
                payload = {
                    "uptime_seconds": int(current_time - state.uptime_start),
                    "consecutive_errors": state.consecutive_errors,
                    "version": BRIDGE_VERSION,
                    "diagnostics_json": json.dumps({"status": "running"})
                }
                res = requests.post(f"{base_url}/api/bridge/heartbeat", json=payload, headers=headers, timeout=15)
                if res.status_code == 404:
                    res = requests.post(f"{base_url}/bridge/heartbeat", json=payload, headers=headers, timeout=15)
                    
                if res.status_code == 200:
                    state.last_heartbeat = current_time
                elif res.status_code in [401, 403]:
                    logger.error("Authentication expired or invalid. Exiting to re-authenticate.")
                    return "REAUTH"
                else:
                    logger.warning(f"Heartbeat failed with status: {res.status_code}")
            except Exception as e:
                logger.warning(f"Heartbeat network error: {e}")

        # 2. Fetch Tasks
        full_batch = False
        tasks = []
        try:
            res = requests.get(f"{base_url}/api/bridge/tasks", headers=headers, timeout=15)
            if res.status_code == 404:
                res = requests.get(f"{base_url}/bridge/tasks", headers=headers, timeout=15)
                
            if res.status_code == 200:
                data = res.json()
                tasks = data.get("tasks", [])
                full_batch = len(tasks) >= 200
                if tasks:
                    logger.info(f"Received {len(tasks)} tasks to send.")
                    results = []
                    for task in tasks:
                        logger.info(f"Sending to {task.get('to_email')}...")
                        success, error = send_email_via_outlook(task, outlook, target_account)
                        
                        if not success:
                            state.consecutive_errors += 1
                            logger.error(f"Failed to send email via Outlook: {error}")
                            # If we hit RPC errors or server unavailable, the COM object is dead
                            if "RPC server is unavailable" in error or "disconnected" in error.lower() or state.consecutive_errors >= 3:
                                logger.error("Detected critical COM failure or too many consecutive errors. Restarting COM bridge...")
                                return "RESTART_COM"
                        else:
                            state.consecutive_errors = 0
                            
                        res_obj = {
                            "log_id": task["log_id"],
                            "success": success
                        }
                        if error is not None:
                            res_obj["error"] = error
                        results.append(res_obj)

                        if len(results) >= 25:
                            post_results(base_url, token, results)
                            results = []

                    if results:
                        post_results(base_url, token, results)
            elif res.status_code in [401, 403]:
                logger.error("Authentication expired or invalid. Exiting to re-authenticate.")
                return "REAUTH"
            else:
                logger.warning(f"Failed to fetch tasks: HTTP {res.status_code}")
        except Exception as e:
            logger.warning(f"Network error fetching tasks: {e}")

        if not full_batch:
            time.sleep(1.0 if len(tasks) > 0 else 10.0)  # Egress-safe idle polling (Rule 13)

def start_local_api():
    logger.info("Starting local outlook API server on port 8080...")
    uvicorn.run(local_api_app, host="127.0.0.1", port=8080, log_level="warning")

def main():
    parser = argparse.ArgumentParser(description="TalentOps AI - Local Outlook Bridge")
    parser.add_argument("--api-url", default="https://talentopsai-1.onrender.com", help="The backend API URL")
    parser.add_argument("--email", required=False, help="User email to authenticate")
    parser.add_argument("--password", required=False, help="User password to authenticate")
    args = parser.parse_args()

    base_url = args.api_url.rstrip("/")
    config_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".bridge_config.json")
    saved_config = {}
    if os.path.exists(config_file):
        try:
            with open(config_file, "r", encoding="utf-8") as f:
                saved_config = json.load(f) or {}
        except Exception:
            saved_config = {}

    if saved_config.get("api_url") and args.api_url == "https://talentopsai-1.onrender.com":
        base_url = str(saved_config["api_url"]).rstrip("/")

    logger.info(f"Starting Local Outlook Bridge v{BRIDGE_VERSION} against {base_url}")
    
    # Start the local API server in a daemon thread
    api_thread = threading.Thread(target=start_local_api, daemon=True)
    api_thread.start()
    
    state = BridgeState()
    config_token_used = False

    # Load pre-configured scoped login key (no password stored anywhere)
    if not args.email and saved_config.get("email"):
        args.email = str(saved_config["email"]).strip()
    if saved_config.get("token") and not args.password:
        state.auth_token = str(saved_config["token"]).strip()
        config_token_used = True
        logger.info(f"Auto-connected using your personal helper key for {args.email or 'your account'} (no password needed).")

    # Supervisor Loop
    while True:
        try:
            if not state.auth_token:
                if not args.email:
                    args.email = input("Enter your TalentOps login email: ").strip()
                    try:
                        saved_config["email"] = args.email
                        with open(config_file, "w", encoding="utf-8") as f:
                            json.dump(saved_config, f)
                    except Exception:
                        pass

                if not args.password and sys.stdin.isatty():
                    import getpass
                    print("Tip: Characters are hidden while typing your password. Just type or right-click to paste, then press Enter.")
                    args.password = getpass.getpass(f"Enter your TalentOps login password for {args.email}: ")

                if args.password:
                    state.auth_token = get_auth_token(base_url, args.email, args.password)
                else:
                    state.auth_token = get_auth_token_bypass(base_url, args.email)
                    
                if not state.auth_token:
                    logger.error("Could not obtain auth token. Retrying in 10 seconds...")
                    time.sleep(10)
                    continue

            logger.info("Initializing Bridge Runner...")
            status = run_inner_loop(base_url, state.auth_token, state)

            if status == "REAUTH":
                state.auth_token = None
                if config_token_used:
                    config_token_used = False
                    saved_config.pop("token", None)
                    try:
                        with open(config_file, "w", encoding="utf-8") as f:
                            json.dump(saved_config, f)
                    except Exception:
                        pass
                    logger.warning("Your Outlook Helper login key expired. Download a fresh helper from TalentOps Settings, or sign in below.")
                time.sleep(2)
            elif status == "RESTART_COM":
                logger.info("Cooling down for 5 seconds before COM restart...")
                time.sleep(5)
            else:
                # E.g. COM dispatch failed on startup
                time.sleep(10)

        except KeyboardInterrupt:
            logger.info("Shutting down Local Outlook Bridge gracefully.")
            sys.exit(0)
        except Exception as e:
            logger.error(f"Supervisor caught unexpected error: {e}")
            time.sleep(10)

if __name__ == "__main__":
    main()
