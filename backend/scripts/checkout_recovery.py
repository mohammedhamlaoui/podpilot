"""One worker per deployment. Run with python -m scripts.checkout_recovery."""
import time
from app.api.recovery import ready, run, migrate

if __name__ == "__main__":
    migrate()
    while True:
        try:
            if ready():
                run()
        except Exception as error:
            print("Recovery cycle failed:", type(error).__name__, flush=True)
        time.sleep(60)
