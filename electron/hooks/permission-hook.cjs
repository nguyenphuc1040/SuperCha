#!/usr/bin/env node
// Claude Code PreToolUse hook. Forwards the tool call to the SuperCha app and
// waits for the user's decision. Exits quietly (no decision) when SuperCha is
// not the parent, so normal permission rules apply.
const http = require('node:http');

const port = process.env.SUPERCHA_PORT;
const token = process.env.SUPERCHA_TOKEN;

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  if (!port || !token) process.exit(0);
  let hook;
  try { hook = JSON.parse(input); } catch { process.exit(0); }

  const body = JSON.stringify({ runId: process.env.SUPERCHA_RUN_ID, agentName: process.env.SUPERCHA_AGENT, hook });
  const req = http.request({
    host: '127.0.0.1', port, path: '/permission', method: 'POST',
    headers: { 'content-type': 'application/json', 'x-supercha-token': token, 'content-length': Buffer.byteLength(body) },
  }, (res) => {
    let data = '';
    res.on('data', (d) => (data += d));
    res.on('end', () => {
      let r;
      try { r = JSON.parse(data); } catch { process.exit(0); }
      if (!r || r.decision === 'passthrough') process.exit(0);
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: r.decision === 'allow' ? 'allow' : 'deny',
          permissionDecisionReason: r.reason || '',
        },
      }));
      process.exit(0);
    });
  });
  req.on('error', () => process.exit(0));
  req.end(body);
});
