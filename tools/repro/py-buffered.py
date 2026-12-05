# Plain print() progress messages from a Python script are block-buffered when stdout is a pipe.
import time
for i in range(3):
    print(f"step {i} done at t={i*1.5:.1f}s")
    time.sleep(1.5)
