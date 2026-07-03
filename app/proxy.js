// File: app/proxy.js
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const tls = require('tls');
const zlib = require('zlib');
require('dotenv').config();
const secureStore = require('./secure-store');

let log = console.log;
function setLogger(loggerFunc) { if (typeof loggerFunc === 'function') log = loggerFunc; }

const ALLOWED_UPSTREAMS = {
  entridata:   'entridata.atrbpn.go.id',
  loginpihak3: 'loginpihak3.atrbpn.go.id',
  aplikasi:    'aplikasi.atrbpn.go.id',
  simpeg:      'simpeg.atrbpn.go.id',
  cdn:         'cdnjs.cloudflare.com',
  jsdelivr:    'cdn.jsdelivr.net',
  fonts:       'fonts.googleapis.com',
  gstatic:     'fonts.gstatic.com'
};

// Memory cache for static resources (JS, CSS, images, etc.) and GetWilayah drop-downs
const staticCache = new Map();

// Global compiled regular expressions to optimize HTML rewriting performance
const UPSTREAM_KEYS = {};
for (const [key, host] of Object.entries(ALLOWED_UPSTREAMS)) {
    UPSTREAM_KEYS[host.toLowerCase()] = key;
}

const HOST_REGEXP = new RegExp(`https:\\/\\/(${Object.values(ALLOWED_UPSTREAMS).map(h => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
const PROTOCOL_RELATIVE_REGEXP = new RegExp(`(^|[\\s"'=])\\/\\/(${Object.values(ALLOWED_UPSTREAMS).map(h => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');


let pfxBuffer, pfxPass;
let mtlsAgent = null;

const defaultAgent = new https.Agent({
    keepAlive: true,
    keepAliveMsecs: 60000,
    maxSockets: 100,
    rejectUnauthorized: false
});

function getAgent(host) {
    // Only attach the mTLS client certificate for entridata.atrbpn.go.id
    if (host.toLowerCase() === 'entridata.atrbpn.go.id') {
        if (!mtlsAgent && pfxBuffer) {
            mtlsAgent = new https.Agent({
                keepAlive: true,
                keepAliveMsecs: 60000,
                maxSockets: 100,
                rejectUnauthorized: false,
                pfx: pfxBuffer,
                passphrase: pfxPass,
                minVersion: 'TLSv1.2'
            });
        }
        return mtlsAgent || defaultAgent;
    }
    return defaultAgent;
}

async function initMtls() {
  try {
    const cfg = await secureStore.loadConfig();
    if (cfg?.MTLS_PFX_B64) {
      pfxBuffer = Buffer.from(cfg.MTLS_PFX_B64, 'base64');
      pfxPass   = cfg.MTLS_PFX_PASS || '';
      mtlsAgent = null; // Reset agent to force re-creation with new cert
    }
  } catch (e) { log('[PROXY-ERROR] initMtls:', e.message); }
}

function getTargetInfo(reqUrl, referer) {
    const m = reqUrl.match(/^\/__h\/([^/]+)(\/.*)?$/);
    if (m && ALLOWED_UPSTREAMS[m[1]]) {
        return { key: m[1], host: ALLOWED_UPSTREAMS[m[1]], path: m[2] || '/' };
    }

    if (reqUrl.startsWith('/auth/')) {
        return { key: 'loginpihak3', host: ALLOWED_UPSTREAMS.loginpihak3, path: reqUrl };
    }
    if (reqUrl.startsWith('/DokumenHak')) {
        return { key: 'entridata', host: ALLOWED_UPSTREAMS.entridata, path: reqUrl };
    }

    if (reqUrl.startsWith('/signin-oidc')) {
        return { key: 'entridata', host: ALLOWED_UPSTREAMS.entridata, path: reqUrl };
    }

    if (referer) {
        try {
            // Optimization: Use lightweight regex extraction instead of parsing new URL()
            const pathMatch = referer.match(/https?:\/\/[^\/]+(\/__h\/[^/]+|\/auth\/)/);
            if (pathMatch) {
                const matchedPath = pathMatch[1];
                if (matchedPath.startsWith('/__h/')) {
                    const key = matchedPath.slice(5);
                    if (ALLOWED_UPSTREAMS[key]) {
                        return { key, host: ALLOWED_UPSTREAMS[key], path: reqUrl };
                    }
                } else if (matchedPath.startsWith('/auth/')) {
                    return { key: 'loginpihak3', host: ALLOWED_UPSTREAMS.loginpihak3, path: reqUrl };
                }
            }
        } catch (e) {}
    }
    
    return { key: 'entridata', host: ALLOWED_UPSTREAMS.entridata, path: reqUrl };
}

const FAST_PATH_REGEXP = /atrbpn\.go\.id|cloudflare|jsdelivr/i;

function rewriteHtmlBody(htmlString, port) {
    if (!FAST_PATH_REGEXP.test(htmlString)) {
        return htmlString;
    }

    const base = `https://127.0.0.1:${port}`;
    
    // Scan 1: Absolute URL mapping
    let html = htmlString.replace(HOST_REGEXP, (match, host) => {
        return `${base}/__h/${UPSTREAM_KEYS[host.toLowerCase()]}`;
    });
    
    // Scan 2: Protocol relative URL mapping
    html = html.replace(PROTOCOL_RELATIVE_REGEXP, (match, prefix, host) => {
        return `${prefix}${base}/__h/${UPSTREAM_KEYS[host.toLowerCase()]}`;
    });
    
    return html;
}

function proxyRequest(clientReq, clientRes) {
  // Local Proxy Secret check to prevent external applications from abusing the proxy tunnel
  const clientSecret = clientReq.headers['x-sb-proxy-secret'];
  const expectedSecret = process.env.SB_PROXY_SECRET;
  
  if (expectedSecret && clientSecret !== expectedSecret) {
      log('[PROXY-UNAUTHORIZED] Access rejected from remote:', clientReq.socket.remoteAddress);
      clientRes.writeHead(403, { 'Content-Type': 'text/plain' });
      clientRes.end('Forbidden: Unauthorized proxy channel access');
      return;
  }

  const { key, host, path: upstreamPath } = getTargetInfo(clientReq.url, clientReq.headers['referer']);
  
  // Cache check for static resources and GetWilayah drop-down calls
  let pathname = '';
  try {
      pathname = new URL(upstreamPath, 'http://localhost').pathname.toLowerCase();
  } catch (e) {
      pathname = upstreamPath.split('?')[0].toLowerCase();
  }

  const isGetWilayah = pathname.endsWith('/getwilayah');
  const isStatic = pathname.endsWith('.js') || 
                   pathname.endsWith('.css') || 
                   pathname.endsWith('.png') || 
                   pathname.endsWith('.jpg') || 
                   pathname.endsWith('.jpeg') || 
                   pathname.endsWith('.gif') || 
                   pathname.endsWith('.svg') || 
                   pathname.endsWith('.woff') || 
                   pathname.endsWith('.woff2') || 
                   pathname.endsWith('.ttf') || 
                   pathname.endsWith('.ico') ||
                   isGetWilayah;

  const cacheKey = isGetWilayah ? `${host}${upstreamPath}` : `${host}${pathname}`;

  if (clientReq.method === 'GET' && isStatic && staticCache.has(cacheKey)) {
      const cached = staticCache.get(cacheKey);
      clientRes.writeHead(cached.statusCode, cached.headers);
      clientRes.end(cached.body);
      return;
  }
  
  const headers = { ...clientReq.headers };
  headers['host'] = host;
  
  // [PERBAIKAN] Memalsukan Origin & Referer agar selalu lolos Anti-Forgery OIDC
  if (headers['origin']) headers['origin'] = `https://${host}`;
  if (headers['referer']) headers['referer'] = `https://${host}${upstreamPath}`;
  
  if (host.includes('atrbpn.go.id')) {
      headers['x-sb-proxy-secret'] = 'SBR-PROTECTED-CHANNEL';
  }

  const options = {
    hostname: host,
    port: 443,
    method: clientReq.method,
    path: upstreamPath,
    headers: headers,
    rejectUnauthorized: false,
    servername: host,
    minVersion: 'TLSv1.2',
    agent: getAgent(host)
  };

  const upstreamReq = https.request(options, (upstreamRes) => {
    let resHeaders = { ...upstreamRes.headers };
    
    if (resHeaders['set-cookie']) {
        const cookies = Array.isArray(resHeaders['set-cookie']) ? resHeaders['set-cookie'] : [resHeaders['set-cookie']];
        // [PERBAIKAN] Menambahkan SameSite=None agar cookie lintas-situs Chrome tidak tertahan
        resHeaders['set-cookie'] = cookies.map(c => c.replace(/Domain=[^;]+;?/i, '').replace(/Secure/i, '').replace(/SameSite=[^;]+;?/i, '') + '; Path=/; Secure; SameSite=None');
    }

    if (resHeaders['location']) {
        const loc = resHeaders['location'];
        try {
            const u = new URL(loc);
            const targetKey = Object.keys(ALLOWED_UPSTREAMS).find(k => ALLOWED_UPSTREAMS[k] === u.hostname);
            if (targetKey) {
                resHeaders['location'] = `https://127.0.0.1:${clientReq.socket.localPort}/__h/${targetKey}${u.pathname}${u.search}${u.hash}`;
            }
        } catch (e) {
            if (loc.startsWith('/')) {
               resHeaders['location'] = `https://127.0.0.1:${clientReq.socket.localPort}/__h/${key}${loc}`;
            }
        }
    }

    const isHtml = resHeaders['content-type'] && resHeaders['content-type'].includes('text/html');
    if (isHtml) {
        delete resHeaders['content-length'];
        delete resHeaders['content-encoding'];
    }

    const shouldCache = clientReq.method === 'GET' && isStatic && upstreamRes.statusCode === 200;

    clientRes.writeHead(upstreamRes.statusCode, resHeaders);

    if (!isHtml && !shouldCache) {
        upstreamRes.pipe(clientRes);
    } else {
        const chunks = [];
        upstreamRes.on('data', c => chunks.push(c));
        upstreamRes.on('end', () => {
            let buf = Buffer.concat(chunks);
            
            if (shouldCache) {
                const headersToCache = {
                    'content-type': resHeaders['content-type'] || 'application/octet-stream',
                    'access-control-allow-origin': '*'
                };
                if (resHeaders['content-encoding']) {
                    headersToCache['content-encoding'] = resHeaders['content-encoding'];
                }
                staticCache.set(cacheKey, {
                    statusCode: upstreamRes.statusCode,
                    headers: headersToCache,
                    body: buf
                });
                log(`[PROXY CACHE] Saved: ${cacheKey} (${buf.length} bytes)`);
            }

            if (isHtml) {
                const processHtml = (decompressedBuf) => {
                    try {
                        let html = decompressedBuf.toString('utf8');
                        html = rewriteHtmlBody(html, clientReq.socket.localPort);
                        clientRes.end(Buffer.from(html, 'utf8'));
                    } catch (e) {
                        log('[PROXY-ERROR] HTML Rewrite error:', e.message);
                        clientRes.end();
                    }
                };

                const enc = upstreamRes.headers['content-encoding'];
                if (enc === 'gzip') {
                    zlib.gunzip(buf, (err, decompressed) => {
                        if (err) {
                            log('[PROXY-ERROR] gzip decompress failed, falling back:', err.message);
                            processHtml(buf);
                        } else {
                            processHtml(decompressed);
                        }
                    });
                } else if (enc === 'deflate') {
                    zlib.inflate(buf, (err, decompressed) => {
                        if (err) {
                            log('[PROXY-ERROR] deflate decompress failed, falling back:', err.message);
                            processHtml(buf);
                        } else {
                            processHtml(decompressed);
                        }
                    });
                } else if (enc === 'br') {
                    zlib.brotliDecompress(buf, (err, decompressed) => {
                        if (err) {
                            log('[PROXY-ERROR] brotli decompress failed, falling back:', err.message);
                            processHtml(buf);
                        } else {
                            processHtml(decompressed);
                        }
                    });
                } else {
                    processHtml(buf);
                }
            } else {
                clientRes.end(buf);
            }
        });
    }
  });

  upstreamReq.on('error', (err) => {
    clientRes.writeHead(502);
    clientRes.end('Proxy Error: ' + err.message);
  });
  
  clientReq.pipe(upstreamReq);
}

let localServer = null;

async function startProxy({ certDir }) {
  const localKey  = fs.readFileSync(path.join(certDir, 'local-key.pem'));
  const localCert = fs.readFileSync(path.join(certDir, 'local-cert.pem'));
  return new Promise((resolve) => {
    localServer = https.createServer({ key: localKey, cert: localCert }, proxyRequest);
    localServer.listen(0, '127.0.0.1', () => resolve({ host: '127.0.0.1', port: localServer.address().port }));
  });
}

function stopProxy() {
  if (localServer) {
    try {
      localServer.close();
      log('[PROXY] Local proxy server stopped successfully.');
    } catch (e) {
      log('[PROXY-ERROR] Failed to stop local proxy server:', e.message);
    }
    localServer = null;
  }
}

module.exports = { setLogger, startProxy, stopProxy, initMtls };