// Content script: adds a floating capture button and lets user click message blocks to select them.
// Selected messages are saved to chrome.storage.local for the popup to read.

(function(){
  if (window.__snipexport_injected) return;
  window.__snipexport_injected = true;
  
  console.log('ChatKeeper: Content script loaded on', window.location.href);

  // Keep-alive mechanism for SPAs
  let keepAliveInterval = setInterval(() => {
    // Just keep the script alive
  }, 1000);

  const CAPTURE_BUTTON_ID = 'snipexport_capture_btn_v1';
  const MAX_SELECTIONS = 100;
  const MAX_TEXT_LENGTH = 10000;

  let selected = new Set();
  let selectedNodesMap = {};
  let isSelectionMode = false;
  let clickHandler = null;

  // Error handling
  function logError(message, error) {
    console.error(`[ChatKeeper] ${message}`, error);
  }

  function showNotification(message, type = 'info') {
    // Remove existing notifications
    const existing = document.querySelector('.snipexport-notification');
    if (existing) existing.remove();

    const notification = document.createElement('div');
    notification.className = `snipexport-notification snipexport-${type}`;
    notification.textContent = message;
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: ${type === 'error' ? '#dc3545' : type === 'success' ? '#28a745' : '#007bff'};
      color: white;
      padding: 12px 16px;
      border-radius: 6px;
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 14px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      max-width: 300px;
      word-wrap: break-word;
    `;
    
    document.body.appendChild(notification);
    
    // Auto-remove after 3 seconds
    setTimeout(() => {
      if (notification.parentNode) {
        notification.remove();
      }
    }, 3000);
  }

  function findMessageNodes() {
    try {
      // Site-specific selectors with better coverage
      const selectors = [
        // ChatGPT - comprehensive selectors for both user and AI messages
        "[data-message-author-role='user']",
        "[data-message-author-role='assistant']", 
        ".group.w-full .markdown",
        ".text-base",
        ".whitespace-pre-wrap",
        "[data-message-id]",
        // ChatGPT message containers
        ".group.w-full",
        "[class*='message']",
        
        // Bing Chat - user and bot messages
        ".bot",
        ".user", 
        ".messages .message",
        ".chatMessage",
        "[data-author='user']",
        "[data-author='bot']",
        "[data-author='assistant']",
        
        // Google Bard/Gemini - comprehensive selectors
        "div[class*='Message']",
        "div[class*='response']",
        "div[class*='user']",
        "div[class*='assistant']",
        "[data-testid*='message']",
        "[data-testid*='user']",
        "[data-testid*='assistant']",
        ".conversation-turn",
        
        // Claude - both user and assistant
        ".message",
        "[data-testid='user-message']",
        "[data-testid='assistant-message']",
        "[class*='user-message']",
        "[class*='assistant-message']",
        
        // Generic fallbacks for any chat interface
        "main p",
        "article p", 
        ".chat p",
        "[role='dialog'] p",
        ".conversation p",
        // Additional generic selectors
        "[class*='message'] p",
        "[class*='chat'] p",
        "div[role='textbox']"
      ];
      
      const nodes = new Set();
      
      selectors.forEach(sel => {
        try {
          document.querySelectorAll(sel).forEach(n => {
            // Only include nodes with substantial text content
            const text = (n.innerText || n.textContent || '').trim();
            if (text.length > 10 && text.length < MAX_TEXT_LENGTH) {
              // Filter out system messages and summaries that might be in the UI
              const lowerText = text.toLowerCase();
              const systemIndicators = [
                'summary of', 'system:', '[summary', 'gemini can make mistakes',
                'expand menu', 'use microphone', 'explore gems', 'settings & help',
                'add files', 'expand text', 'copy response', 'more', 'new chat'
              ];
              
              const isSystemMessage = systemIndicators.some(indicator => 
                lowerText.includes(indicator)
              );
              
              if (!isSystemMessage) {
                nodes.add(n);
              }
            }
          });
        } catch (e) {
          logError(`Error with selector ${sel}`, e);
        }
      });
      
      // If no nodes found, try a more aggressive approach
      if (nodes.size === 0) {
        const allElements = document.querySelectorAll('p, div, span');
        allElements.forEach(el => {
          const text = (el.innerText || el.textContent || '').trim();
          if (text.length > 20 && text.length < MAX_TEXT_LENGTH && 
              !el.querySelector('p, div, span') && // Leaf nodes only
              !el.closest('script, style, nav, header, footer')) {
            nodes.add(el);
          }
        });
      }
      
      return Array.from(nodes);
    } catch (error) {
      logError('Error finding message nodes', error);
      return [];
    }
  }

  function toggleNode(n) {
    try {
      const id = nodeId(n);
      if (selected.has(id)) {
        selected.delete(id);
        n.classList.remove('snipexport-selected');
        n.style.cursor = '';
        n.removeAttribute('data-author');
      } else {
        if (selected.size >= MAX_SELECTIONS) {
          showNotification(`Maximum ${MAX_SELECTIONS} selections allowed`, 'error');
          return;
        }
        selected.add(id);
        n.classList.add('snipexport-selected');
        n.style.cursor = 'pointer';
        
        // Add author attribute for visual styling
        const author = detectAuthor(n);
        n.setAttribute('data-author', author);
      }
      saveSelectedToStorage();
      updateSelectionCount();
    } catch (error) {
      logError('Error toggling node', error);
    }
  }
  
  function captureAllMessages() {
    try {
      console.log('Chat Snippet Exporter: Starting auto-capture of all messages');
      
      // Find all message nodes on the page
      const messageNodes = findMessageNodes();
      console.log(`Chat Snippet Exporter: Found ${messageNodes.length} message nodes`);
      
      if (messageNodes.length === 0) {
        return [];
      }
      
      const messages = [];
      
      messageNodes.forEach((node, index) => {
        try {
          const text = (node.innerText || node.textContent || '').trim();
          if (!text || text.length < 5) return; // Skip very short messages
          
          const author = detectAuthor(node);
          const timestamp = extractTimestamp(node) || new Date().toISOString();
          
          messages.push({
            id: `auto-${index}`,
            author,
            text: text.substring(0, MAX_TEXT_LENGTH),
            timestamp,
            source: 'auto-capture'
          });
        } catch (error) {
          logError(`Error processing message node ${index}`, error);
        }
      });
      
      // Sort messages by their position in the DOM (top to bottom)
      messages.sort((a, b) => {
        const aNode = messageNodes[parseInt(a.id.split('-')[1])];
        const bNode = messageNodes[parseInt(b.id.split('-')[1])];
        return aNode.compareDocumentPosition(bNode) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
      });
      
      console.log(`Chat Snippet Exporter: Successfully captured ${messages.length} messages`);
      return messages;
      
    } catch (error) {
      logError('Error in captureAllMessages', error);
      return [];
    }
  }
  
  function extractTimestamp(node) {
    try {
      // Look for timestamp elements near the message
      const timestampSelectors = [
        'time',
        '[datetime]',
        '.timestamp',
        '.time',
        '[data-timestamp]',
        '[title*="AM"]',
        '[title*="PM"]'
      ];
      
      for (const selector of timestampSelectors) {
        const timeElement = node.querySelector(selector) || node.closest('*').querySelector(selector);
        if (timeElement) {
          const datetime = timeElement.getAttribute('datetime') || 
                          timeElement.getAttribute('data-timestamp') ||
                          timeElement.title ||
                          timeElement.textContent;
          
          if (datetime) {
            const parsed = new Date(datetime);
            if (!isNaN(parsed.getTime())) {
              return parsed.toISOString();
            }
          }
        }
      }
      
      return null;
    } catch (error) {
      return null;
    }
  }

  function detectAuthor(node) {
    // Check multiple levels up for author information
    let parent = node;
    for (let i = 0; i < 5; i++) {
      if (!parent) break;
      
      const role = parent.getAttribute('data-role') || 
                  parent.getAttribute('data-author') ||
                  parent.getAttribute('data-message-author-role') ||
                  parent.className;
      
      if (role) {
        const roleLower = role.toLowerCase();
        if (roleLower.includes('user') || roleLower.includes('human') || roleLower.includes('you')) {
          return 'user';
        } else if (roleLower.includes('bot') || roleLower.includes('assistant') || roleLower.includes('ai') || roleLower.includes('gpt') || roleLower.includes('claude') || roleLower.includes('gemini')) {
          return 'assistant';
        }
      }
      
      parent = parent.parentElement;
    }
    
    // Fallback to text analysis
    const text = (node.innerText || node.textContent || '').toLowerCase();
    const userIndicators = ['i think', 'i would', 'i need', 'can you', 'please', 'thank you'];
    const assistantIndicators = ['here is', 'i can help', 'based on', 'let me', 'certainly'];
    
    const userScore = userIndicators.filter(indicator => text.includes(indicator)).length;
    const assistantScore = assistantIndicators.filter(indicator => text.includes(indicator)).length;
    
    if (userScore > assistantScore && userScore > 0) return 'user';
    if (assistantScore > userScore && assistantScore > 0) return 'assistant';
    
    return 'unknown';
  }

  function nodeId(n) {
    try {
      // Create a more robust ID based on content and position
      const text = (n.innerText || n.textContent || '').slice(0, 200);
      const tagName = n.tagName || '';
      const position = Array.prototype.indexOf.call(document.querySelectorAll('*'), n);
      const parentId = n.parentElement ? n.parentElement.className : '';
      
      return `${text}||${tagName}::${position}::${parentId}`.replace(/[^a-zA-Z0-9|:]/g, '');
    } catch (error) {
      logError('Error creating node ID', error);
      return `error-${Date.now()}-${Math.random()}`;
    }
  }

  function saveSelectedToStorage() {
    try {
      const messages = [];
      selected.forEach(id => {
        const node = selectedNodesMap[id];
        if (!node) return;
        
        const text = (node.innerText || node.textContent || '').trim();
        if (!text) return;
        
        let author = 'unknown';
        
        // Improved author detection - check multiple levels up
        let parent = node;
        for (let i = 0; i < 5; i++) { // Check up to 5 levels up
          if (!parent) break;
          
          const role = parent.getAttribute('data-role') || 
                      parent.getAttribute('data-author') ||
                      parent.getAttribute('data-message-author-role') ||
                      parent.className;
          
          if (role) {
            const roleLower = role.toLowerCase();
            if (roleLower.includes('user') || roleLower.includes('human') || roleLower.includes('you')) {
              author = 'user';
              break;
            } else if (roleLower.includes('bot') || roleLower.includes('assistant') || roleLower.includes('ai') || roleLower.includes('gpt') || roleLower.includes('claude') || roleLower.includes('gemini')) {
              author = 'assistant';
              break;
            }
          }
          
          parent = parent.parentElement;
        }
        
        // Additional heuristics for better detection
        if (author === 'unknown') {
          const textLower = text.toLowerCase();
          
          // User message indicators
          const userIndicators = [
            'i think', 'i would', 'i need', 'i want', 'i have', 'i am', 'i was',
            'can you', 'could you', 'please', 'thank you', 'thanks',
            'what is', 'how do', 'why does', 'when should', 'where can',
            'my question', 'my problem', 'i\'m trying', 'i\'m looking'
          ];
          
          // Assistant message indicators  
          const assistantIndicators = [
            'here is', 'i can help', 'based on', 'according to', 'let me',
            'i\'ll help', 'i\'d be happy', 'certainly', 'absolutely',
            'here\'s how', 'the answer is', 'to answer your question',
            'i understand', 'i see what you mean', 'that\'s a great question'
          ];
          
          const userScore = userIndicators.filter(indicator => textLower.includes(indicator)).length;
          const assistantScore = assistantIndicators.filter(indicator => textLower.includes(indicator)).length;
          
          if (userScore > assistantScore && userScore > 0) {
            author = 'user';
          } else if (assistantScore > userScore && assistantScore > 0) {
            author = 'assistant';
          }
        }
        
        messages.push({
          id,
          author,
          text: text.substring(0, MAX_TEXT_LENGTH), // Truncate if too long
          timestamp: new Date().toISOString(),
          source: location.href
        });
      });
      
      chrome.storage.local.set({ snipexport_selected: messages }, () => {
        if (chrome.runtime.lastError) {
          logError('Failed to save selections', chrome.runtime.lastError);
        }
      });
    } catch (error) {
      logError('Error saving selections to storage', error);
    }
  }

  function updateSelectionCount() {
    const button = document.getElementById(CAPTURE_BUTTON_ID);
    if (button) {
      const count = selected.size;
      button.textContent = count > 0 ? 
        `Capture chat snippets (${count})` : 
        'Capture chat snippets';
    }
    
    // Update selection panel (more intuitive than just counter)
    updateSelectionPanel();
  }
  
  function updateSelectionPanel() {
    let panel = document.querySelector('.snipexport-selection-panel');
    
    if (selected.size === 0) {
      if (panel) {
        panel.classList.remove('visible');
        setTimeout(() => panel.remove(), 400);
      }
      return;
    }
    
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'snipexport-selection-panel';
      document.body.appendChild(panel);
    }
    
    // Count user vs assistant messages
    const userCount = Array.from(selected).filter(id => {
      const node = selectedNodesMap[id];
      return node && detectAuthor(node) === 'user';
    }).length;
    
    const assistantCount = Array.from(selected).filter(id => {
      const node = selectedNodesMap[id];
      return node && detectAuthor(node) === 'assistant';
    }).length;
    
    panel.innerHTML = `
      <div class="selection-panel-header">
        ✨ ${selected.size} Messages Selected
      </div>
      <div class="selection-panel-stats">
        👤 ${userCount} user • 🤖 ${assistantCount} assistant • 📝 Ready to save
      </div>
      <div class="selection-panel-actions">
        <button class="selection-panel-btn" id="snipexport-save-btn">
          💾 Save Selected
        </button>
        <button class="selection-panel-btn secondary" id="snipexport-clear-btn">
          🗑️ Clear All
        </button>
      </div>
    `;
    
    panel.classList.add('visible');
    
    // Add proper event listeners (CSP-compliant)
    const saveBtn = panel.querySelector('#snipexport-save-btn');
    const clearBtn = panel.querySelector('#snipexport-clear-btn');
    
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        // Try to open the extension popup
        chrome.runtime.sendMessage({ type: 'OPEN_POPUP' });
      });
    }
    
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        clearAllSelections();
      });
    }
  }
  
  function clearAllSelections() {
    // Clear visual selections
    selected.forEach(id => {
      const node = selectedNodesMap[id];
      if (node) {
        node.classList.remove('snipexport-selected');
        node.removeAttribute('data-author');
        node.style.cursor = '';
      }
    });
    
    // Clear data
    selected.clear();
    selectedNodesMap = {};
    
    // Update storage
    saveSelectedToStorage();
    updateSelectionCount();
    
    showNotification('All selections cleared', 'success');
  }

  function attachOverlayButton() {
    try {
      if (document.getElementById(CAPTURE_BUTTON_ID)) return;
      
      const btn = document.createElement('button');
      btn.id = CAPTURE_BUTTON_ID;
      btn.className = 'snipexport-btn';
      btn.textContent = 'Capture chat snippets';
      btn.title = 'Click to enter selection mode';
      btn.onclick = enterSelectionMode;
      
      // Enhanced styling
      btn.style.cssText = `
        position: fixed;
        z-index: 2147483647;
        right: 12px;
        bottom: 12px;
        background: #007bff;
        color: white;
        padding: 12px 16px;
        border-radius: 8px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        border: none;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 14px;
        transition: all 0.2s;
        max-width: 200px;
        word-wrap: break-word;
      `;
      
      btn.addEventListener('mouseenter', () => {
        btn.style.transform = 'translateY(-2px)';
        btn.style.boxShadow = '0 6px 16px rgba(0,0,0,0.4)';
      });
      
      btn.addEventListener('mouseleave', () => {
        btn.style.transform = 'translateY(0)';
        btn.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';
      });
      
      document.body.appendChild(btn);
    } catch (error) {
      logError('Error attaching overlay button', error);
    }
  }

  function enterSelectionMode() {
    try {
      if (isSelectionMode) {
        exitSelectionMode();
        return;
      }
      
      const nodes = findMessageNodes();
      if (nodes.length === 0) {
        showNotification('No chat messages found on this page', 'error');
        return;
      }
      
      isSelectionMode = true;
      selectedNodesMap = {};
      
      // Update button
      const button = document.getElementById(CAPTURE_BUTTON_ID);
      if (button) {
        button.textContent = 'Exit Selection Mode';
        button.style.background = '#dc3545';
      }
      
      // Add click handlers to nodes
      nodes.forEach((n, i) => {
        const id = nodeId(n);
        selectedNodesMap[id] = n;
        n.style.cursor = 'pointer';
        n.style.transition = 'all 0.2s';
        
        const clickHandler = function(e) {
          e.preventDefault();
          e.stopPropagation();
          toggleNode(n);
        };
        
        n.addEventListener('click', clickHandler, { capture: true });
        n._snipexport_handler = clickHandler; // Store for cleanup
      });
      
      showNotification(`Selection mode active. Click on ${nodes.length} messages to select them.`, 'success');
      
    } catch (error) {
      logError('Error entering selection mode', error);
      showNotification('Failed to enter selection mode', 'error');
    }
  }

  function exitSelectionMode() {
    try {
      isSelectionMode = false;
      
      // Update button
      const button = document.getElementById(CAPTURE_BUTTON_ID);
      if (button) {
        button.textContent = 'Capture chat snippets';
        button.style.background = '#007bff';
      }
      
      // Remove click handlers
      Object.values(selectedNodesMap).forEach(node => {
        if (node._snipexport_handler) {
          node.removeEventListener('click', node._snipexport_handler, { capture: true });
          delete node._snipexport_handler;
        }
        node.style.cursor = '';
      });
      
      selectedNodesMap = {};
      showNotification('Selection mode exited', 'info');
      
    } catch (error) {
      logError('Error exiting selection mode', error);
    }
  }

  // Keyboard shortcut handler
  function handleKeyboardShortcut(e) {
    try {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        
        const sel = window.getSelection().toString().trim();
        if (!sel) {
          showNotification('Select text first to capture', 'error');
          return;
        }
        
        if (sel.length > MAX_TEXT_LENGTH) {
          showNotification(`Text too long (max ${MAX_TEXT_LENGTH} characters)`, 'error');
          return;
        }
        
        const msg = {
          id: 'sel-' + Date.now(),
          author: 'user',
          text: sel,
          timestamp: new Date().toISOString(),
          source: location.href
        };
        
        chrome.storage.local.get(['snipexport_saved_snippets'], (res) => {
          if (chrome.runtime.lastError) {
            logError('Failed to get storage', chrome.runtime.lastError);
            return;
          }
          
          const arr = res.snipexport_saved_snippets || [];
          arr.unshift({
            id: 'local-' + Date.now(),
            title: 'Quick selection',
            content: JSON.stringify([msg], null, 2),
            metadata: JSON.stringify({
              source: location.href,
              created_at: new Date().toISOString()
            })
          });
          
          // Keep only last 50 snippets
          if (arr.length > 50) {
            arr.splice(50);
          }
          
          chrome.storage.local.set({ snipexport_saved_snippets: arr }, () => {
            if (chrome.runtime.lastError) {
              logError('Failed to save selection', chrome.runtime.lastError);
              showNotification('Failed to save selection', 'error');
            } else {
              showNotification('Selection saved locally', 'success');
            }
          });
        });
      }
    } catch (error) {
      logError('Error handling keyboard shortcut', error);
    }
  }

  // Initialize
  try {
    attachOverlayButton();
    document.addEventListener('keydown', handleKeyboardShortcut);
    
    // Re-attach button if page content changes
    const observer = new MutationObserver(() => {
      if (!document.getElementById(CAPTURE_BUTTON_ID)) {
        attachOverlayButton();
      }
    });
    
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
    
  } catch (error) {
    logError('Error initializing content script', error);
  }

  // Handle insert-from-popup: tries multiple chat input selectors across UIs
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    console.log('Chat Snippet Exporter: Received message', msg);
    
    // Handle ping messages to check if content script is alive
    if (msg && msg.type === 'PING') {
      sendResponse && sendResponse({ pong: true, url: window.location.href });
      return true;
    }
    
    // Handle auto-capture request
    if (msg && msg.type === 'AUTO_CAPTURE_CHAT') {
      console.log('Chat Snippet Exporter: Auto-capturing entire conversation');
      try {
        const allMessages = captureAllMessages();
        console.log(`Chat Snippet Exporter: Captured ${allMessages.length} messages`);
        sendResponse && sendResponse({ messages: allMessages });
      } catch (error) {
        console.error('Chat Snippet Exporter: Auto-capture failed:', error);
        sendResponse && sendResponse({ error: error.message });
      }
      return true;
    }
    
    // Handle refresh selections request
    if (msg && msg.type === 'REFRESH_SELECTIONS') {
      console.log('Chat Snippet Exporter: Refreshing selections to storage');
      saveSelectedToStorage();
      sendResponse && sendResponse({ refreshed: true, count: selected.size });
      return true;
    }
    
    try {
      if (msg && msg.type === 'SNIPEXPORT_INSERT_TEXT') {
        console.log('Chat Snippet Exporter: Processing SNIPEXPORT_INSERT_TEXT message');
        const text = (msg.payload && msg.payload.text) || '';
        console.log('Chat Snippet Exporter: Inserting text', text.substring(0, 100) + '...');
        if (!text) {
          sendResponse && sendResponse({ error: 'No text provided' });
          return;
        }

        const inputSelectors = [
          // ChatGPT - visible input selectors first
          'div[contenteditable="true"][role="textbox"]:not([style*="display: none"])',
          'div[contenteditable="true"][data-id="root"]:not([style*="display: none"])',
          'div[contenteditable="true"]:not([style*="display: none"])',
          'textarea:not([style*="display: none"])',
          'textarea[placeholder*="Ask anything" i]:not([style*="display: none"])',
          // ChatGPT - fallback selectors
          'textarea[data-id="root"]',
          'textarea[placeholder*="message" i]',
          'textarea[placeholder*="send" i]',
          'form textarea',
          'div[contenteditable="true"][role="textbox"]',
          'div[contenteditable="true"][data-id="root"]',
          // Bing / Copilot
          'textarea#searchbox',
          'textarea[class*="textArea"]',
          // Bard / Gemini
          'textarea[aria-label*="message" i]',
          'textarea[aria-label*="Enter a prompt" i]',
          // Claude
          'textarea[placeholder*="Talk to Claude" i]',
          // Generic fallbacks
          'textarea',
          'div[contenteditable="true"]'
        ];

        let target = null;
        let usedSelector = null;
        for (const sel of inputSelectors) {
          const el = document.querySelector(sel);
          if (el) { 
            target = el; 
            usedSelector = sel;
            console.log('Chat Snippet Exporter: Found input with selector:', sel);
            break; 
          }
        }

        if (!target) {
          console.log('Chat Snippet Exporter: No input found with any selector');
          showNotification('Could not find chat input on this page', 'error');
          sendResponse && sendResponse({ error: 'No input found' });
          return;
        }

        console.log('Chat Snippet Exporter: Target element found:', target.tagName, target);
        console.log('Chat Snippet Exporter: Target attributes:', {
          tagName: target.tagName,
          contenteditable: target.getAttribute('contenteditable'),
          type: target.type,
          placeholder: target.placeholder
        });

        try {
          if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
            console.log('Chat Snippet Exporter: Inserting into textarea/input');
            target.focus();
            
            // Try multiple insertion methods for ChatGPT
            console.log('Chat Snippet Exporter: Method 1 - Direct value assignment');
            target.value = text;
            target.dispatchEvent(new Event('input', { bubbles: true }));
            target.dispatchEvent(new Event('change', { bubbles: true }));
            console.log('Chat Snippet Exporter: After method 1, value is:', target.value.substring(0, 50) + '...');
            
            // If that didn't work, try simulating user typing
            if (target.value !== text) {
              console.log('Chat Snippet Exporter: Method 2 - Simulating user typing');
              target.value = '';
              target.focus();
              
              // Simulate typing character by character
              for (let i = 0; i < text.length; i++) {
                target.value += text[i];
                target.dispatchEvent(new Event('input', { bubbles: true }));
                if (i % 100 === 0) {
                  // Small delay every 100 characters to avoid overwhelming
                  setTimeout(() => {}, 1);
                }
              }
              target.dispatchEvent(new Event('change', { bubbles: true }));
              console.log('Chat Snippet Exporter: After method 2, value is:', target.value.substring(0, 50) + '...');
            }
            
            // Try clipboard approach as last resort
            if (target.value !== text) {
              console.log('Chat Snippet Exporter: Method 3 - Clipboard approach');
              try {
                navigator.clipboard.writeText(text).then(() => {
                  target.focus();
                  target.select();
                  document.execCommand('paste');
                  console.log('Chat Snippet Exporter: After method 3, value is:', target.value.substring(0, 50) + '...');
                }).catch(clipboardError => {
                  console.log('Chat Snippet Exporter: Clipboard method failed:', clipboardError);
                });
              } catch (clipboardError) {
                console.log('Chat Snippet Exporter: Clipboard method failed:', clipboardError);
              }
            }
            
          } else if (target.getAttribute('contenteditable') === 'true') {
            console.log('Chat Snippet Exporter: Inserting into contenteditable div');
            target.focus();
            
            // Clear existing content
            target.innerHTML = '';
            target.innerText = text;
            
            // Trigger multiple events for better compatibility
            target.dispatchEvent(new Event('input', { bubbles: true }));
            target.dispatchEvent(new Event('change', { bubbles: true }));
            target.dispatchEvent(new Event('keyup', { bubbles: true }));
            
            console.log('Chat Snippet Exporter: Text inserted, innerText is now:', target.innerText.substring(0, 50) + '...');
          } else {
            console.log('Chat Snippet Exporter: Unknown element type, trying generic approach');
            target.focus();
            if (target.value !== undefined) {
              target.value = text;
            } else if (target.innerText !== undefined) {
              target.innerText = text;
            } else {
              target.textContent = text;
            }
            target.dispatchEvent(new Event('input', { bubbles: true }));
            console.log('Chat Snippet Exporter: Generic insertion completed');
          }
        } catch (insertError) {
          console.error('Chat Snippet Exporter: Insertion error:', insertError);
          throw insertError;
        }

        console.log('Chat Snippet Exporter: Showing success notification');
        showNotification('Text inserted. Review and send.', 'success');
        console.log('Chat Snippet Exporter: Sending success response');
        sendResponse && sendResponse({ ok: true });
      }
    } catch (e) {
      logError('Insert text failed', e);
      sendResponse && sendResponse({ ok: false, error: e?.message });
    }
    
    // Return true to indicate we will send a response asynchronously
    return true;
  });

})();