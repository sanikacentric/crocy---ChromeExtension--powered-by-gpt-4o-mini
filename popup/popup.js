// Popup script for Crocy extension
document.addEventListener('DOMContentLoaded', async () => {
  const apiKeyInput = document.getElementById('api-key');
  const userNameInput = document.getElementById('user-name');
  const saveBtn = document.getElementById('save-btn');
  const status = document.getElementById('status');

  // Load existing values
  chrome.storage.local.get(['openaiKey', 'crocyUser'], (result) => {
    if (result.openaiKey) {
      apiKeyInput.placeholder = '●●●●●●●● (saved)';
    }
    if (result.crocyUser?.name) {
      userNameInput.value = result.crocyUser.name;
    }
  });

  saveBtn.addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    const name = userNameInput.value.trim();

    const saves = {};

    if (key && key !== '●●●●●●●● (saved)') {
      saves.openaiKey = key;
    }

    if (name) {
      saves.crocyUser = { name };
    }

    if (Object.keys(saves).length > 0) {
      chrome.storage.local.set(saves, () => {
        status.classList.add('show');
        saveBtn.textContent = '✅ Saved!';
        setTimeout(() => {
          status.classList.remove('show');
          saveBtn.textContent = 'Save & Activate Crocy';
        }, 2000);
      });
    } else {
      status.textContent = '⚠️ Please enter an API key or name.';
      status.style.color = 'rgba(255, 150, 100, 0.8)';
      status.style.borderColor = 'rgba(255, 150, 100, 0.3)';
      status.classList.add('show');
      setTimeout(() => status.classList.remove('show'), 2000);
    }
  });
});
