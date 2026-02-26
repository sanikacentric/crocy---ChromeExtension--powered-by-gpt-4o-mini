// Crocy Background Service Worker
// Handles OpenAI API calls and tab coordination

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_USER_PROFILE') {
    chrome.storage.local.get(['crocyUser'], (result) => {
      sendResponse({ user: result.crocyUser || null });
    });
    return true;
  }

  if (message.type === 'SAVE_USER_PROFILE') {
    chrome.storage.local.set({ crocyUser: message.user }, () => {
      sendResponse({ success: true });
    });
    return true;
  }

  if (message.type === 'GET_API_KEY') {
    chrome.storage.local.get(['openaiKey'], (result) => {
      sendResponse({ key: result.openaiKey || null });
    });
    return true;
  }

  if (message.type === 'SAVE_API_KEY') {
    chrome.storage.local.set({ openaiKey: message.key }, () => {
      sendResponse({ success: true });
    });
    return true;
  }

  if (message.type === 'OPENAI_REQUEST') {
    handleOpenAIRequest(message.payload, sendResponse);
    return true;
  }

  if (message.type === 'NAVIGATE_TAB') {
    if (sender.tab) {
      chrome.tabs.update(sender.tab.id, { url: message.url });
    }
    sendResponse({ success: true });
    return true;
  }

  if (message.type === 'OPEN_NEW_TAB') {
    chrome.tabs.create({ url: message.url });
    sendResponse({ success: true });
    return true;
  }

  if (message.type === 'GET_TAB_INFO') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        sendResponse({ url: tabs[0].url, title: tabs[0].title, id: tabs[0].id });
      }
    });
    return true;
  }
});

async function handleOpenAIRequest(payload, sendResponse) {
  try {
    const result = await chrome.storage.local.get(['openaiKey']);
    const apiKey = result.openaiKey;

    if (!apiKey) {
      sendResponse({ error: 'NO_API_KEY', message: 'Please set your OpenAI API key in Crocy settings.' });
      return;
    }

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: payload.messages,
        temperature: 0.7,
        max_tokens: 1500
      })
    });

    if (!response.ok) {
      const err = await response.json();
      sendResponse({ error: 'API_ERROR', message: err.error?.message || 'OpenAI API error' });
      return;
    }

    const data = await response.json();
    sendResponse({ success: true, content: data.choices[0].message.content });
  } catch (e) {
    sendResponse({ error: 'NETWORK_ERROR', message: e.message });
  }
}
