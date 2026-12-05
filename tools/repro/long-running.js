// A script that keeps running and writes a heartbeat file, so we can see whether Stop really ends it.
const fs = require("fs");
const path = require("path");
const beat = path.join(__dirname, "heartbeat-js.txt");
console.log("pid " + process.pid);
setInterval(() => fs.writeFileSync(beat, String(Date.now())), 200);
