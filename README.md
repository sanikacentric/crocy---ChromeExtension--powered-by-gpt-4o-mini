# 🐊 Crocy — AI Browser Agent Chrome Extension

Crocy is your personal AI assistant that lives in Chrome's side panel. It can **read any page you're on**, take actions like clicking, navigating, and searching, and answer questions about page content — all powered by OpenAI GPT-4o.

---

## 📦 Installation (Load in Chrome)

1. Open Chrome and go to: `chrome://extensions/`
2. Enable **Developer Mode** (toggle in the top right)
3. Click **"Load unpacked"**
4. Select the `crocy-extension` folder
5. Click the Crocy icon in your toolbar → the side panel opens!

---

## 🔑 Setup

1. When prompted, enter your **first name**
2. Click the ⚙ API Key button and enter your **OpenAI API key** (`sk-...`)
   - Get one at: https://platform.openai.com/api-keys
   - GPT-4o is used by default (you can edit `sidepanel.js` to use `gpt-4o-mini` for lower cost)
3. Start chatting!

---

## 💬 Example Commands

### On Google / any website:
- *"Crocy, search news today"*
- *"Summarize this page"*
- *"What is this page about?"*

### On test.supplier.corcentric.net:
- *"How many new invoices do I have?"*
- *"Go to the Orders tab"*
- *"Open PO number 12014291 and summarize it"*
- *"Find invoice #INV-5091"*

### General:
- *"Click the Submit button"*
- *"Search for quarterly reports"*
- *"What are the key numbers on this page?"*

---

## 🛠 How It Works

| Component | Role |
|-----------|------|
| `manifest.json` | Extension config, permissions |
| `background.js` | Injects scripts, handles tab interaction |
| `content.js` | Runs on every page |
| `sidepanel.html` | The chat UI |
| `sidepanel.js` | AI logic, OpenAI calls, action handling |

### Flow:
1. You type a message in the side panel
2. Crocy grabs the current page's content (URL, text, tables, nav items)
3. Sends it to OpenAI GPT-4o with a system prompt
4. GPT-4o returns a reply + optional `[[ACTION:TYPE:PAYLOAD]]` commands
5. Crocy executes those actions on the page (click, navigate, search)
6. Response is displayed with rich cards in the chat

---

## 🔒 Privacy

- Your OpenAI key is stored **locally** in Chrome storage only
- Page content is sent to OpenAI's API for processing
- No data is stored on any server

---

## 🚀 Customization

Edit `sidepanel.js`:
- Change `gpt-4o` to `gpt-4o-mini` in the fetch call to reduce API costs
- Modify the system prompt to specialize Crocy for your specific tools
- Add more `[[ACTION:TYPE]]` handlers in `executeAction()`

---

## ⚠️ Troubleshooting

| Issue | Fix |
|-------|-----|
| Side panel doesn't open | Click the Crocy icon in toolbar |
| "API error" | Check your OpenAI key and billing |
| Actions not working | Some sites block script injection |
| Extension not loading | Check Chrome is in Developer Mode |

---

Made with 🐊 by Crocy
