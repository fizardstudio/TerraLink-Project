// File: compiler.js
// Context: V8 Bytecode compilation script. MUST be executed using the Electron runtime to match V8 engine versions precisely.

const bytenode = require('bytenode');
const fs = require('fs');
const path = require('path');
const v8 = require('v8');

// Disable lazy compilation to ensure the entire file is fully parsed into machine bytecode
v8.setFlagsFromString('--no-lazy');

// Define the critical source files to be encrypted
const targetFiles = [
    path.join(__dirname, 'app', 'main.js'),
    path.join(__dirname, 'app', 'logger.js'),
    path.join(__dirname, 'app', 'state.js'),
    path.join(__dirname, 'app', 'window-manager.js'),
    path.join(__dirname, 'app', 'autofill-manager.js'),
    path.join(__dirname, 'app', 'shortcut-manager.js'),
    path.join(__dirname, 'app', 'updater.js'),
    path.join(__dirname, 'app', 'proxy.js'),
    path.join(__dirname, 'app', 'default-template.js'),
    path.join(__dirname, 'app', 'hwid-generator.js'),
    path.join(__dirname, 'app', 'secure-store', 'index.js'),
    path.join(__dirname, 'app', 'secure-store', 'derive-key.js'),
    path.join(__dirname, 'app', 'forensic.js'),
    path.join(__dirname, 'app', 'forensic-queue.js'),
    path.join(__dirname, 'app', 'pinned-agent.js'),
    path.join(__dirname, 'app', 'local-bridge.js'),
    path.join(__dirname, 'app', 'queue-manager.js')
];

console.log('[COMPILER] Initializing Aterra V8 Bytecode sequence...');

targetFiles.forEach(filePath => {
    if (fs.existsSync(filePath)) {
        const outputJsc = filePath.replace('.js', '.jsc');
        
        try {
            bytenode.compileFile({
                filename: filePath,
                output: outputJsc,
                compileAsModule: true
            });
            console.log(`[SUCCESS] Compiled: ${path.basename(outputJsc)}`);
        } catch (err) {
            console.error(`[ERROR] Compilation failed for ${path.basename(filePath)}:`, err.message);
        }
    } else {
        console.log(`[SKIP] Source not found: ${path.basename(filePath)}`);
    }
});

console.log('[COMPILER] Sequence complete. The .jsc binaries are ready for deployment.');

// Exit the Electron compiler process
process.exit(0);