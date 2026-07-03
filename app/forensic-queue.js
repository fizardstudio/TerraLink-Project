const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PEPPER_HEX = 'b3d7a14e2c8f59016e3b7d4a9c2e5f801a6d8b3c4e7f0912d5a8c3b6e9f21045';
const PEPPER = Buffer.from(PEPPER_HEX, 'hex');
const MAX_QUEUE = 1000;

let _queuePath = null;
let _key = null;
let _locked = false;

function encAesGcm(key, pt) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, ct, tag]);
}

function decAesGcm(key, encBuf) {
    const iv = encBuf.slice(0, 12);
    const tag = encBuf.slice(encBuf.length - 16);
    const ct = encBuf.slice(12, encBuf.length - 16);
    const dec = crypto.createDecipheriv('aes-256-gcm', key, iv);
    dec.setAuthTag(tag);
    return Buffer.concat([dec.update(ct), dec.final()]);
}

function init(userDataDir) {
    const secretsDir = path.join(userDataDir, 'secrets');
    try {
        fs.mkdirSync(secretsDir, { recursive: true });
    } catch (e) {}

    _queuePath = path.join(secretsDir, 'forensic-queue.enc');
    
    const saltPath = path.join(secretsDir, 'salt.bin');
    let salt;
    try {
        if (fs.existsSync(saltPath)) {
            salt = fs.readFileSync(saltPath);
        } else {
            salt = crypto.randomBytes(16);
            fs.writeFileSync(saltPath, salt);
        }
        
        // Derive cryptographic key using HKDF-SHA256
        _key = crypto.hkdfSync('sha256', salt, PEPPER, Buffer.from('forensic-logs-key-v1'), 32);
    } catch (err) {
        console.error('[FORENSIC-QUEUE] init failed, generating temporary fallback key:', err.message);
        _key = crypto.randomBytes(32);
    }
}

function readQueue() {
    if (!_queuePath || !fs.existsSync(_queuePath)) return [];
    try {
        const encrypted = fs.readFileSync(_queuePath);
        if (encrypted.length === 0) return [];
        const plain = decAesGcm(_key, encrypted);
        return JSON.parse(plain.toString('utf8'));
    } catch (err) {
        console.error('[FORENSIC-QUEUE] corrupt queue file, resetting:', err.message);
        try {
            fs.unlinkSync(_queuePath);
        } catch (e) {}
        return [];
    }
}

function writeQueue(queue) {
    if (!_queuePath) return;
    try {
        const tmpPath = _queuePath + '.tmp';
        const plain = Buffer.from(JSON.stringify(queue), 'utf8');
        const encrypted = encAesGcm(_key, plain);
        fs.writeFileSync(tmpPath, encrypted);
        fs.renameSync(tmpPath, _queuePath);
    } catch (err) {
        console.error('[FORENSIC-QUEUE] writeQueue failed:', err.message);
    }
}

function enqueue(item) {
    if (_locked) return;
    _locked = true;
    try {
        const queue = readQueue();
        if (queue.length >= MAX_QUEUE) {
            queue.shift(); // Drop oldest log if max size exceeded
        }
        queue.push(item);
        writeQueue(queue);
    } catch (err) {
        console.error('[FORENSIC-QUEUE] enqueue failed:', err.message);
    } finally {
        _locked = false;
    }
}

function getQueue() {
    return readQueue();
}

function clearQueue(count) {
    if (_locked) return;
    _locked = true;
    try {
        const queue = readQueue();
        queue.splice(0, count);
        writeQueue(queue);
    } catch (err) {
        console.error('[FORENSIC-QUEUE] clearQueue failed:', err.message);
    } finally {
        _locked = false;
    }
}

module.exports = { init, enqueue, getQueue, clearQueue };
