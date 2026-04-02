// Minimal preload — no Node APIs exposed to renderer for security.
// The renderer communicates with the backend via normal HTTP fetch().
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('pdfcrusher', {
  platform: process.platform,
  version: require('../package.json').version
});
