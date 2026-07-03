const defaultTemplate = require('./default-template');

const state = {
    mainWindow: null,
    editorWindow: null,
    aboutWindow: null,
    autoFillTemplate: JSON.parse(JSON.stringify(defaultTemplate)),
    isLicensed: false,
    windowStates: new Map(),
    PROXY_SECRET: '',
    SECRET_SALT: 'Mochfir09@',
    ZOOM_FACTORS: [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0]
};

module.exports = state;
