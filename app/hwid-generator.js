// hwid-generator.js
// Advanced HWID generator menggunakan multiple hardware identifiers
// untuk memastikan setiap perangkat memiliki HWID yang unik

const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const log = (...a) => {
    console.log('[HWID-GENERATOR]', ...a);
};

/**
 * Dapatkan MAC Address dari Network Interface (lebih reliable)
 * MAC Address unik per Network Card
 */
function getMacAddress() {
    try {
        const interfaces = os.networkInterfaces();
        for (const name of Object.keys(interfaces)) {
            const iface = interfaces[name];
            for (const addr of iface) {
                if (addr.family === 'IPv4' && !addr.internal) {
                    return addr.mac.toUpperCase();
                }
            }
        }
        log('Warning: No MAC address found');
        return null;
    } catch (err) {
        log('Error getting MAC address:', err.message);
        return null;
    }
}

/**
 * Dapatkan Hardware Serial Number dari Storage (Windows)
 * Ini adalah identifier yang paling stabil
 */
function getStorageSerialNumber() {
    try {
        if (process.platform === 'win32') {
            // Coba dapatkan Volume Serial Number dari C: drive
            try {
                const output = execSync('wmic logicaldisk where name="C:" get volumeserialnumber /value', {
                    encoding: 'utf-8'
                });
                const match = output.match(/volumeserialnumber=([A-F0-9]+)/i);
                if (match) {
                    return match[1].toUpperCase();
                }
            } catch (e) {
                log('Failed to get volume serial:', e.message);
            }

            // Fallback: Coba dapatkan Physical Drive Serial
            try {
                const output = execSync('wmic physicaldrive get serialnumber /value', {
                    encoding: 'utf-8'
                });
                const match = output.match(/serialnumber=(.+)/i);
                if (match) {
                    return match[1].trim().toUpperCase();
                }
            } catch (e) {
                log('Failed to get physical drive serial:', e.message);
            }
        } else if (process.platform === 'darwin') {
            // macOS
            try {
                const output = execSync('ioreg -l | grep -i "serial-number" | head -1', {
                    encoding: 'utf-8'
                });
                return output.trim().toUpperCase();
            } catch (e) {
                log('Failed to get macOS serial:', e.message);
            }
        } else if (process.platform === 'linux') {
            // Linux
            try {
                const output = execSync('dmidecode -s system-serial-number', {
                    encoding: 'utf-8'
                });
                return output.trim().toUpperCase();
            } catch (e) {
                log('Failed to get Linux serial:', e.message);
            }
        }
        return null;
    } catch (err) {
        log('Error getting storage serial:', err.message);
        return null;
    }
}

/**
 * Dapatkan Board Serial Number (BIOS Level)
 */
function getBoardSerialNumber() {
    try {
        if (process.platform === 'win32') {
            try {
                const output = execSync('wmic baseboard get serialnumber /value', {
                    encoding: 'utf-8'
                });
                const match = output.match(/serialnumber=(.+)/i);
                if (match) {
                    return match[1].trim().toUpperCase();
                }
            } catch (e) {
                log('Failed to get board serial:', e.message);
            }
        }
        return null;
    } catch (err) {
        log('Error getting board serial:', err.message);
        return null;
    }
}

/**
 * Dapatkan CPU ID
 */
function getCpuId() {
    try {
        if (process.platform === 'win32') {
            try {
                const output = execSync('wmic cpu get processorid /value', {
                    encoding: 'utf-8'
                });
                const match = output.match(/processorid=(.+)/i);
                if (match) {
                    return match[1].trim().toUpperCase();
                }
            } catch (e) {
                log('Failed to get CPU ID:', e.message);
            }
        }
        return null;
    } catch (err) {
        log('Error getting CPU ID:', err.message);
        return null;
    }
}

/**
 * Generate HWID dengan kombinasi multiple identifiers
 * Ini jauh lebih reliable daripada node-machine-id
 */
function generateAdvancedHwid() {
    log('Generating advanced HWID...');
    
    const components = [];

    // 1. MAC Address (Primary)
    const mac = getMacAddress();
    if (mac) {
        components.push(`MAC:${mac}`);
        log(`MAC Address: ${mac}`);
    }

    // 2. Storage Serial (Secondary)
    const storage = getStorageSerialNumber();
    if (storage) {
        components.push(`STORAGE:${storage}`);
        log(`Storage Serial: ${storage}`);
    }

    // 3. Board Serial (Tertiary)
    const board = getBoardSerialNumber();
    if (board) {
        components.push(`BOARD:${board}`);
        log(`Board Serial: ${board}`);
    }

    // 4. CPU ID (Quaternary)
    const cpu = getCpuId();
    if (cpu) {
        components.push(`CPU:${cpu}`);
        log(`CPU ID: ${cpu}`);
    }

    // 5. Hostname (fallback)
    const hostname = os.hostname();
    components.push(`HOST:${hostname}`);
    log(`Hostname: ${hostname}`);

    // Jika semua gagal, gunakan fallback
    if (components.length === 1) {
        log('WARNING: Could not retrieve hardware identifiers, using hostname only');
    }

    // Gabungkan semua components dan hash-nya
    const combined = components.join('|');
    const hwid = crypto.createHash('sha256')
        .update(combined)
        .digest('hex')
        .toUpperCase();

    log(`Generated HWID: ${hwid}`);
    log(`Raw components: ${combined}`);

    return {
        hwid,
        raw: combined,
        components
    };
}

/**
 * Generate HWID sederhana (backward compatible)
 * Jika ingin fallback ke method yang lebih sederhana
 */
function generateSimpleHwid() {
    log('Generating simple HWID...');
    
    const mac = getMacAddress() || os.hostname();
    const hostname = os.hostname();
    const platform = process.platform;
    
    const combined = `${mac}|${hostname}|${platform}`;
    const hwid = crypto.createHash('sha256')
        .update(combined)
        .digest('hex')
        .toUpperCase();

    log(`Generated Simple HWID: ${hwid}`);
    return hwid;
}

module.exports = {
    generateAdvancedHwid,
    generateSimpleHwid,
    getMacAddress,
    getStorageSerialNumber,
    getBoardSerialNumber,
    getCpuId
};
