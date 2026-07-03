// index.js (Super DEBUG)
// Menambahkan logging mendetail untuk melacak proses bootstrap.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { execSync } = require('child_process');

// --- Logger (akan di-set oleh main.js) ---
let logFile;
let userDataDirForLog;
function getLogFile() {
    if (logFile) return logFile;
    if (!userDataDirForLog) return null;
    try {
        const logDir = path.join(userDataDirForLog, 'logs');
        logFile = path.join(logDir, 'main.log');
        return logFile;
    } catch {
        return null;
    }
}
const log = (...a) => {
    const lf = getLogFile();
    const msg = `[${new Date().toISOString()}] [secure-store/index.js] ${a.join(' ')}\n`;
    console.log('[secure-store/index.js]', ...a);
    if (lf) { try { fs.appendFileSync(lf, msg); } catch {} }
};

const KEYTAR_SERVICE = 'secure-store-key-v1';
const KEYTAR_ACCOUNT = 'install-key';

async function getInstallKeyFromKeytar() {
    try {
        const keytar = require('keytar');
        let key = await keytar.getPassword(KEYTAR_SERVICE, KEYTAR_ACCOUNT);
        if (!key) {
            // Generate a brand new cryptographically secure key and save it to Credential Manager
            key = crypto.randomBytes(32).toString('hex');
            await keytar.setPassword(KEYTAR_SERVICE, KEYTAR_ACCOUNT, key);
        }
        return Buffer.from(key, 'hex');
    } catch (e) {
        log('[SECURE-STORE] Keytar error/not-found, falling back to file-based key:', e.message);
        return null;
    }
}

function setRestrictivePermissions(filePath) {
    if (process.platform === 'win32') {
        try {
            const username = process.env.USERNAME || os.userInfo().username;
            // icacls file: disable inheritance and grant full access ONLY to current user
            const cmd = `icacls "${filePath}" /inheritance:r /grant:r "${username}:(F)"`;
            execSync(cmd, { stdio: 'ignore' });
            log(`NTFS permissions locked down for file: ${filePath} to user: ${username}`);
        } catch (e) {
            log('[SECURE-STORE] Failed to set NTFS permissions via icacls:', e.message);
        }
    } else {
        try {
            fs.chmodSync(filePath, 0o600);
        } catch (e) {}
    }
}


// Lokasi data user
let userDataDir;
function setUserDataDir(dir) {
    userDataDir = dir;
    userDataDirForLog = dir; // Set ini agar logger bisa menemukan path log
}


const EMBED_PATH = path.join(__dirname, 'embed.enc');
let CACHE_PATH; // Akan di-set setelah userDataDir di-set

function deriveBootstrapKey() {
  log('Menjalankan deriveBootstrapKey...');
  return crypto.hkdfSync('sha256', Buffer.from('bootstrap-salt-v1'), Buffer.alloc(0), Buffer.from('bootstrap'), 32);
}

function decAesGcm(key, encBuf) {
  log('Mencoba mendekripsi buffer (decAesGcm)...');
  const iv  = encBuf.slice(0, 12);
  const tag = encBuf.slice(encBuf.length - 16);
  const ct  = encBuf.slice(12, encBuf.length - 16);
  const dec = crypto.createDecipheriv('aes-256-gcm', key, iv);
  dec.setAuthTag(tag);
  const result = Buffer.concat([dec.update(ct), dec.final()]);
  log('Dekripsi berhasil.');
  return result;
}

function encAesGcm(key, pt) {
  log('Mencoba mengenkripsi buffer (encAesGcm)...');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  const result = Buffer.concat([iv, ct, tag]);
  log('Enkripsi berhasil.');
  return result;
}

