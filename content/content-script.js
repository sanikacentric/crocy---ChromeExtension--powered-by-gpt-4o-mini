// Crocy Content Script - Main AI Browser Agent
// Injects chat UI and handles all browser interactions

(function () {
  if (document.getElementById('crocy-root')) return; // Already injected

  // ============================================================
  // STATE
  // ============================================================
  let userName = null;
  let conversationHistory = [];
  let isOpen = false;

  // ============================================================
  // BUILD UI
  // ============================================================
  const root = document.createElement('div');
  root.id = 'crocy-root';
  root.innerHTML = buildChatHTML();
  document.body.appendChild(root);

  // Load Google Font
  const fontLink = document.createElement('link');
  fontLink.rel = 'stylesheet';
  fontLink.href = 'https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;1,9..40,300&display=swap';
  document.head.appendChild(fontLink);

  // Elements
  const fab = document.getElementById('crocy-fab');
  const chat = document.getElementById('crocy-chat');
  const messagesEl = document.getElementById('crocy-messages');
  const inputEl = document.getElementById('crocy-input');
  const sendBtn = document.getElementById('crocy-send');
  const closeBtn = document.getElementById('crocy-close-btn');
  const settingsBtn = document.getElementById('crocy-settings-btn');
  const settingsPanel = document.getElementById('crocy-settings');
  const settingsBack = document.getElementById('crocy-settings-back');
  const saveSettingsBtn = document.getElementById('crocy-save-settings');
  const onboarding = document.getElementById('crocy-onboarding');
  const onboardBtn = document.getElementById('crocy-onboard-btn');
  const contextUrl = document.getElementById('crocy-context-url');

  // ============================================================
  // INIT
  // ============================================================
  async function init() {
    updateContextBar();
    
    const res = await msgBg({ type: 'GET_USER_PROFILE' });
    if (res && res.user && res.user.name) {
      userName = res.user.name;
    } else {
      // Show onboarding
      onboarding.classList.add('crocy-open');
    }
  }

  init();

  // ============================================================
  // EVENT LISTENERS
  // ============================================================
  fab.addEventListener('click', () => {
    isOpen = !isOpen;
    chat.classList.toggle('crocy-open', isOpen);
    if (isOpen) {
      updateContextBar();
      if (!userName) {
        onboarding.classList.add('crocy-open');
      } else if (conversationHistory.length === 0) {
        addAIMessage(`Hi ${userName}! 👋 I'm Crocy, your AI browser agent. I can see you're on <strong>${getDomain()}</strong>. Try saying:<br><br>
        • "Search news today"<br>
        • "How many invoices are there?"<br>
        • "Summarize this page"<br>
        • "Click the Orders tab"<br><br>
        What can I help you with?`);
      }
    }
  });

  closeBtn.addEventListener('click', () => {
    isOpen = false;
    chat.classList.remove('crocy-open');
  });

  settingsBtn.addEventListener('click', () => {
    settingsPanel.classList.add('crocy-open');
    loadSettingsValues();
  });

  settingsBack.addEventListener('click', () => {
    settingsPanel.classList.remove('crocy-open');
  });

  saveSettingsBtn.addEventListener('click', async () => {
    const apiKey = document.getElementById('crocy-api-key-input').value.trim();
    const name = document.getElementById('crocy-name-setting').value.trim();
    if (apiKey) {
      await msgBg({ type: 'SAVE_API_KEY', key: apiKey });
    }
    if (name) {
      userName = name;
      await msgBg({ type: 'SAVE_USER_PROFILE', user: { name } });
    }
    showToast('Settings saved!');
    settingsPanel.classList.remove('crocy-open');
    conversationHistory = [];
  });

  onboardBtn.addEventListener('click', async () => {
    const nameInput = document.getElementById('crocy-onboard-name');
    const name = nameInput.value.trim();
    if (!name) { nameInput.focus(); return; }
    userName = name;
    await msgBg({ type: 'SAVE_USER_PROFILE', user: { name } });
    onboarding.classList.remove('crocy-open');
    addAIMessage(`Hi ${userName}! 🐊 I'm Crocy! I can see everything on your browser and help you navigate, search, and summarize anything. What would you like to do?`);
  });

  sendBtn.addEventListener('click', handleSend);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  // ============================================================
  // CORE: HANDLE USER MESSAGE
  // ============================================================
  async function handleSend() {
    const text = inputEl.value.trim();
    if (!text) return;
    inputEl.value = '';
    inputEl.style.height = 'auto';

    if (!userName) {
      onboarding.classList.add('crocy-open');
      return;
    }

    addUserMessage(text);
    showTyping();

    // Gather page context
    const pageContext = getPageContext();
    
    // Build system prompt with page awareness
    const systemPrompt = buildSystemPrompt(pageContext);

    // Add to history
    conversationHistory.push({ role: 'user', content: text });

    // Call OpenAI
    const messages = [
      { role: 'system', content: systemPrompt },
      ...conversationHistory
    ];

    const result = await msgBg({
      type: 'OPENAI_REQUEST',
      payload: { messages }
    });

    removeTyping();

    if (result.error) {
      if (result.error === 'NO_API_KEY') {
        addAIMessage(`⚠️ Oops! I need your OpenAI API key to work. Click the <strong>⚙️</strong> button to add it.`);
      } else {
        addAIMessage(`❌ Error: ${result.message}`);
      }
      return;
    }

    const aiResponse = result.content;
    conversationHistory.push({ role: 'assistant', content: aiResponse });

    // Parse and execute any actions from AI response
    await executeAIActions(aiResponse, text, pageContext);
  }

  // ============================================================
  // AI ACTIONS ENGINE
  // ============================================================
  async function executeAIActions(aiResponse, userText, pageContext) {
    const lowerText = userText.toLowerCase();
    const lowerResponse = aiResponse.toLowerCase();
    const currentUrl = window.location.href;
    const isGoogle = currentUrl.includes('google.com');

    // Extract JSON actions if AI returned them
    let actions = null;
    const jsonMatch = aiResponse.match(/```json\n?([\s\S]*?)\n?```/);
    if (jsonMatch) {
      try { actions = JSON.parse(jsonMatch[1]); } catch (e) {}
    }

    if (actions) {
      await processStructuredActions(actions, aiResponse);
      return;
    }

    // Heuristic-based action detection
    // NEWS SEARCH
    if ((lowerText.includes('news') || lowerText.includes('search news')) && isGoogle) {
      await doGoogleNewsSearch(aiResponse);
      return;
    }

    // NAVIGATE / GO TO
    const navMatch = lowerText.match(/go to (.+?)(?:\s+tab|\s+page|$)/i);
    if (navMatch || lowerText.includes('open tab') || lowerText.includes('navigate to')) {
      const target = navMatch ? navMatch[1] : extractNavigationTarget(userText);
      await doNavigation(target, aiResponse);
      return;
    }

    // CLICK ELEMENT
    if (lowerText.includes('click') || lowerText.includes('open ')) {
      const elementTarget = extractClickTarget(userText);
      if (elementTarget) {
        await doClickElement(elementTarget, aiResponse);
        return;
      }
    }

    // SEARCH FOR something
    if (lowerText.match(/search for|find|search\s+['"]?(.+)/i) && isGoogle) {
      const searchQuery = lowerText.match(/search (?:for )?['"]?([^'"]+)/i)?.[1];
      if (searchQuery) {
        await doGoogleSearch(searchQuery, aiResponse);
        return;
      }
    }

    // PAGE SUMMARY
    if (lowerText.includes('summarize') || lowerText.includes('summary') || lowerText.includes('what is on this page')) {
      showSummaryCard(aiResponse);
      return;
    }

    // INVOICES / PAGE DATA
    if (lowerText.includes('invoice') || lowerText.includes('order') || lowerText.includes('po number')) {
      showDataCard(aiResponse, pageContext);
      return;
    }

    // DEFAULT: just show the message
    addAIMessage(formatAIText(aiResponse));
  }

  async function processStructuredActions(actions, rawResponse) {
    if (actions.action === 'navigate') {
      await doNavigation(actions.target, rawResponse);
    } else if (actions.action === 'click') {
      await doClickElement(actions.selector || actions.text, rawResponse);
    } else if (actions.action === 'search') {
      await doGoogleSearch(actions.query, rawResponse);
    } else if (actions.action === 'show_data') {
      showDataCard(rawResponse, getPageContext());
    } else {
      addAIMessage(formatAIText(rawResponse));
    }
  }

  // ============================================================
  // BROWSER ACTIONS
  // ============================================================
  async function doGoogleNewsSearch(aiResponse) {
    const cleanMsg = stripJSON(aiResponse);
    addAIMessage(`Hi ${userName}! 🗞️ Let me search for today's news...<br><br>${cleanMsg}`);
    
    setTimeout(() => {
      const searchUrl = `https://www.google.com/search?q=news+today&tbm=nws`;
      window.location.href = searchUrl;
    }, 1500);

    showCard('NEWS SEARCH', `<div class="crocy-card-title">📰 Searching News for You</div>
      <div style="color:rgba(255,255,255,0.6);font-size:12px;margin-top:4px;">Navigating to Google News...</div>
    `);
  }

  async function doGoogleSearch(query, aiResponse) {
    const cleanMsg = stripJSON(aiResponse);
    addAIMessage(`Hi ${userName}! Searching for <strong>"${query}"</strong>...<br><br>${cleanMsg}`);
    
    setTimeout(() => {
      window.location.href = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    }, 1500);
  }

  async function doNavigation(target, aiResponse) {
    const cleanMsg = stripJSON(aiResponse);
    addAIMessage(`Hi ${userName}! Navigating to <strong>${target}</strong>...<br><br>${cleanMsg}`);
    
    // Try to find tab/link on current page first
    const found = tryClickByText(target);
    if (found) {
      addAIMessage(`✅ Found and clicked the <strong>${target}</strong> tab/link on this page!`);
    } else {
      // If it looks like a URL, navigate
      if (target.includes('.') || target.startsWith('http')) {
        const url = target.startsWith('http') ? target : `https://${target}`;
        setTimeout(() => { window.location.href = url; }, 1000);
      } else {
        addAIMessage(`⚠️ Couldn't find "<strong>${target}</strong>" on this page. Try being more specific or tell me the exact link text.`);
      }
    }
  }

  async function doClickElement(target, aiResponse) {
    const cleanMsg = stripJSON(aiResponse);
    const found = tryClickByText(target);
    
    if (found) {
      addAIMessage(`Hi ${userName}! ✅ Clicked <strong>"${target}"</strong>!<br><br>${cleanMsg}`);
    } else {
      // Try by role/type
      const byAttr = document.querySelector(`[aria-label*="${target}" i], [title*="${target}" i], [name*="${target}" i]`);
      if (byAttr) {
        byAttr.click();
        addAIMessage(`Hi ${userName}! ✅ Found and clicked <strong>"${target}"</strong>!`);
      } else {
        addAIMessage(`Hi ${userName}! I tried to find <strong>"${target}"</strong> but couldn't locate it on this page.<br><br>💡 Tip: Try describing what you see on the page or give me the exact button/link text.`);
      }
    }
  }

  function tryClickByText(text) {
    const cleanText = text.toLowerCase().replace(/['"]/g, '').trim();
    
    // Try tabs, buttons, links
    const selectors = ['a', 'button', '[role="tab"]', '[role="menuitem"]', 'li', 'span', 'div'];
    
    for (const sel of selectors) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        const elText = el.textContent?.toLowerCase().trim();
        if (elText && (elText === cleanText || elText.includes(cleanText) || cleanText.includes(elText))) {
          if (el.offsetParent !== null) { // visible
            el.click();
            // Try scrolling into view
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return true;
          }
        }
      }
    }
    return false;
  }

  // ============================================================
  // PAGE CONTEXT EXTRACTOR
  // ============================================================
  function getPageContext() {
    const url = window.location.href;
    const title = document.title;
    
    // Get visible text (truncated)
    const bodyText = document.body?.innerText?.replace(/\s+/g, ' ').slice(0, 3000) || '';
    
    // Get tables
    const tables = [];
    document.querySelectorAll('table').forEach((t, i) => {
      if (i < 3) tables.push(t.innerText?.slice(0, 500));
    });

    // Get headings
    const headings = [];
    document.querySelectorAll('h1, h2, h3, h4').forEach((h, i) => {
      if (i < 10) headings.push(h.textContent?.trim());
    });

    // Get nav links
    const navItems = [];
    document.querySelectorAll('nav a, [role="navigation"] a, [role="tab"]').forEach((a, i) => {
      if (i < 20) navItems.push(a.textContent?.trim());
    });

    // Get form inputs
    const inputs = [];
    document.querySelectorAll('input, select, textarea').forEach((el, i) => {
      if (i < 10) {
        inputs.push({
          type: el.type || el.tagName,
          placeholder: el.placeholder,
          name: el.name,
          id: el.id
        });
      }
    });

    return {
      url,
      title,
      domain: getDomain(),
      bodyText,
      tables: tables.join('\n---\n'),
      headings,
      navItems,
      inputs
    };
  }

  function getDomain() {
    try {
      return new URL(window.location.href).hostname;
    } catch {
      return window.location.hostname;
    }
  }

  function buildSystemPrompt(ctx) {
    return `You are Crocy, a friendly and efficient AI browser agent. The user's name is ${userName}.

CURRENT PAGE CONTEXT:
- URL: ${ctx.url}
- Page Title: ${ctx.title}
- Navigation items visible: ${ctx.navItems.slice(0, 10).join(', ')}
- Page headings: ${ctx.headings.slice(0, 8).join(', ')}
- Page text (first 2000 chars): ${ctx.bodyText.slice(0, 2000)}
- Tables on page: ${ctx.tables.slice(0, 1000)}

YOUR BEHAVIOR:
1. Always address the user as ${userName}
2. Be concise, friendly, and action-oriented
3. When you find data on the page (invoices, orders, counts), extract and present it clearly
4. If asked to navigate or click, explain what you're doing
5. For news or search requests on Google, tell the user you'll search now
6. Format your responses with emojis where appropriate
7. When summarizing a page, pull out the key facts in bullet points
8. If the page is a business app (ERP, invoices, orders), look for specific data in the page text and tables
9. Keep responses under 200 words unless summarizing a document

IMPORTANT: If the user asks about invoices, orders, PO numbers, or business data, SCAN the page text carefully and extract actual numbers/data you find. Present it clearly.`;
  }

  // ============================================================
  // UI HELPERS
  // ============================================================
  function addUserMessage(text) {
    const div = document.createElement('div');
    div.className = 'crocy-msg crocy-msg-user';
    div.innerHTML = `
      <div class="crocy-msg-avatar crocy-avatar-user">${userName ? userName[0].toUpperCase() : 'U'}</div>
      <div class="crocy-bubble crocy-bubble-user">${escHtml(text)}</div>
    `;
    messagesEl.appendChild(div);
    scrollToBottom();
  }

  function addAIMessage(html) {
    const div = document.createElement('div');
    div.className = 'crocy-msg';
    div.innerHTML = `
      <div class="crocy-msg-avatar crocy-avatar-ai">🐊</div>
      <div class="crocy-bubble crocy-bubble-ai">${html}</div>
    `;
    messagesEl.appendChild(div);
    scrollToBottom();
  }

  function showCard(title, contentHTML) {
    const div = document.createElement('div');
    div.className = 'crocy-msg';
    div.innerHTML = `
      <div class="crocy-msg-avatar crocy-avatar-ai">🐊</div>
      <div class="crocy-bubble crocy-bubble-ai">
        <div class="crocy-card">
          <div class="crocy-card-title">${title}</div>
          ${contentHTML}
        </div>
      </div>
    `;
    messagesEl.appendChild(div);
    scrollToBottom();
  }

  function showSummaryCard(aiText) {
    const clean = stripJSON(aiText);
    const div = document.createElement('div');
    div.className = 'crocy-msg';
    div.innerHTML = `
      <div class="crocy-msg-avatar crocy-avatar-ai">🐊</div>
      <div class="crocy-bubble crocy-bubble-ai">
        <div class="crocy-card">
          <div class="crocy-card-title">📄 PAGE SUMMARY</div>
          <div style="color:rgba(255,255,255,0.75);font-size:13px;line-height:1.6;">${formatAIText(clean)}</div>
        </div>
      </div>
    `;
    messagesEl.appendChild(div);
    scrollToBottom();
  }

  function showDataCard(aiText, ctx) {
    const clean = stripJSON(aiText);
    const div = document.createElement('div');
    div.className = 'crocy-msg';
    div.innerHTML = `
      <div class="crocy-msg-avatar crocy-avatar-ai">🐊</div>
      <div class="crocy-bubble crocy-bubble-ai">
        <div class="crocy-card">
          <div class="crocy-card-title">📊 DATA FOUND ON PAGE</div>
          <div style="color:rgba(255,255,255,0.75);font-size:13px;line-height:1.6;">${formatAIText(clean)}</div>
        </div>
      </div>
    `;
    messagesEl.appendChild(div);
    scrollToBottom();
  }

  let typingEl = null;
  function showTyping() {
    typingEl = document.createElement('div');
    typingEl.className = 'crocy-msg';
    typingEl.id = 'crocy-typing';
    typingEl.innerHTML = `
      <div class="crocy-msg-avatar crocy-avatar-ai">🐊</div>
      <div class="crocy-bubble crocy-bubble-ai">
        <div class="crocy-typing"><span></span><span></span><span></span></div>
      </div>
    `;
    messagesEl.appendChild(typingEl);
    scrollToBottom();
  }

  function removeTyping() {
    const t = document.getElementById('crocy-typing');
    if (t) t.remove();
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function updateContextBar() {
    if (contextUrl) {
      contextUrl.textContent = window.location.hostname + window.location.pathname;
    }
  }

  async function loadSettingsValues() {
    const keyRes = await msgBg({ type: 'GET_API_KEY' });
    if (keyRes && keyRes.key) {
      const keyInput = document.getElementById('crocy-api-key-input');
      if (keyInput) keyInput.value = '●●●●●●●●' + keyRes.key.slice(-4);
    }
    const nameInput = document.getElementById('crocy-name-setting');
    if (nameInput && userName) nameInput.value = userName;
  }

  function showToast(msg) {
    const existing = root.querySelector('.crocy-toast');
    if (existing) existing.remove();
    const t = document.createElement('div');
    t.className = 'crocy-toast';
    t.textContent = msg;
    chat.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  function formatAIText(text) {
    return text
      .replace(/```json[\s\S]*?```/g, '')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/\n\n/g, '<br><br>')
      .replace(/\n/g, '<br>')
      .replace(/• /g, '• ')
      .trim();
  }

  function stripJSON(text) {
    return text.replace(/```json[\s\S]*?```/g, '').trim();
  }

  function escHtml(text) {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function extractNavigationTarget(text) {
    const match = text.match(/(?:go to|navigate to|open|visit)\s+['"]?([^'"]+?)['"]?(?:\s+tab|\s+page|$)/i);
    return match ? match[1].trim() : null;
  }

  function extractClickTarget(text) {
    const match = text.match(/(?:click|open|press)\s+(?:the\s+)?['"]?([^'"]+?)['"]?(?:\s+tab|\s+button|\s+link|$)/i);
    return match ? match[1].trim() : null;
  }

  // ============================================================
  // BACKGROUND MESSAGING
  // ============================================================
  function msgBg(message) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (response) => {
        resolve(response);
      });
    });
  }

  // ============================================================
  // INPUT AUTO-RESIZE
  // ============================================================
  inputEl.addEventListener('input', () => {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 100) + 'px';
  });

  // ============================================================
  // HTML TEMPLATE
  // ============================================================
  function buildChatHTML() {
    return `
    <!-- FAB Button -->
    <div id="crocy-fab">
      <div class="crocy-pulse"></div>
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2C6.48 2 2 6.48 2 12C2 13.85 2.5 15.58 3.37 17.07L2 22L6.93 20.63C8.42 21.5 10.15 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2Z" fill="#63dcbe" opacity="0.9"/>
        <circle cx="8.5" cy="11.5" r="1.5" fill="#0a0a14"/>
        <circle cx="12" cy="11.5" r="1.5" fill="#0a0a14"/>
        <circle cx="15.5" cy="11.5" r="1.5" fill="#0a0a14"/>
      </svg>
    </div>

    <!-- Chat Window -->
    <div id="crocy-chat">

      <!-- Onboarding -->
      <div id="crocy-onboarding">
        <div class="crocy-onboard-logo">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none">
            <path d="M12 2C6.48 2 2 6.48 2 12C2 13.85 2.5 15.58 3.37 17.07L2 22L6.93 20.63C8.42 21.5 10.15 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2Z" fill="#63dcbe"/>
          </svg>
        </div>
        <div class="crocy-onboard-title">Meet Crocy 🐊</div>
        <div class="crocy-onboard-sub">Your AI browser co-pilot. I can see your tabs, navigate pages, search the web, and summarize anything — just by chatting.</div>
        <input type="text" class="crocy-name-input" id="crocy-onboard-name" placeholder="What's your name?">
        <button class="crocy-btn-primary" id="crocy-onboard-btn" style="width:100%;">Let's Go! →</button>
      </div>

      <!-- Settings Panel -->
      <div id="crocy-settings">
        <div id="crocy-settings-header">
          <button class="crocy-icon-btn" id="crocy-settings-back">←</button>
          <span style="font-family:'Syne',sans-serif;font-weight:700;color:#fff;font-size:15px;">Settings</span>
        </div>
        <div id="crocy-settings-body">
          <div>
            <div class="crocy-field-label">Your Name</div>
            <input type="text" class="crocy-input-field" id="crocy-name-setting" placeholder="Enter your name">
          </div>
          <div>
            <div class="crocy-field-label">OpenAI API Key</div>
            <input type="password" class="crocy-input-field" id="crocy-api-key-input" placeholder="sk-...">
            <div class="crocy-hint" style="margin-top:6px;">Get your API key from <strong>platform.openai.com</strong>. Uses GPT-4o model.</div>
          </div>
          <button class="crocy-btn-primary" id="crocy-save-settings">Save Settings</button>
          <div class="crocy-hint">🔒 Your API key is stored locally in your browser and never sent to our servers.</div>
        </div>
      </div>

      <!-- Header -->
      <div id="crocy-header">
        <div id="crocy-header-left">
          <div id="crocy-logo">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M12 2C6.48 2 2 6.48 2 12C2 13.85 2.5 15.58 3.37 17.07L2 22L6.93 20.63C8.42 21.5 10.15 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2Z" fill="#63dcbe"/>
              <circle cx="8.5" cy="11.5" r="1.2" fill="#0a0a14"/>
              <circle cx="12" cy="11.5" r="1.2" fill="#0a0a14"/>
              <circle cx="15.5" cy="11.5" r="1.2" fill="#0a0a14"/>
            </svg>
          </div>
          <div>
            <div id="crocy-title">Crocy</div>
            <div id="crocy-subtitle">AI BROWSER AGENT</div>
          </div>
        </div>
        <div id="crocy-header-right">
          <button class="crocy-icon-btn" id="crocy-settings-btn" title="Settings">⚙️</button>
          <button class="crocy-icon-btn" id="crocy-close-btn" title="Close">✕</button>
        </div>
      </div>

      <!-- Context Bar -->
      <div id="crocy-context-bar">
        <div class="crocy-dot"></div>
        <div id="crocy-context-url">loading...</div>
      </div>

      <!-- Messages -->
      <div id="crocy-messages"></div>

      <!-- Input -->
      <div id="crocy-input-area">
        <textarea id="crocy-input" placeholder='Ask Crocy anything... "search news", "summarize page", "click Orders tab"' rows="1"></textarea>
        <button id="crocy-send">
          <svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
            <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>
          </svg>
        </button>
      </div>

    </div>
    `;
  }

})();
