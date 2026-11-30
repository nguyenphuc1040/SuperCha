const { execFile } = require('node:child_process');

function git(cwd, args, options = {}) {
  return new Promise((resolve) => execFile('git', ['-c','core.quotepath=false',...args], {
    cwd, windowsHide: true, timeout: 30000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...options.env },
  }, (error, stdout, stderr) => resolve({ ok: !error, stdout: stdout || '', stderr: stderr || error?.message || '' })));
}
async function checked(cwd, args, options) {
  const result = await git(cwd, args, options);
  if (!result.ok) throw new Error(result.stderr || `Git failed: ${args[0]}`);
  return result.stdout.trim();
}
module.exports = { git, checked };
