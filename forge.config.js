const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');
const path = require('path');

module.exports = {
  packagerConfig: {
    name: 'PDFCrusher',
    icon: path.join(__dirname, 'assets', 'icon'),
    asar: true,
    extraResource: [
      './app',
      './requirements.txt'
    ],
    ignore: [
      /^\/node_modules/,
      /^\/venv/,
      /^\/uploads/,
      /^\/output/,
      /^\/.git/
    ]
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {
        name: 'PDFCrusher',
        setupExe: 'PDFCrusher-Setup.exe',
        setupIcon: path.join(__dirname, 'assets', 'icon.ico'),
        loadingGif: path.join(__dirname, 'assets', 'installing.gif')
      }
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin', 'linux']
    }
  ]
};
