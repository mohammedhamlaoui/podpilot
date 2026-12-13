"""Run locally from an interactive terminal with your server SSH identity."""
import argparse
import getpass
import json
import subprocess
import sys
import webbrowser

parser = argparse.ArgumentParser()
parser.add_argument("host")
parser.add_argument("app_id")
parser.add_argument("--identity", required=True)
args = parser.parse_args()
if not sys.stdin.isatty():
    sys.exit("Use an interactive terminal.")
secret = getpass.getpass("Pinterest App secret key (hidden): ").strip()
remote = """sudo -n docker exec -i deploy-api-1 python -c "import json,sys; from app.services.pinterest_oauth import begin; print(begin(*json.load(sys.stdin)))" """
result = subprocess.run(["ssh", "-T", "-o", "StrictHostKeyChecking=yes", "-i", args.identity,
                         args.host, remote], input=json.dumps([args.app_id, secret]),
                        capture_output=True, text=True, timeout=40)
url = result.stdout.strip()
if result.returncode or not url.startswith("https://www.pinterest.com/oauth/?"):
    sys.exit("Unable to start OAuth. Check SSH, app ID and key.")
if not webbrowser.open(url):
    sys.exit("Unable to launch the default browser. Retry in a desktop session.")
print("Approve the Pinterest request in your browser within 10 minutes.")