async function bootstrapIfNeeded(getInstallKey) {
  log('Memulai fungsi bootstrapIfNeeded.');
  if (!userDataDir) throw new Error('userDataDir belum di-set di secure-store!');
  CACHE_PATH = path.join(userDataDir, 'secrets', 'config.cache.enc');
  log(`Path target untuk cache: ${CACHE_PATH}`);

  const lockPath = path.join(userDataDir, 'secrets', '.bootstrap.lock');
  let lockFd;
  try {
    lockFd = fs.openSync(lockPath, 'wx'); // 'wx' flag fails if lock file already exists
  } catch (e) {
    log('[SECURE-STORE] bootstrap locked by other process, skipping');
    return;
  }

  try {
    if (fs.existsSync(CACHE_PATH)) {
        log('config.cache.enc sudah ada. Melewatkan bootstrap.');
        return;
    }
    if (!fs.existsSync(EMBED_PATH)) {
        log('[FATAL-BOOTSTRAP] embed.enc tidak ditemukan!');
        throw new Error('embed.enc not found');
    }
    log('config.cache.enc tidak ada, dan embed.enc ditemukan. Memulai proses bootstrap...');

    const embed = fs.readFileSync(EMBED_PATH);
    log('Berhasil membaca embed.enc.');

    const bootstrapKey = deriveBootstrapKey();
    log('Berhasil membuat bootstrapKey.');

    const plain = decAesGcm(bootstrapKey, embed);
    log('Berhasil mendekripsi embed.enc menjadi data plaintext.');

    // Try keytar first, fallback to deriveKey from main
    let installKey = await getInstallKeyFromKeytar();
    if (!installKey) {
        installKey = getInstallKey(); // Ambil kunci yang sudah dibuat di main.js
        log('Berhasil mendapatkan installKey dari local file derivation.');
    } else {
        log('Berhasil mendapatkan installKey dari OS Credential Manager (Keytar).');
    }

    const rec = encAesGcm(installKey, plain);
    log('Berhasil mengenkripsi ulang data plaintext dengan installKey.');

    fs.writeFileSync(CACHE_PATH, rec);
    log('Berhasil menulis config.cache.enc ke disk.');

    // Secure cached file on disk immediately
    setRestrictivePermissions(CACHE_PATH);

    if (fs.existsSync(CACHE_PATH)) {
        log('VERIFIKASI SUKSES: config.cache.enc sekarang ada di disk.');
    } else {
        log('[FATAL-BOOTSTRAP] VERIFIKASI GAGAL: writeFileSync dijalankan tapi file cache tetap tidak ada!');
        throw new Error('Gagal menulis cache meskipun tidak ada error writeFileSync.');
    }
  } catch (e) {
    log('[FATAL-BOOTSTRAP] Terjadi error di dalam bootstrapIfNeeded:', e.message, e.stack);
    throw e; // Lemparkan error agar proses startup berhenti
  } finally {
    if (lockFd) {
        try { fs.closeSync(lockFd); } catch (err) {}
        try { fs.unlinkSync(lockPath); } catch (err) {}
    }
  }
}

async function loadConfig() {
  log('Memulai fungsi loadConfig.');
  if (!userDataDir) throw new Error('userDataDir belum di-set di secure-store!');
  CACHE_PATH = path.join(userDataDir, 'secrets', 'config.cache.enc');
  log(`Mencari cache di: ${CACHE_PATH}`);
  
  try {
    if (fs.existsSync(CACHE_PATH)) {
      log('config.cache.enc ditemukan. Mencoba membaca...');
      let k = await getInstallKeyFromKeytar();
      if (!k) {
          let deriveKey;
          try {
              deriveKey = require('./derive-key.jsc').deriveKey;
          } catch (e) {
              console.error('[Aterra Staging] ERROR LOADING derive-key.jsc inside index:', e.message, e.stack);
              deriveKey = require('./derive-key').deriveKey;
          }
          k = deriveKey(userDataDir);
      }
      const buf = fs.readFileSync(CACHE_PATH);
      try {
          const plain = decAesGcm(k, buf);
          log('Berhasil membaca dan mendekripsi config.cache.enc.');
          return JSON.parse(plain.toString('utf8'));
      } catch (decErr) {
          log('[SECURE-STORE] failed decrypt cache, removing: ', CACHE_PATH, decErr.message);
          try {
              fs.unlinkSync(CACHE_PATH);
          } catch (unlinkErr) {}
      }
    }
    log('config.cache.enc tidak ditemukan. Mencoba fallback ke embed.enc...');
    if (fs.existsSync(EMBED_PATH)) {
      const k = deriveBootstrapKey();
      const buf = fs.readFileSync(EMBED_PATH);
      const plain = decAesGcm(k, buf);
      log('Berhasil membaca dan mendekripsi embed.enc (fallback).');
      return JSON.parse(plain.toString('utf8'));
    }
  } catch (e) {
      log('[FATAL-LOADCONFIG] Gagal memuat config:', e.message, e.stack);
  }
  log('[FATAL-LOADCONFIG] Tidak ada sumber config yang bisa dibaca.');
  return null;
}

module.exports = { setUserDataDir, bootstrapIfNeeded, loadConfig };
