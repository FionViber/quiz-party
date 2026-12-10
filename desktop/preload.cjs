'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const invoke = async (channel, value) => {
  const result = await ipcRenderer.invoke(channel, value);
  if (result && result.ok === false) { const error = new Error(result.error && result.error.message || 'Native operation failed.'); error.code = result.error && result.error.code; error.details = result.error && result.error.details; throw error; }
  return result && result.ok === true ? result.value : result;
};
const api = Object.freeze({
  getLibrary: () => invoke('quiz:get-library'),
  selectBanks: (mode, language) => invoke('quiz:select-banks', { mode, language }),
  removeBank: id => invoke('quiz:remove-bank', id),
  resetBanks: () => invoke('quiz:reset-banks'),
  saveExport: payload => invoke('quiz:save-export', payload),
  toggleFullscreen: () => invoke('quiz:toggle-fullscreen'),
  getAppInfo: () => invoke('quiz:get-app-info')
});
contextBridge.exposeInMainWorld('QuizDesktopNative', api);

module.exports = { api };
