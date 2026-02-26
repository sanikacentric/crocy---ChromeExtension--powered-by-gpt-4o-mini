// Crocy Popup Script

document.addEventListener('DOMContentLoaded', async () => {
  const keyInput = document.getElementById('api-key');
  const nameInput = document.getElementById('user-name');
  const keyStatus = document.getElementById('key-status');
  const nameStatus = document.getElementById('name-status');

  // Load existing values
  const stored = await chrome.storage.local.get(['openaiKey', 'crocyUser']);
  if (stored.openaiKey) {
    keyInput.value = stored.openaiKey;
    keyStatus.textContent = '✅ API key saved';
    keyStatus.style.color = '#00C9A7';
  }
  if (stored.crocyUser?.name) {
    nameInput.value = stored.crocyUser.name;
    nameStatus.textContent = `✅ Hello, ${stored.crocyUser.name}!`;
    nameStatus.style.color = '#00C9A7';
  }

  document.getElementById('save-key').addEventListener('click', () => {
    const key = keyInput.value.trim();
    if (key.startsWith('sk-')) {
      chrome.storage.local.set({ openaiKey: key });
      keyStatus.textContent = '✅ Saved!';
      keyStatus.style.color = '#00C9A7';
    } else {
      keyStatus.textContent = '❌ Key should start with sk-';
      keyStatus.style.color = '#ff6b6b';
    }
  });

  document.getElementById('save-name').addEventListener('click', () => {
    const name = nameInput.value.trim();
    if (name) {
      chrome.storage.local.set({ crocyUser: { name } });
      nameStatus.textContent = `✅ Hi ${name}!`;
      nameStatus.style.color = '#00C9A7';
    }
  });
});
