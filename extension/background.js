
// background service worker (MV3)
// currently minimal — listens for messages from popup if needed
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', () => {
  self.clients.claim();
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'PING') {
    sendResponse({pong: true});
  }
  
  if (msg?.type === 'OPEN_POPUP') {
    // Open the extension popup
    chrome.action.openPopup().catch(() => {
      // If popup can't be opened programmatically, user needs to click the extension icon
      console.log('Cannot open popup programmatically - user must click extension icon');
    });
  }
});
