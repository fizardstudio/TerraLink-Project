// File: index.js
// Context: The true entry point for Terralink. Initializes the bytenode engine before routing execution into the compiled V8 bytecode binary.

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const Module = require('module');

// Monkey-patch Node.js module path resolution so that modules required from updates folder
// (outside the ASAR) can resolve NPM dependencies bundled inside the ASAR node_modules
const originalNodeModulePaths = Module._nodeModulePaths;
Module._nodeModulePaths = function (from) {
    const paths = originalNodeModulePaths(from);
    const asarNodeModules = path.join(__dirname, 'node_modules');
    if (!paths.includes(asarNodeModules)) {
        paths.push(asarNodeModules);
    }
    return paths;
};

// Monkey-patch relative path resolution for hot-updates running outside the ASAR
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
    if (parent && parent.filename && !parent.filename.includes('app.asar')) {
        if (request.startsWith('.') || request.startsWith('..')) {
            const resolvedPath = path.resolve(path.dirname(parent.filename), request);
            const extensions = ['.js', '.jsc', '.json', '.node'];
            for (const ext of extensions) {
                const checkPath = resolvedPath.endsWith(ext) ? resolvedPath : resolvedPath + ext;
                if (fs.existsSync(checkPath)) {
                    return checkPath;
                }
            }
            if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory()) {
                for (const ext of extensions) {
                    const checkIndexPath = path.join(resolvedPath, 'index' + ext);
                    if (fs.existsSync(checkIndexPath)) {
                        return checkIndexPath;
                    }
                }
            }

            // Fallback to ASAR if the file/folder does not exist in the updates directory
            try {
                const match = parent.filename.match(/updates[\\/]([^\\/]+)/);
                if (match) {
                    const version = match[1];
                    const updatesAppRoot = path.join(app.getPath('userData'), 'updates', version);
                    if (resolvedPath.startsWith(updatesAppRoot)) {
                        const relativePath = path.relative(updatesAppRoot, resolvedPath);
                        const asarPath = path.join(app.getAppPath(), relativePath);
                        
                        for (const ext of extensions) {
                            const checkAsarPath = asarPath.endsWith(ext) ? asarPath : asarPath + ext;
                            if (fs.existsSync(checkAsarPath)) {
                                return checkAsarPath;
                            }
                        }
                        if (fs.existsSync(asarPath) && fs.statSync(asarPath).isDirectory()) {
                            for (const ext of extensions) {
                                const checkAsarIndexPath = path.join(asarPath, 'index' + ext);
                                if (fs.existsSync(checkAsarIndexPath)) {
                                    return checkAsarIndexPath;
                                }
                            }
                        }
                    }
                }
            } catch (fallbackErr) {}
        }
    }
    return originalResolveFilename(request, parent, isMain, options);
};

try {
    // Inject bytecode reader extension into the runtime
    require('bytenode');
    
    const userDataPath = app.getPath('userData');
    const updatesDir = path.join(userDataPath, 'updates');
    const activeUpdateFile = path.join(updatesDir, 'active_version.json');
    
    let mainPath = path.join(__dirname, 'app', 'main.jsc');
    let usingUpdate = false;
    
    function isNewerVersion(remote, local) {
        const rParts = remote.split('.').map(Number);
        const lParts = local.split('.').map(Number);
        for (let i = 0; i < 3; i++) {
            if (rParts[i] > lParts[i]) return true;
            if (rParts[i] < lParts[i]) return false;
        }
        return false;
    }

    let baseVersion = '1.0.0';
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf-8'));
        baseVersion = pkg.version || '1.0.0';
    } catch (e) {}

    if (fs.existsSync(activeUpdateFile)) {
        try {
            const activeInfo = JSON.parse(fs.readFileSync(activeUpdateFile, 'utf-8'));
            if (activeInfo && activeInfo.version) {
                if (isNewerVersion(activeInfo.version, baseVersion)) {
                    const updateMain = path.join(updatesDir, activeInfo.version, 'app', 'main.jsc');
                    if (fs.existsSync(updateMain)) {
                        console.log(`[BOOTSTRAP] Attempting to load Hot-Update Version: ${activeInfo.version}`);
                        process.env.TERRALINK_ACTIVE_VERSION = activeInfo.version;
                        mainPath = updateMain;
                        usingUpdate = true;
                    }
                } else {
                    console.log(`[BOOTSTRAP] Ignoring update v${activeInfo.version} because base version v${baseVersion} is newer or equal.`);
                    try {
                        fs.unlinkSync(activeUpdateFile);
                    } catch (e) {}
                }
            }
        } catch (err) {
            console.error('[BOOTSTRAP-ERROR] Failed to parse update manifest:', err);
        }
    }
    
    try {
        require(mainPath);
    } catch (loadErr) {
        if (usingUpdate) {
            console.error('[BOOTSTRAP-ERROR] Failed to load update binary, falling back to original bundle:', loadErr);
            try {
                fs.unlinkSync(activeUpdateFile);
            } catch (e) {}
            require('./app/main.jsc');
        } else {
            throw loadErr;
        }
    }
} catch (error) {
    console.error('[FATAL] Failed to initialize Terralink Bytecode Engine:', error);
    const { dialog } = require('electron');
    app.whenReady().then(() => {
        dialog.showErrorBox('Fatal Error', 'Terralink core engine failed to load or is corrupted.');
        app.quit();
    });
}