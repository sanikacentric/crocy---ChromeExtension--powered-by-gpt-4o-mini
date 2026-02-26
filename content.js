// content.js - Runs on every page, listens for Crocy commands

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "PING") {
    sendResponse({ alive: true });
  }
});
