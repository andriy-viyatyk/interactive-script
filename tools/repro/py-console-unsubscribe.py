#!/usr/bin/env python3
"""Exercise Python console unsubscribe and synchronous callback feedback."""
import sys
import threading
import time

from interactive_script_py import ui

log_count = 0
error_count = 0
log_seen = threading.Event()
error_seen = threading.Event()


def on_log(message: str) -> None:
    global log_count
    log_count += 1
    print("feedback from stdout callback", file=sys.stderr, flush=True)
    log_seen.set()


def on_error(message: str) -> None:
    global error_count
    error_count += 1
    print("feedback from stderr callback", flush=True)
    error_seen.set()


unsubscribe_log = ui.on.console_log(on_log)
unsubscribe_error = ui.on.console_error(on_error)
print("trigger stdout callback", flush=True)
print("trigger stderr callback", file=sys.stderr, flush=True)

if not log_seen.wait(5) or not error_seen.wait(5):
    ui.error("Timed out waiting for console callbacks")

unsubscribe_log()
unsubscribe_error()
unsubscribe_log()
unsubscribe_error()
print("printed AFTER unsubscribe", flush=True)
# stderr is a separate pipe from the stdout command stream: give the host time to process off.console.error first.
time.sleep(0.2)
print("printed stderr AFTER unsubscribe", file=sys.stderr, flush=True)
time.sleep(0.2)
ui.log(f"callback counts: stdout={log_count}, stderr={error_count}")
