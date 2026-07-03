const WebSocket = require('ws');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const qr = require('qr-image');
const EventEmitter = require('events');

class LocalBridge extends EventEmitter {
    constructor() {
        super();
        this.wss = null;
        this.server = null;
        this.port = 8888;
        this.ip = '127.0.0.1';
        this.token = '';
        this.clients = new Set();
        this.qrCodeBase64 = '';
    }

    getLocalIpAddress() {
        const interfaces = os.networkInterfaces();
        const virtualRegex = /^(tun|tap|utun|ppp|wg|tailscale|nordlynx|proton|mullvad|wireguard|vpn|ipsec|zerotier|cloudflare|virtual|vbox|vmware)/i;
        
        // Step 1: Look for common physical adapters first (wifi, ethernet, wlan, lan)
        const physicalRegex = /^(wi-fi|wifi|wlan|ethernet|ether|lan|en|wl)/i;
        for (const name of Object.keys(interfaces)) {
            if (virtualRegex.test(name)) continue;
            if (!physicalRegex.test(name)) continue;
            
            for (const iface of interfaces[name]) {
                if (iface.family === 'IPv4' && !iface.internal) {
                    return iface.address;
                }
            }
        }

        // Step 2: Fallback to any non-virtual IPv4
        for (const name of Object.keys(interfaces)) {
            if (virtualRegex.test(name)) continue;
            for (const iface of interfaces[name]) {
                if (iface.family === 'IPv4' && !iface.internal) {
                    return iface.address;
                }
            }
        }

        return '127.0.0.1';
    }

    generateToken() {
        return crypto.randomBytes(16).toString('hex');
    }

    generateQrCodeBase64(data) {
        try {
            const jsonStr = JSON.stringify(data);
            const pngBuffer = qr.imageSync(jsonStr, { type: 'png', margin: 2 });
            return `data:image/png;base64,${pngBuffer.toString('base64')}`;
        } catch (err) {
            console.error('[BRIDGE] Failed to generate QR Code image:', err.message);
            return '';
        }
    }

    startBridgeServer(port = 8888) {
        if (this.wss) {
            console.log('[BRIDGE] Server is already running.');
            return;
        }

        this.port = port;
        this.ip = this.getLocalIpAddress();
        this.token = this.generateToken();

        // Create the connection configuration object
        const pairingConfig = {
            ip: this.ip,
            port: this.port,
            token: this.token,
            app: 'Terralink'
        };

        this.qrCodeBase64 = this.generateQrCodeBase64(pairingConfig);

        try {
            // We use WebSocket.Server. We can bind it directly to a port.
            this.wss = new WebSocket.Server({ port: this.port });
            
            console.log(`[BRIDGE] WebSocket Server running on ws://${this.ip}:${this.port}`);
            
            this.wss.on('connection', (ws, req) => {
                const clientIp = req.socket.remoteAddress;
                console.log(`[BRIDGE] New connection attempt from ${clientIp}`);

                let isAuthenticated = false;
                let clientName = 'Unknown Device';

                // Setup authentication timeout
                const authTimeout = setTimeout(() => {
                    if (!isAuthenticated) {
                        console.warn(`[BRIDGE] Connection from ${clientIp} timed out during authentication.`);
                        ws.terminate();
                    }
                }, 5000);

                ws.on('message', (message) => {
                    try {
                        const data = JSON.parse(message);

                        // Case 1: Authentication Handshake
                        if (data.type === 'auth') {
                            if (data.token === this.token) {
                                isAuthenticated = true;
                                clearTimeout(authTimeout);
                                clientName = data.deviceName || 'HP Petugas';
                                
                                ws.clientName = clientName;
                                ws.clientIp = clientIp;
                                this.clients.add(ws);

                                console.log(`[BRIDGE] HP "${clientName}" (${clientIp}) successfully authenticated!`);
                                ws.send(JSON.stringify({ type: 'auth_response', success: true, message: 'Terhubung ke Terralink Desktop' }));
                                
                                this.emit('connection-changed', {
                                    connected: true,
                                    deviceName: clientName,
                                    deviceIp: clientIp,
                                    totalClients: this.clients.size
                                });
                            } else {
                                console.warn(`[BRIDGE] Authentication failed for client ${clientIp}. Invalid token.`);
                                ws.send(JSON.stringify({ type: 'auth_response', success: false, message: 'Token pairing tidak cocok' }));
                                ws.terminate();
                            }
                            return;
                        }

                        // Require authentication for all other actions
                        if (!isAuthenticated) {
                            ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized. Please perform pairing first.' }));
                            ws.terminate();
                            return;
                        }

                        // Case 2: Scan Data Received from Companion App
                        if (data.type === 'scan_result') {
                            console.log(`[BRIDGE] Scanned data received from HP "${clientName}":`, data.payload);
                            
                            // Forward the event to the main application
                            this.emit('data-received', {
                                deviceName: clientName,
                                payload: data.payload,
                                timestamp: new Date().toISOString()
                            });

                            ws.send(JSON.stringify({ type: 'scan_ack', success: true }));
                            return;
                        }

                        // Case 3: Ping
                        if (data.type === 'ping') {
                            ws.send(JSON.stringify({ type: 'pong' }));
                            return;
                        }

                    } catch (e) {
                        console.error('[BRIDGE] Error processing client message:', e.message);
                        ws.send(JSON.stringify({ type: 'error', message: 'Invalid message format' }));
                    }
                });

                ws.on('close', () => {
                    if (this.clients.has(ws)) {
                        this.clients.delete(ws);
                        console.log(`[BRIDGE] HP "${clientName}" (${clientIp}) disconnected.`);
                        this.emit('connection-changed', {
                            connected: false,
                            deviceName: clientName,
                            deviceIp: clientIp,
                            totalClients: this.clients.size
                        });
                    }
                    clearTimeout(authTimeout);
                });

                ws.on('error', (err) => {
                    console.error(`[BRIDGE] Client socket error (${clientName}):`, err.message);
                });
            });

            this.wss.on('error', (err) => {
                console.error('[BRIDGE] WebSocket Server Error:', err.message);
                this.emit('error', err);
            });

        } catch (serverErr) {
            console.error('[BRIDGE] Failed to start WebSocket Server:', serverErr.message);
            this.emit('error', serverErr);
        }
    }

    getPairingInfo() {
        return {
            ip: this.ip,
            port: this.port,
            token: this.token,
            qrCodeBase64: this.qrCodeBase64
        };
    }

    getBridgeStatus() {
        return {
            active: this.wss !== null,
            clientsConnected: this.clients.size,
            connectedDevices: Array.from(this.clients).map(ws => ({
                name: ws.clientName,
                ip: ws.clientIp
            }))
        };
    }

    disconnectClients() {
        console.log('[BRIDGE] Disconnecting all clients...');
        for (const ws of this.clients) {
            try {
                ws.send(JSON.stringify({ type: 'disconnect', message: 'Koneksi diputus oleh Desktop' }));
                ws.terminate();
            } catch (e) {}
        }
        this.clients.clear();
    }

    stopBridgeServer() {
        this.disconnectClients();
        if (this.wss) {
            this.wss.close(() => {
                console.log('[BRIDGE] WebSocket Server stopped.');
                this.wss = null;
                this.emit('connection-changed', {
                    connected: false,
                    totalClients: 0
                });
            });
        }
    }
}

// Singleton pattern so same bridge is accessed throughout main process
const localBridgeInstance = new LocalBridge();
module.exports = localBridgeInstance;
