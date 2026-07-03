const https = require('https');
const tls = require('tls');
const crypto = require('crypto');

const PINNED_SPKI = [
    'HrU6AQ0liy9Ta7gq39RXU4/hATIExh66uqlo7uWF3mo=',
    'Wec45nQiFwKvHtuHxSAMGkt19k+uPSw9JlEkxhvYPHk='
];
const PINNED_HOST = 'extapi.atrbpn.go.id';

function checkServerIdentity(host, cert) {
    // Perform default TLS host name validation first
    const defaultError = tls.checkServerIdentity(host, cert);
    if (defaultError) return defaultError;

    if (host === PINNED_HOST) {
        if (!cert || !cert.raw) {
            return new Error('Cannot extract public key from certificate');
        }

        try {
            // Parse X509 Certificate to extract SPKI public key
            const x509 = new crypto.X509Certificate(cert.raw);
            const spki = x509.publicKey.export({ type: 'spki', format: 'der' });
            
            // Calculate SHA256 base64 fingerprint of SPKI
            const hash = crypto.createHash('sha256').update(spki).digest('base64');
            
            if (!PINNED_SPKI.includes(hash)) {
                console.error(`[PIN] extapi pin mismatch: got ${hash}`);
                return new Error(`Certificate pin mismatch for ${host}: got ${hash}`);
            }
        } catch (err) {
            return new Error(`Failed to parse certificate: ${err.message}`);
        }
    }
}

const pinnedAgent = new https.Agent({
    keepAlive: true,
    keepAliveMsecs: 60000,
    maxSockets: 100,
    rejectUnauthorized: true,
    checkServerIdentity: checkServerIdentity
});

module.exports = { pinnedAgent };
