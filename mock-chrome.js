// Mock Chrome APIs for local testing
window.chrome = {
  storage: {
    local: {
      get: function(keys) {
        return Promise.resolve({ userName: '', openAIKey: '' });
      },
      set: function(items) {
        return Promise.resolve();
      }
    }
  },
  tabs: {
    query: function(queryInfo) {
      const tabs = [{ id: 1, url: 'https://www.google.com' }];
      return Promise.resolve(tabs);
    },
    update: function(tabId, updateProperties) {
      console.log('Tab updated:', updateProperties.url);
      return Promise.resolve();
    }
  },
  runtime: {
    sendMessage: function(msg, callback) {
      if (msg.type === 'GET_PAGE_CONTENT') {
        if (callback) callback({
          success: true,
          data: {
            title: 'Google',
            url: 'https://www.google.com',
            domain: 'google.com',
            bodyText: 'Search the web...',
            tables: [],
            navItems: ['Images', 'News', 'Maps'],
            headings: []
          }
        });
      } else {
        if (callback) callback({ success: true });
      }
    }
  }
};

// Mock fetch to simulate OpenAI
const originalFetch = window.fetch;
window.fetch = async function(url, options) {
  if (url === 'https://api.openai.com/v1/chat/completions') {
    const body = JSON.parse(options.body);
    const lastMsg = body.messages[body.messages.length - 1].content.toLowerCase();
    
    let simulatedReply = '';
    if (lastMsg.includes('news')) {
      simulatedReply = "Hi Sanika! Here are today's top news stories 📰\nCARD_START\nCARD_TITLE:Today's Top News\nCARD_ITEMS:Tech Giants face new AI regulations in EU|US markets rally after Fed pause|Climate summit reaches record agreement|SpaceX launches 50 new Starlink satellites\nCARD_END";
    } else if (lastMsg.includes('invoice')) {
      simulatedReply = "Hi Sanika! On this page, I can see there are 41 new invoices.\n\n[[ACTION:CLICK:Invoices]]";
    } else if (lastMsg.includes('orders') || lastMsg.includes('12014291')) {
      simulatedReply = "Hi Sanika! I have gone to the orders tab and opened PO number 12014291. Here is the summary:\nCARD_START\nCARD_TITLE:PO #12014291 Summary\nSTATS:Vendor=TechSupplies Inc|Amount=$4,250.00|Status=Pending Approval|Date=Feb 24, 2026\nCARD_END\n[[ACTION:NAVIGATE:Orders]]\n[[ACTION:CLICK:12014291]]";
    } else {
      simulatedReply = "Hi Sanika! I am Crocy, your browser assistant. How can I help you today?";
    }

    // Simulate network delay
    await new Promise(r => setTimeout(r, 1500));

    return {
      ok: true,
      json: async () => ({
        choices: [
          { message: { content: simulatedReply } }
        ]
      })
    };
  }
  return originalFetch.apply(this, arguments);
};
