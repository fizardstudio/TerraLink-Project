// derive-key.js (Super DEBUG)
// Menambahkan logging mendetail untuk melacak pembuatan file salt.bin
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// --- Logger (akan di-set oleh main.js) ---
// Kita tidak bisa mendapatkannya dari main.js di sini, jadi kita akan log secara manual
// ke file yang sama.
let logFile;
function getLogFile(appDataDir) {
    if (logFile) return logFile;
    try {
        const logDir = path.join(appDataDir, '..', 'logs'); // Asumsi path log
        logFile = path.join(logDir, 'main.log');
        return logFile;
    } catch {
        return null;
    }
}
const log = (appDataDir, ...a) => {
    const lf = getLogFile(appDataDir);
    const msg = `[${new Date().toISOString()}] [derive-key.js] ${a.join(' ')}\n`;
    console.log('[derive-key.js]', ...a);
    if (lf) { try { fs.appendFileSync(lf, msg); } catch {} }
};


const PEPPER_HEX = '9f6e0c9b1b1dbd7b6a0a9a9d1c6e3b2a4f7e9b2d3c4a5b6c7d8e9f0a1b2c3d4';
const PEPPER = Buffer.from(PEPPER_HEX, 'hex');

function ensureSalt(appDataDir) {
  const dir = path.join(appDataDir, 'secrets');
  const saltPath = path.join(dir, 'salt.bin');
  log(appDataDir, 'Memulai fungsi ensureSalt.');
  log(appDataDir, `Path target untuk salt.bin: ${saltPath}`);

  try {
    log(appDataDir, 'Mencoba membuat direktori (mkdirSync)...');
    fs.mkdirSync(dir, { recursive: true });
    log(appDataDir, 'Direktori secrets berhasil dipastikan ada.');
  } catch (e) {
    log(appDataDir, '[FATAL-ENSURESALT] Gagal saat mkdirSync:', e.message);
    throw e; // Hentikan proses jika direktori saja tidak bisa dibuat
  }
  
  if (!fs.existsSync(saltPath)) {
    log(appDataDir, 'salt.bin tidak ditemukan. Mencoba membuat yang baru...');
    try {
      const newSalt = crypto.randomBytes(16);
      log(appDataDir, 'Data salt baru berhasil digenerate.');
      fs.writeFileSync(saltPath, newSalt);
      log(appDataDir, 'writeFileSync untuk salt.bin berhasil dijalankan.');

      // Verifikasi
      if (fs.existsSync(saltPath)) {
        log(appDataDir, 'VERIFIKASI SUKSES: salt.bin sekarang ada di disk.');
      } else {
        log(appDataDir, '[FATAL-ENSURESALT] VERIFIKASI GAGAL: writeFileSync dijalankan tapi file salt.bin tetap tidak ada!');
        throw new Error('Gagal menulis salt.bin meskipun tidak ada error writeFileSync.');
      }

    } catch (e) {
      log(appDataDir, '[FATAL-ENSURESALT] Gagal saat writeFileSync:', e.message);
      throw e;
    }
  } else {
      log(appDataDir, 'salt.bin sudah ada. Melewatkan pembuatan.');
  }

  log(appDataDir, 'Membaca salt.bin dari disk...');
  return fs.readFileSync(saltPath);
}

function deriveKey(appDataDir) {
  log(appDataDir, 'Memulai fungsi deriveKey.');
  const salt = ensureSalt(appDataDir);          // 16B unik / instalasi
  const info = Buffer.from('secure-store-install-key-v1');
  log(appDataDir, 'Salt berhasil didapatkan, menghasilkan kunci (HKDF)...');
  const key = crypto.hkdfSync('sha256', salt, PEPPER, info, 32); // 32B
  log(appDataDir, 'Kunci berhasil dihasilkan. Selesai.');
  return key;
}

module.exports = { deriveKey };
