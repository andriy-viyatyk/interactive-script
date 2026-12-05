# Same as long-running.js, for Python.
import os, time, pathlib
beat = pathlib.Path(__file__).with_name("heartbeat-py.txt")
print("pid", os.getpid(), flush=True)
while True:
    beat.write_text(str(time.time()))
    time.sleep(0.2)
