// Process helpers shared by every module that launches programs.
const os = require('node:os');
const cp = require('node:child_process');
const spawn = require('cross-spawn');

/** Run a command to completion and capture its output. Never throws. */
function execCapture(command, args, { cwd = os.tmpdir(), input = null, timeout = 60000, env = {} } = {}) {
  return new Promise((resolve) => {
    let stdout = '', stderr = '';
    let child;
    try { child = spawn(command, args, { cwd, windowsHide: true, env: { ...process.env, ...env, NO_COLOR: '1' } }); }
    catch (err) { resolve({ code: -1, stdout, stderr: err.message }); return; }
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: err.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}

/** Full path of a command on PATH, or null. */
function which(command) {
  return new Promise((resolve) => {
    const probe = process.platform === 'win32' ? 'where' : 'which';
    const p = cp.spawn(probe, [command], { windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve(null));
    p.on('close', (code) => resolve(code === 0 ? out.split(/\r?\n/)[0].trim() : null));
  });
}

/** Kill a child and everything it started. */
function killTree(child) {
  if (process.platform === 'win32') cp.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
}

/** Open a visible PowerShell window running `command` (installers and logins are interactive). */
function openTerminal(command, cwd = os.homedir()) {
  const child = cp.spawn('powershell.exe', ['-NoExit', '-NoProfile', '-Command', command], {
    cwd, detached: true, stdio: 'ignore', windowsHide: false,
  });
  child.unref();
}

module.exports = { execCapture, which, killTree, openTerminal };
