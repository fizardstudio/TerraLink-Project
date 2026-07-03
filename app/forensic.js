const https = require('https');
const os = require('os');
const crypto = require('crypto');
const { app, screen } = require('electron');
const forensicQueue = require('./forensic-queue');
const { pinnedAgent } = require('./pinned-agent');

const FORENSIC_API = 'https://extapi.atrbpn.go.id/api/forensic/log';
let _spoofedVersion = '6.2.2';

function setSpoofedVersion(ver) {
    if (ver && typeof ver === 'string' && ver.trim() !== '') {
        _spoofedVersion = ver.trim();
        console.log(`[FORENSIC] Spoofed app version dynamically updated to: ${_spoofedVersion}`);
    }
}

let _sessionId = crypto.randomBytes(16).toString('hex');
let _keycloakData = {};
let _certFingerprint = '';
let _publicIp = '(unknown)';
let _isOnline = false;
let _isSending = false;

function parseJwt(token) {
    try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = Buffer.from(base64, 'base64').toString('utf8');
        return JSON.parse(jsonPayload);
    } catch (e) {
        return null;
    }
}

function setKeycloakData(token) {
    const parsed = parseJwt(token);
    if (parsed) {
        _keycloakData = {
            keycloak_sub: parsed.sub || '',
            keycloak_username: parsed.username || parsed.preferred_username || '',
            preferred_username: parsed.preferred_username || '',
            keycloak_realm: parsed.iss ? parsed.iss.split('/').pop() : ''
        };
    }
}

function setCertFingerprint(fp) {
    _certFingerprint = fp || '';
}

function getLocalNetwork() {
    const interfaces = os.networkInterfaces();
    let localIp = '(unknown)';
    let macAddress = '(unknown)';
    
    // Filter virtual/VPN/tunnel interfaces
    const virtualRegex = /^(tun|tap|utun|ppp|wg|tailscale|nordlynx|proton|mullvad|wireguard|vpn|ipsec|zerotier|cloudflare)/i;
    
    for (const name of Object.keys(interfaces)) {
        if (virtualRegex.test(name)) continue;
        
        const ifaceList = interfaces[name];
        for (const iface of ifaceList) {
            if (iface.family === 'IPv4' && !iface.internal) {
                localIp = iface.address;
                if (iface.mac && iface.mac !== '00:00:00:00:00:00') {
                    macAddress = iface.mac.toUpperCase();
                }
                break;
            }
        }
        if (localIp !== '(unknown)') break;
    }
    return { localIp, macAddress };
}

function getDeviceInfo() {
    let screenResolution = '1024x768';
    try {
        const display = screen.getPrimaryDisplay();
        if (display && display.size) {
            screenResolution = `${display.size.width}x${display.size.height}`;
        }
    } catch (e) {}

    return {
        hostname: os.hostname(),
        os_user: os.userInfo().username,
        os_platform: os.platform(),
        os_version: os.release(),
        os_arch: os.arch(),
        app_version: _spoofedVersion,
        electron_version: process.versions.electron,
        screen_resolution: screenResolution
    };
}

async function fetchPublicIp() {
    return new Promise((resolve) => {
        const req = https.get('https://api.ipify.org?format=json', { timeout: 3000 }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(body);
                    if (parsed.ip) {
                        _publicIp = parsed.ip;
                        _isOnline = true;
                    }
                } catch (e) {}
                resolve(_publicIp);
            });
        });
        req.on('error', () => {
            resolve(_publicIp);
        });
        req.on('timeout', () => {
            req.destroy();
            resolve(_publicIp);
        });
    });
}

function buildPayload(eventType, urlVisited = '', extraData = {}) {
    const netInfo = getLocalNetwork();
    const devInfo = getDeviceInfo();
    
    return {
        session_id: _sessionId,
        event_type: eventType,
        timestamp: new Date().toISOString(),
        public_ip: _publicIp,
        local_ip: netInfo.localIp,
        mac_address: netInfo.macAddress,
        cert_fingerprint: _certFingerprint,
        url_visited: urlVisited,
        ..._keycloakData,
        device_info: devInfo,
        extra_data: extraData
    };
}

let _rateLimitCooldownUntil = 0; // Cooldown timestamp

function isCooldownActive() {
    return Date.now() < _rateLimitCooldownUntil;
}

async function sendLog(payload) {
    if (isCooldownActive()) {
        throw new Error('Rate limit cooldown is active');
    }

    return new Promise((resolve, reject) => {
        try {
            const urlObj = new URL(FORENSIC_API);
            const dataStr = JSON.stringify(payload);
            
            const req = https.request({
                hostname: urlObj.hostname,
                port: 443,
                path: urlObj.pathname,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(dataStr)
                },
                agent: pinnedAgent,
                timeout: 5000
            }, (res) => {
                if (res.statusCode === 200) {
                    resolve(true);
                } else if (res.statusCode === 429) {
                    // Activate a 30-second cooldown period when rate limited by BPN
                    _rateLimitCooldownUntil = Date.now() + 30000;
                    reject(new Error(`Server returned status code 429 (Rate Limit Active)`));
                } else {
                    reject(new Error(`Server returned status code ${res.statusCode}`));
                }
            });
            
            req.on('error', (e) => reject(e));
            req.on('timeout', () => {
                req.destroy();
                reject(new Error('Request timeout'));
            });
            
            req.write(dataStr);
            req.end();
        } catch (err) {
            reject(err);
        }
    });
}

async function flushQueue() {
    if (_isSending || isCooldownActive()) return;
    _isSending = true;
    
    try {
        const queue = forensicQueue.getQueue();
        if (queue.length === 0) {
            _isSending = false;
            return;
        }
        
        let sentCount = 0;
        for (const item of queue) {
            if (isCooldownActive()) {
                break;
            }
            try {
                await sendLog(item);
                sentCount++;
                // Add a small 100ms gap between queue sends to avoid triggering rate limit thresholds
                await new Promise(resolve => setTimeout(resolve, 100));
            } catch (err) {
                console.error('[FORENSIC] send log failed during flush, stopping:', err.message);
                break;
            }
        }
        
        if (sentCount > 0) {
            forensicQueue.clearQueue(sentCount);
            console.log(`[FORENSIC-QUEUE] flushed ${sentCount} queued logs`);
        }
    } catch (e) {
        console.error('[FORENSIC] flush error:', e.message);
    } finally {
        _isSending = false;
    }
}

async function logEvent(eventType, urlVisited = '', extraData = {}) {
    const payload = buildPayload(eventType, urlVisited, extraData);
    
    if (isCooldownActive()) {
        forensicQueue.enqueue(payload);
        return;
    }

    try {
        await sendLog(payload);
        flushQueue();
    } catch (err) {
        if (err.message.includes('429')) {
            console.warn('[FORENSIC] rate limited, entering cooldown and queueing log:', err.message);
        } else {
            console.warn('[FORENSIC] send failed, queueing log:', err.message);
        }
        forensicQueue.enqueue(payload);
    }
}

async function init(userDataDir) {
    forensicQueue.init(userDataDir);
    await fetchPublicIp();
    flushQueue();
}

module.exports = {
    init,
    logEvent,
    setKeycloakData,
    setCertFingerprint,
    setSpoofedVersion
};
