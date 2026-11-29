// Builds the SuperCha Remote APK straight from the Android build-tools: no Gradle, no downloads.
//   node android/build-apk.cjs        -> release/SuperCha-Remote-<version>.apk
// SDK: $ANDROID_HOME / $ANDROID_SDK_ROOT, else ~/knote-android-sdk (shared with the Knote project).
// Needs a JDK on PATH (javac, keytool). The signing key is created once in android/keystore/
// (git-ignored) and reused, so new APKs install over old ones.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const HERE = __dirname;
const OUT = path.join(HERE, 'build');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const WIN = process.platform === 'win32';

const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(os.homedir(), 'knote-android-sdk'), path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk')]
  .find((p) => p && fs.existsSync(path.join(p, 'build-tools')));
if (!sdk) throw new Error('Android SDK not found (set ANDROID_HOME)');
const newest = (dir) => fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
const BT = path.join(sdk, 'build-tools', newest(path.join(sdk, 'build-tools')));
const PLATFORM = path.join(sdk, 'platforms', newest(path.join(sdk, 'platforms')));
const ANDROID_JAR = path.join(PLATFORM, 'android.jar');
const tool = (name) => path.join(BT, WIN ? (['d8', 'apksigner'].includes(name) ? `${name}.bat` : `${name}.exe`) : name);

function run(cmd, args, opts = {}) {
  const bat = cmd.endsWith('.bat');
  // .bat files need a shell on Windows; arguments here are our own paths and flags.
  const quoted = bat ? args.map((a) => (/[\s"]/.test(a) ? `"${a}"` : a)) : args;
  return execFileSync(bat ? `"${cmd}"` : cmd, quoted, { stdio: ['ignore', 'pipe', 'inherit'], shell: bat, ...opts }).toString();
}
const files = (dir, ext) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name), ext) : e.name.endsWith(ext) ? [path.join(dir, e.name)] : []);

// version: 0.2.0 -> name "0.2.0", code 2000 (major*1e6 + minor*1e3 + patch)
const [maj, min, pat] = pkg.version.split('.').map(Number);
const versionCode = String(maj * 1e6 + min * 1e3 + pat);

console.log(`SDK ${sdk}\nbuild-tools ${path.basename(BT)}, platform ${path.basename(PLATFORM)}`);
fs.rmSync(OUT, { recursive: true, force: true });
for (const d of ['gen', 'classes', 'dex']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

// 1. resources + manifest
run(tool('aapt2'), ['compile', '--dir', path.join(HERE, 'res'), '-o', path.join(OUT, 'res.zip')]);
run(tool('aapt2'), ['link', '-o', path.join(OUT, 'base.apk'), '-I', ANDROID_JAR, '--manifest', path.join(HERE, 'AndroidManifest.xml'),
  '--java', path.join(OUT, 'gen'), '--min-sdk-version', '24', '--target-sdk-version', '34',
  '--version-code', versionCode, '--version-name', pkg.version, path.join(OUT, 'res.zip')]);

// 2. Java -> classes -> dex
const sources = [...files(path.join(HERE, 'src'), '.java'), ...files(path.join(OUT, 'gen'), '.java')];
run('javac', ['--release', '17', '-nowarn', '-encoding', 'UTF-8', '-classpath', ANDROID_JAR, '-d', path.join(OUT, 'classes'), ...sources]);
run(tool('d8'), ['--release', '--min-api', '24', '--lib', ANDROID_JAR, '--output', path.join(OUT, 'dex'), ...files(path.join(OUT, 'classes'), '.class')]);

// 3. put classes.dex into the APK, align, sign
run(path.join(BT, WIN ? 'aapt.exe' : 'aapt'), ['add', path.join(OUT, 'base.apk'), 'classes.dex'], { cwd: path.join(OUT, 'dex') });
run(tool('zipalign'), ['-p', '-f', '4', path.join(OUT, 'base.apk'), path.join(OUT, 'aligned.apk')]);

const ksDir = path.join(HERE, 'keystore');
const ks = path.join(ksDir, 'supercha-remote.jks');
const ksProps = path.join(ksDir, 'keystore.properties');
if (!fs.existsSync(ks)) {
  fs.mkdirSync(ksDir, { recursive: true });
  const pass = crypto.randomBytes(18).toString('base64url');
  run('keytool', ['-genkeypair', '-keystore', ks, '-alias', 'supercha', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000',
    '-storepass', pass, '-keypass', pass, '-dname', 'CN=SuperCha Remote']);
  fs.writeFileSync(ksProps, `password=${pass}\n`);
  console.log('created signing key', ks);
}
const pass = /password=(.*)/.exec(fs.readFileSync(ksProps, 'utf8'))[1].trim();
const apk = path.join(ROOT, 'release', `SuperCha-Remote-${pkg.version}.apk`);
fs.mkdirSync(path.dirname(apk), { recursive: true });
run(tool('apksigner'), ['sign', '--ks', ks, '--ks-key-alias', 'supercha', '--ks-pass', `pass:${pass}`, '--key-pass', `pass:${pass}`, '--out', apk, path.join(OUT, 'aligned.apk')]);
run(tool('apksigner'), ['verify', apk]);
console.log(`APK ${apk} (${(fs.statSync(apk).size / 1024).toFixed(0)} KB, version ${pkg.version} / ${versionCode})`);
