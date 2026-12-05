#!/bin/sh
# On macOS/Linux, child_process.spawn(cmd, args, { shell: true }) runs: /bin/sh -c '<cmd> <args joined by spaces>'.
# RunningProcess.run() builds  "node" "<filePath>"  (double quotes only), so $(...), `...` and $VAR in a file name are expanded.
FILE='/home/user/scripts/report-$(echo INJECTED-COMMAND-RAN).js'
/bin/sh -c "\"echo\" \"$FILE\""
FILE2='/home/user/scripts/price_$HOME.py'
/bin/sh -c "\"echo\" \"$FILE2\""
