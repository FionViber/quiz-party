/* Bind the shared game directly to the offline desktop services. */
(function (root) {
  'use strict';
  const native = root.QuizDesktopNative;
  if (!native) throw new Error('The desktop services are unavailable. Open Quiz Party.exe.');

  root.NeoStorageNamespace = 'desktop';
  root.NeoDesktop = native;
  root.NeoDownload = async (blob, name) => native.saveExport({
    name,
    bytes: new Uint8Array(await blob.arrayBuffer())
  });

  // Keep the former shell's language preference when no game preference exists.
  const languages = ['en', 'zh-Hans', 'zh-Hant'];
  try {
    const saved = JSON.parse(localStorage.getItem('quizparty.release.v58.desktop') || '{}');
    const previousLanguage = localStorage.getItem('quizparty.desktop.language');
    if (!languages.includes(saved?.lang) && languages.includes(previousLanguage)) {
      root.NeoInitialLanguage = previousLanguage;
    }
  } catch (_) { /* The game handles unavailable or invalid local storage. */ }
})(window);
