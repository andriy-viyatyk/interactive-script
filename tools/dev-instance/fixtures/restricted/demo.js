const readline = require('node:readline');

function send(command, data, commandId) {
  process.stdout.write(`[>-command-<] ${JSON.stringify({ command, commandId, data })}\n`);
}

send('log.log', 'Restricted workspace fixture is running.');
send('input.confirm', { message: 'Script-owned dialog: continue?', buttons: ['Continue', 'Stop'] }, 'restricted-script-confirm');

const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', (line) => send('log.log', `stdin: ${line}`));

// Keep the process alive until the test instance stops it.
setInterval(() => {}, 60_000);
