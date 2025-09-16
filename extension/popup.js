// popup.js: reads selected messages from chrome.storage.local and allows saving to local backend
document.getElementById('refreshBtn').addEventListener('click', refresh);
document.getElementById('saveBtn').addEventListener('click', showPreviewModal);
document.getElementById('branchBtn').addEventListener('click', createConversationBranchWithAutoCapture);
document.getElementById('templatesBtn').addEventListener('click', showTemplatesModal);

// Configuration
const BACKEND_URL = 'http://localhost:8080';
const MAX_RETRIES = 3;
const RETRY_DELAY = 1000;
const MAX_TOKENS = 8000; // Conservative limit for most models
const CHARS_PER_TOKEN = 4; // Rough estimate: 1 token ≈ 4 characters

// State management
let isLoading = false;
let availableProviders = [];

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  await loadProviders();
  refresh();
});

async function loadProviders() {
  try {
    const response = await fetchWithRetry(`${BACKEND_URL}/api/providers`);
    const data = await response.json();
    availableProviders = data.providers || [];
    updateProviderUI();
  } catch (error) {
    console.warn('Failed to load providers:', error);
    availableProviders = []; // No fallback - let UI show the proper message
    updateProviderUI();
  }
}

function updateProviderUI() {
  const providerSelect = document.getElementById('providerSelect');
  if (providerSelect) {
    providerSelect.innerHTML = '';
    
    if (availableProviders.length === 0) {
      // Show fallback message when no providers are configured
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'No AI providers configured';
      option.disabled = true;
      providerSelect.appendChild(option);
    } else {
      availableProviders.forEach(provider => {
        const option = document.createElement('option');
        option.value = provider;
        option.textContent = provider.charAt(0).toUpperCase() + provider.slice(1);
        providerSelect.appendChild(option);
      });
    }
  }
}

async function refresh() {
  if (isLoading) return;
  
  const list = document.getElementById('list');
  const status = document.getElementById('status');
  
  try {
    isLoading = true;
    list.innerHTML = '<div class="loading">Loading...</div>';
    status.textContent = '';
    
    // Force refresh from active tab if needed
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        await chrome.tabs.sendMessage(tab.id, { type: 'REFRESH_SELECTIONS' });
      }
    } catch (e) {
      // Content script might not be loaded, that's okay
      console.log('Could not refresh from content script:', e.message);
    }
    
    const res = await new Promise((resolve) => {
      chrome.storage.local.get(['snipexport_selected', 'snipexport_saved_snippets', 'snipexport_branches'], resolve);
    });
    
    const sel = res.snipexport_selected || [];
    const saved = res.snipexport_saved_snippets || [];
    const branches = res.snipexport_branches || [];
    
    list.innerHTML = '';
    
    // Debug: Log what we found
    console.log('Popup refresh:', { selections: sel.length, saved: saved.length, branches: branches.length });
    
    if (sel.length === 0 && saved.length === 0 && branches.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🎯</div>
          <div class="empty-title">Get Started</div>
          <div class="empty-steps">
            <div class="step">1️⃣ Click <strong>"Capture chat snippets"</strong> on any AI chat page</div>
            <div class="step">2️⃣ Select messages by clicking on them</div>
            <div class="step">3️⃣ Use the floating panel to save or create branches</div>
          </div>
          <div class="empty-tip">💡 Tip: Use <strong>"Create Branch"</strong> to auto-capture entire conversations!</div>
        </div>
      `;
      return;
    }
    
    if (sel.length > 0) {
      const heading = document.createElement('div');
      heading.className = 'section-heading';
      heading.textContent = `Current Selections (${sel.length})`;
      list.appendChild(heading);
      
      sel.forEach((m, idx) => {
        const d = document.createElement('div');
        d.className = 'snippet';
        d.innerHTML = `
          <div class="snippet-header">
            <strong>${escapeHtml(m.author)}</strong>
            <span class="snippet-id">#${idx + 1}</span>
          </div>
          <pre class="snippet-content">${escapeHtml(m.text)}</pre>
        `;
        list.appendChild(d);
      });
    }
    
    if (saved.length > 0) {
      const heading = document.createElement('div');
      heading.className = 'section-heading';
      heading.textContent = `Saved Snippets (${saved.length})`;
      list.appendChild(heading);
      
      saved.forEach(s => {
        const d = document.createElement('div');
        d.className = 'snippet saved-snippet';
        d.innerHTML = `
          <div class="snippet-header">
            <strong>${escapeHtml(s.title || s.id)}</strong>
            <span class="snippet-id">${s.id.substring(0, 8)}...</span>
          </div>
          <pre class="snippet-content">${escapeHtml(s.content.substring(0, 200))}${s.content.length > 200 ? '...' : ''}</pre>
          <div class="snippet-actions">
            <button data-id="${s.id}" class="exportBtn">Export</button>
            <button data-id="${s.id}" class="loadBtn">Load to page</button>
            <button data-id="${s.id}" class="deleteBtn">Delete</button>
          </div>
        `;
        list.appendChild(d);
      });
      
      // Add event listeners
      document.querySelectorAll('.exportBtn').forEach(btn => {
        btn.addEventListener('click', () => exportSaved(btn.dataset.id));
      });
      document.querySelectorAll('.loadBtn').forEach(btn => {
        btn.addEventListener('click', () => loadSavedToPage(btn.dataset.id));
      });
      
      document.querySelectorAll('.deleteBtn').forEach(btn => {
        btn.addEventListener('click', () => deleteSaved(btn.dataset.id));
      });
    }
    
    // Show conversation branches
    if (branches.length > 0) {
      const heading = document.createElement('div');
      heading.className = 'section-heading';
      heading.textContent = `Conversation Branches (${branches.length})`;
      list.appendChild(heading);
      
      branches.forEach(branch => {
        const d = document.createElement('div');
        d.className = 'snippet branch-snippet';
        const captureType = branch.auto_captured ? '🤖 Auto-captured' : '✋ Manual';
        const compressionNote = branch.was_compressed ? ' (Compressed)' : '';
        
        d.innerHTML = `
          <div class="snippet-header">
            <strong>${escapeHtml(branch.name)}</strong>
            <span class="snippet-id">${branch.messages.length} messages ${captureType}${compressionNote}</span>
          </div>
          <pre class="snippet-content">${escapeHtml(branch.messages.slice(0, 2).map(m => (m.author ? `${m.author}: ` : '') + (m.text || '')).join('\n').substring(0, 200))}${branch.messages.length > 2 ? '...' : ''}</pre>
          <div class="snippet-actions">
            <button data-id="${branch.id}" class="loadBranchBtn">Load Branch</button>
            <button data-id="${branch.id}" class="editBranchBtn">Edit Name</button>
            <button data-id="${branch.id}" class="deleteBranchBtn">Delete</button>
          </div>
        `;
        list.appendChild(d);
      });
      
      // Add event listeners for branches
      document.querySelectorAll('.loadBranchBtn').forEach(btn => {
        btn.addEventListener('click', () => loadBranchToPage(btn.dataset.id));
      });
      
      document.querySelectorAll('.editBranchBtn').forEach(btn => {
        btn.addEventListener('click', () => editBranchName(btn.dataset.id));
      });
      
      document.querySelectorAll('.deleteBranchBtn').forEach(btn => {
        btn.addEventListener('click', () => deleteBranch(btn.dataset.id));
      });
    }
    
  } catch (error) {
    console.error('Refresh failed:', error);
    showError('Failed to refresh data: ' + error.message);
  } finally {
    isLoading = false;
  }
}

function generateSmartName(messages) {
  if (!messages || messages.length === 0) return 'Untitled Branch';
  
  // Extract all text content
  const allText = messages.map(m => m.text || '').join(' ').toLowerCase();
  
  // Common topic keywords and their friendly names
  const topicMap = {
    // Programming & Tech
    'javascript': 'JavaScript Discussion',
    'python': 'Python Discussion', 
    'react': 'React Discussion',
    'node': 'Node.js Discussion',
    'api': 'API Discussion',
    'database': 'Database Discussion',
    'sql': 'SQL Discussion',
    'html': 'HTML Discussion',
    'css': 'CSS Discussion',
    'git': 'Git Discussion',
    'docker': 'Docker Discussion',
    'aws': 'AWS Discussion',
    'cloud': 'Cloud Discussion',
    'machine learning': 'ML Discussion',
    'ai': 'AI Discussion',
    'data science': 'Data Science Discussion',
    
    // Business & Work
    'project': 'Project Discussion',
    'meeting': 'Meeting Notes',
    'strategy': 'Strategy Discussion',
    'budget': 'Budget Discussion',
    'marketing': 'Marketing Discussion',
    'sales': 'Sales Discussion',
    'customer': 'Customer Discussion',
    'product': 'Product Discussion',
    
    // General Topics
    'help': 'Help Request',
    'question': 'Q&A Session',
    'problem': 'Problem Solving',
    'tutorial': 'Tutorial Discussion',
    'explanation': 'Explanation Request',
    'review': 'Code Review',
    'debug': 'Debugging Session',
    'optimization': 'Optimization Discussion',
    'performance': 'Performance Discussion',
    'security': 'Security Discussion',
    'testing': 'Testing Discussion',
    'deployment': 'Deployment Discussion'
  };
  
  // Find the most relevant topic
  let bestMatch = '';
  let bestScore = 0;
  
  for (const [keyword, friendlyName] of Object.entries(topicMap)) {
    const score = (allText.match(new RegExp(keyword, 'gi')) || []).length;
    if (score > bestScore) {
      bestScore = score;
      bestMatch = friendlyName;
    }
  }
  
  // If we found a good match, use it
  if (bestMatch && bestScore > 0) {
    return bestMatch;
  }
  
  // Fallback: Extract key phrases from the first message
  const firstMessage = messages[0]?.text || '';
  if (firstMessage.length > 0) {
    // Extract the first sentence or first 50 characters
    const firstSentence = firstMessage.split(/[.!?]/)[0].trim();
    if (firstSentence.length > 10 && firstSentence.length < 60) {
      return firstSentence;
    }
    
    // If first sentence is too long, truncate it
    if (firstSentence.length >= 60) {
      return firstSentence.substring(0, 57) + '...';
    }
  }
  
  // Final fallback: Generate based on message count and content
  const messageCount = messages.length;
  const hasUserMessages = messages.some(m => m.author === 'user');
  const hasAssistantMessages = messages.some(m => m.author === 'assistant');
  
  if (hasUserMessages && hasAssistantMessages) {
    return `Conversation (${messageCount} messages)`;
  } else if (hasUserMessages) {
    return `User Messages (${messageCount})`;
  } else if (hasAssistantMessages) {
    return `AI Responses (${messageCount})`;
  }
  
  return `Branch (${messageCount} messages)`;
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function showPreviewModal() {
  try {
    const { snipexport_selected = [] } = await new Promise((resolve) => chrome.storage.local.get(['snipexport_selected'], resolve));
    
    if (snipexport_selected.length === 0) {
      showError('No selections to preview. Use "Capture chat snippets" to select messages first.');
      return;
    }

    // Create modal
    const modal = document.createElement('div');
    modal.className = 'preview-modal';
    
    const smartName = generateSmartName(snipexport_selected);
    const totalChars = snipexport_selected.reduce((sum, msg) => sum + (msg.text || '').length, 0);
    const estimatedTokens = Math.ceil(totalChars / CHARS_PER_TOKEN);
    
    modal.innerHTML = `
      <div class="preview-content">
        <div class="preview-header">
          <h3>Preview: ${escapeHtml(smartName)}</h3>
          <button class="preview-close">×</button>
        </div>
        <div class="preview-body">
          <div class="preview-stats">
            📊 <strong>${snipexport_selected.length}</strong> messages • 
            📝 <strong>${totalChars.toLocaleString()}</strong> characters • 
            🧮 <strong>~${estimatedTokens}</strong> tokens
          </div>
          <div class="category-selector">
            <label for="category-select">📂 Category:</label>
            <select id="category-select" class="category-select">
              <option value="">No category</option>
              <option value="work">💼 Work</option>
              <option value="code">💻 Code</option>
              <option value="learning">📚 Learning</option>
              <option value="research">🔬 Research</option>
              <option value="personal">👤 Personal</option>
              <option value="debug">🐛 Debugging</option>
              <option value="meeting">🤝 Meeting</option>
              <option value="idea">💡 Ideas</option>
            </select>
          </div>
          ${snipexport_selected.map((msg, index) => `
            <div class="preview-message ${msg.author || 'unknown'}">
              <div class="preview-message-header">${msg.author || 'unknown'} • Message ${index + 1}</div>
              <div class="preview-message-text">${escapeHtml((msg.text || '').substring(0, 300))}${(msg.text || '').length > 300 ? '...' : ''}</div>
            </div>
          `).join('')}
        </div>
        <div class="preview-footer">
          <button class="preview-cancel">Cancel</button>
          <button class="preview-save">💾 Save to Backend</button>
        </div>
      </div>
    `;
    
    document.body.appendChild(modal);
    
    // Show modal with animation
    setTimeout(() => modal.classList.add('visible'), 10);
    
    // Event listeners
    modal.querySelector('.preview-close').addEventListener('click', closePreviewModal);
    modal.querySelector('.preview-cancel').addEventListener('click', closePreviewModal);
    modal.querySelector('.preview-save').addEventListener('click', () => {
      const selectedCategory = modal.querySelector('#category-select').value;
      closePreviewModal();
      saveSelectedToBackend(selectedCategory);
    });
    
    // Close on backdrop click
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closePreviewModal();
    });
    
  } catch (error) {
    console.error('Preview failed:', error);
    showError('Preview failed: ' + error.message);
  }
}

function closePreviewModal() {
  const modal = document.querySelector('.preview-modal');
  if (modal) {
    modal.classList.remove('visible');
    setTimeout(() => modal.remove(), 300);
  }
}

async function showTemplatesModal() {
  const templates = [
    {
      id: 'debug-session',
      name: '🐛 Debug Session',
      description: 'Save error messages and debugging steps',
      category: 'debug',
      prompt: 'I encountered an error and need to save the debugging process.',
      example: 'Error: Cannot read property... \nUser: What could cause this?\nAssistant: This error typically occurs when...'
    },
    {
      id: 'code-review',
      name: '👀 Code Review',
      description: 'Document code review feedback and suggestions',
      category: 'code',
      prompt: 'Please review this code and provide feedback.',
      example: 'User: Can you review this function?\nAssistant: Here are some improvements...'
    },
    {
      id: 'learning-notes',
      name: '📚 Learning Notes',
      description: 'Save educational content and explanations',
      category: 'learning',
      prompt: 'I want to learn about [topic]. Please explain...',
      example: 'User: How does React hooks work?\nAssistant: React hooks are functions that...'
    },
    {
      id: 'meeting-summary',
      name: '🤝 Meeting Summary',
      description: 'Capture meeting discussions and decisions',
      category: 'meeting',
      prompt: 'Summarize the key points from our discussion.',
      example: 'Key decisions made: 1. Project timeline... 2. Resource allocation...'
    },
    {
      id: 'research-findings',
      name: '🔬 Research Findings',
      description: 'Document research results and insights',
      category: 'research',
      prompt: 'What are the latest findings on [topic]?',
      example: 'Recent studies show that... Key insights include...'
    },
    {
      id: 'idea-brainstorm',
      name: '💡 Idea Brainstorm',
      description: 'Save creative ideas and brainstorming sessions',
      category: 'idea',
      prompt: 'Let\'s brainstorm ideas for [project/problem].',
      example: 'Idea 1: What if we... Idea 2: Another approach could be...'
    }
  ];

  const modal = document.createElement('div');
  modal.className = 'preview-modal';
  
  modal.innerHTML = `
    <div class="preview-content">
      <div class="preview-header">
        <h3>📋 Quick Templates</h3>
        <button class="preview-close">×</button>
      </div>
      <div class="preview-body">
        <div class="preview-stats">
          Choose a template to quickly start a conversation or organize existing content.
        </div>
        <div class="templates-grid">
          ${templates.map(template => `
            <div class="template-card" data-template-id="${template.id}">
              <div class="template-header">
                <span class="template-name">${template.name}</span>
              </div>
              <div class="template-description">${template.description}</div>
              <div class="template-example">"${template.example}"</div>
            </div>
          `).join('')}
        </div>
      </div>
      <div class="preview-footer">
        <button class="template-cancel">Close</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
  setTimeout(() => modal.classList.add('visible'), 10);
  
  // Event listeners
  modal.querySelector('.preview-close').addEventListener('click', () => {
    modal.classList.remove('visible');
    setTimeout(() => modal.remove(), 300);
  });
  
  modal.querySelector('.template-cancel').addEventListener('click', () => {
    modal.classList.remove('visible');
    setTimeout(() => modal.remove(), 300);
  });
  
  // Template card clicks
  modal.querySelectorAll('.template-card').forEach(card => {
    card.addEventListener('click', () => {
      const templateId = card.dataset.templateId;
      const template = templates.find(t => t.id === templateId);
      useTemplate(template);
      modal.classList.remove('visible');
      setTimeout(() => modal.remove(), 300);
    });
  });
  
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.remove('visible');
      setTimeout(() => modal.remove(), 300);
    }
  });
}

async function useTemplate(template) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      showError('No active tab');
      return;
    }
    
    // Insert the template prompt into the chat
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { 
        type: 'SNIPEXPORT_INSERT_TEXT', 
        payload: { text: template.prompt } 
      });
      showSuccess(`Template "${template.name}" inserted! Start your conversation.`);
      
      // Auto-set category for future saves
      const categoryFilter = document.getElementById('categoryFilter');
      if (categoryFilter && template.category) {
        categoryFilter.value = template.category;
      }
      
    } catch (error) {
      if (error.message.includes('Could not establish connection')) {
        showError('Content script not loaded. Please refresh the page and try again.');
      } else {
        showError('Failed to insert template: ' + error.message);
      }
    }
  } catch (error) {
    console.error('Template use failed:', error);
    showError('Template failed: ' + error.message);
  }
}

async function saveSelectedToBackend(category = '') {
  if (isLoading) return;
  
  const status = document.getElementById('status');
  
  try {
    isLoading = true;
    status.textContent = 'Checking for duplicates...';
    status.className = 'status-info';
    
    const res = await new Promise((resolve) => {
      chrome.storage.local.get(['snipexport_selected'], resolve);
    });
    
    const sel = res.snipexport_selected || [];
    if (sel.length === 0) {
      showError('No selections to save');
      return;
    }
    
    // Check for duplicates
    const duplicateInfo = await checkForDuplicates(sel);
    if (duplicateInfo.hasDuplicates) {
      const shouldContinue = await showDuplicateWarning(duplicateInfo);
      if (!shouldContinue) {
        return;
      }
    }
    
    // Validate selections
    if (sel.length > 100) {
      showError('Too many selections (max 100)');
      return;
    }
    
    // Build content as JSON array of messages
    const content = JSON.stringify(sel, null, 2);
    const smartName = generateSmartName(sel);
    
    const payload = {
      user_id: 'extension-user',
      title: smartName,
      content: content,
      category: category,
      metadata: JSON.stringify({
        source: location.href,
        created_at: new Date().toISOString(),
        message_count: sel.length,
        category: category
      })
    };
    
    const response = await fetchWithRetry(`${BACKEND_URL}/api/snippets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(`Server error: ${response.status} - ${errorData.error || response.statusText}`);
    }
    
    const data = await response.json();
    
    // Save locally as well
    const localRes = await new Promise((resolve) => {
      chrome.storage.local.get(['snipexport_saved_snippets'], resolve);
    });
    
    const arr = localRes.snipexport_saved_snippets || [];
    arr.unshift({
      id: data.id,
      title: payload.title,
      content: payload.content,
      metadata: payload.metadata
    });
    
    // Keep only last 50 snippets locally
    if (arr.length > 50) {
      arr.splice(50);
    }
    
    await new Promise((resolve) => {
      chrome.storage.local.set({ snipexport_saved_snippets: arr }, resolve);
    });
    
    showSuccess(`Saved snippet: ${data.id.substring(0, 8)}...`);
    refresh();
    
  } catch (error) {
    console.error('Save failed:', error);
    showError('Save failed: ' + error.message);
  } finally {
    isLoading = false;
  }
}

async function exportSaved(id) {
  if (isLoading) return;
  
  const status = document.getElementById('status');
  const providerSelect = document.getElementById('providerSelect');
  const provider = (providerSelect && providerSelect.value) ? providerSelect.value : 'openai';
  
  try {
    isLoading = true;
    status.textContent = 'Exporting...';
    status.className = 'status-info';
    
    // Find snippet in storage
    const res = await new Promise((resolve) => {
      chrome.storage.local.get(['snipexport_saved_snippets'], resolve);
    });
    
    const arr = res.snipexport_saved_snippets || [];
    const s = arr.find(x => x.id === id);
    
    if (!s) {
      showError('Snippet not found');
      return;
    }
    
    const response = await fetchWithRetry(`${BACKEND_URL}/api/snippets/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        snippet_id: id,
        provider: provider,
        options: {
          include_metadata: true,
          format: 'detailed'
        }
      })
    });
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(`Export failed: ${response.status} - ${errorData.error || response.statusText}`);
    }
    
    const result = await response.json();
    
    if (result.error) {
      if (result.error.includes('No AI provider configured')) {
        showError('AI analysis not available. Configure an OpenAI API key in the backend to enable real analysis.');
      } else {
        showError(`Export error: ${result.error}`);
      }
      return;
    }
    
    // Show detailed results
    showExportResults(result);
    
  } catch (error) {
    console.error('Export failed:', error);
    showError('Export failed: ' + error.message);
  } finally {
    isLoading = false;
  }
}

async function createConversationBranchWithAutoCapture() {
  const button = document.getElementById('branchBtn');
  const originalText = button.textContent;
  
  try {
    // Show loading state
    button.classList.add('loading');
    button.textContent = 'Capturing...';
    
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      showError('No active tab');
      return;
    }
    
    showProgress('Capturing entire conversation...');
    
    // Request the content script to capture all messages
    const response = await chrome.tabs.sendMessage(tab.id, { 
      type: 'AUTO_CAPTURE_CHAT' 
    });
    
    if (!response || !response.messages || response.messages.length === 0) {
      showError('No conversation found on this page');
      return;
    }
    
    let messages = response.messages;
    const totalChars = messages.reduce((sum, msg) => sum + (msg.text || '').length, 0);
    const estimatedTokens = Math.ceil(totalChars / CHARS_PER_TOKEN);
    
    console.log(`Captured ${messages.length} messages, ~${estimatedTokens} tokens`);
    
    let wasCompressed = false;
    
    // If content exceeds token limit, summarize older messages
    if (estimatedTokens > MAX_TOKENS) {
      const result = await compressConversation(messages);
      messages = result.messages;
      wasCompressed = true;
      
      showSuccess(`Conversation captured and compressed (${result.originalCount} → ${result.finalCount} messages)`);
    } else {
      showSuccess(`Full conversation captured (${messages.length} messages, ~${estimatedTokens} tokens)`);
    }
    
    // Generate smart name
    const suggestedName = generateSmartName(messages);
    const branchName = prompt(
      `Create branch with full conversation context:\n\n` +
      `Messages: ${messages.length}\n` +
      `Estimated tokens: ~${Math.ceil(messages.reduce((sum, msg) => sum + (msg.text || '').length, 0) / CHARS_PER_TOKEN)}\n` +
      `${wasCompressed ? 'Note: Older messages were summarized to fit token limits\n' : ''}\n` +
      `Suggested name: "${suggestedName}"`,
      suggestedName
    );
    
    if (!branchName) return;
    
    // Create the branch
    const branch = {
      id: 'branch-' + Date.now(),
      name: branchName,
      messages: messages,
      created_at: new Date().toISOString(),
      source_url: tab.url,
      auto_captured: true,
      was_compressed: wasCompressed
    };
    
    const { snipexport_branches = [] } = await new Promise((resolve) => chrome.storage.local.get(['snipexport_branches'], resolve));
    snipexport_branches.unshift(branch);
    
    if (snipexport_branches.length > 20) {
      snipexport_branches.splice(20);
    }
    
    await new Promise((resolve) => chrome.storage.local.set({ snipexport_branches }, resolve));
    
    showSuccess(`Branch "${branchName}" created with full context!`);
    refresh();
    
  } catch (error) {
    console.error('Auto capture failed:', error);
    if (error.message.includes('Could not establish connection')) {
      showError('Content script not loaded. Please refresh the page and try again.');
    } else {
      showError('Auto capture failed: ' + error.message);
    }
  } finally {
    // Restore button state
    button.classList.remove('loading');
    button.textContent = originalText;
  }
}

async function compressConversation(messages) {
  // Check if compression is disabled
  const disableCompression = document.getElementById('disableCompression')?.checked;
  
  // If compression is disabled or conversation is short, don't compress
  if (disableCompression || messages.length <= 20) {
    return {
      messages: messages,
      originalCount: messages.length,
      finalCount: messages.length,
      compressionRatio: 1
    };
  }
  
  // Keep the last 70% of messages as-is for better context
  const keepRecentCount = Math.ceil(messages.length * 0.7);
  const recentMessages = messages.slice(-keepRecentCount);
  const oldMessages = messages.slice(0, -keepRecentCount);
  
  // Create a more readable summary of older messages
  const summaryMessages = [];
  
  if (oldMessages.length > 0) {
    // Create a single, well-structured summary instead of fragments
    const userMessages = oldMessages.filter(m => m.author === 'user');
    const assistantMessages = oldMessages.filter(m => m.author === 'assistant');
    
    // Extract key topics from user questions
    const keyTopics = userMessages
      .map(m => m.text.substring(0, 100))
      .filter(text => text.length > 10)
      .slice(0, 5); // Top 5 topics
    
    // Create a clean summary
    const summaryText = [
      `Earlier in this conversation (${oldMessages.length} messages):`,
      keyTopics.length > 0 ? `• Topics discussed: ${keyTopics.join(', ')}` : '',
      `• ${userMessages.length} user messages, ${assistantMessages.length} assistant responses`,
      '• [This summary preserves context while reducing token usage]'
    ].filter(line => line).join('\n');
    
    summaryMessages.push({
      id: 'conversation-summary',
      author: 'system',
      text: summaryText,
      timestamp: oldMessages[0].timestamp || new Date().toISOString(),
      is_summary: true
    });
  }
  
  const finalMessages = [...summaryMessages, ...recentMessages];
  
  return {
    messages: finalMessages,
    originalCount: messages.length,
    finalCount: finalMessages.length,
    compressionRatio: messages.length / finalMessages.length
  };
}

async function testInsert() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      showError('No active tab');
      return;
    }
    
    console.log('Testing insert to tab', tab.id);
    
    // First ping the content script to see if it's alive
    try {
      const pingResponse = await chrome.tabs.sendMessage(tab.id, { type: 'PING' });
      console.log('Ping response:', pingResponse);
    } catch (pingError) {
      console.log('Ping failed, content script not loaded:', pingError.message);
      showError('Content script not loaded. Please refresh the page and try again.');
      return;
    }
    
    const response = await chrome.tabs.sendMessage(tab.id, { 
      type: 'SNIPEXPORT_INSERT_TEXT', 
      payload: { text: 'Test message from extension' } 
    });
    console.log('Test insert response:', response);
    showSuccess('Test insert sent - check console');
  } catch (error) {
    console.error('Test insert error:', error);
    showError('Test insert failed: ' + error.message);
  }
}

// This function is kept for potential future use with manual selections
async function createConversationBranch() {
  try {
    const { snipexport_selected = [] } = await new Promise((resolve) => chrome.storage.local.get(['snipexport_selected'], resolve));
    if (snipexport_selected.length === 0) {
      showError('No selections to create branch from. Use "Create Branch" for full conversation capture.');
      return;
    }

    // Generate smart name suggestion
    const suggestedName = generateSmartName(snipexport_selected);
    
    // Get branch name from user with suggestion
    const branchName = prompt(`Create branch from selected messages:\n(Suggested: "${suggestedName}")`, suggestedName);
    if (!branchName) return;

    // Create a conversation branch
    const branch = {
      id: 'branch-' + Date.now(),
      name: branchName,
      messages: snipexport_selected,
      created_at: new Date().toISOString(),
      source_url: location.href,
      auto_captured: false
    };

    // Save branch
    const { snipexport_branches = [] } = await new Promise((resolve) => chrome.storage.local.get(['snipexport_branches'], resolve));
    snipexport_branches.unshift(branch);
    
    // Keep only last 20 branches
    if (snipexport_branches.length > 20) {
      snipexport_branches.splice(20);
    }

    await new Promise((resolve) => chrome.storage.local.set({ snipexport_branches }, resolve));
    
    showSuccess(`Created branch: ${branchName}`);
    refresh();
  } catch (error) {
    console.error('Create branch failed:', error);
    showError('Create branch failed: ' + error.message);
  }
}

async function loadSavedToPage(id) {
  try {
    const { snipexport_saved_snippets = [] } = await new Promise((resolve) => chrome.storage.local.get(['snipexport_saved_snippets'], resolve));
    const s = snipexport_saved_snippets.find(x => x.id === id);
    if (!s) {
      showError('Snippet not found');
      return;
    }

    // Prefer inserting just the plain text from messages array if possible
    let textToInsert = '';
    try {
      const parsed = JSON.parse(s.content);
      if (Array.isArray(parsed)) {
        textToInsert = parsed.map(m => (m.author ? `${m.author}: ` : '') + (m.text || '')).join('\n');
      }
    } catch(_) {}
    if (!textToInsert) textToInsert = s.content;

    // Send to active tab to insert into chat input
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      showError('No active tab');
      return;
    }
    
    try {
      console.log('Sending message to tab', tab.id, 'with text length:', textToInsert.length);
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'SNIPEXPORT_INSERT_TEXT', payload: { text: textToInsert } });
      console.log('Message response:', response);
      showSuccess('Loaded to page input');
    } catch (error) {
      console.error('Load to page error:', error);
      if (error.message.includes('Could not establish connection')) {
        showError('Content script not loaded on this page. Please refresh the page and try again.');
      } else {
        showError('Load failed: ' + error.message);
      }
    }
  } catch (error) {
    console.error('Load to page failed:', error);
    showError('Load failed: ' + error.message);
  }
}

async function loadBranchToPage(branchId) {
  try {
    const { snipexport_branches = [] } = await new Promise((resolve) => chrome.storage.local.get(['snipexport_branches'], resolve));
    const branch = snipexport_branches.find(x => x.id === branchId);
    if (!branch) {
      showError('Branch not found');
      return;
    }

    // Convert branch messages to text
    const textToInsert = branch.messages.map(m => (m.author ? `${m.author}: ` : '') + (m.text || '')).join('\n\n');

    // Send to active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      showError('No active tab');
      return;
    }
    
    try {
      console.log('Sending message to tab', tab.id, 'with text length:', textToInsert.length);
      
      // First ping the content script to see if it's alive
      try {
        const pingResponse = await chrome.tabs.sendMessage(tab.id, { type: 'PING' });
        console.log('Ping response:', pingResponse);
      } catch (pingError) {
        console.log('Ping failed, content script not loaded:', pingError.message);
        showError('Content script not loaded. Please refresh the page and try again.');
        return;
      }
      
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'SNIPEXPORT_INSERT_TEXT', payload: { text: textToInsert } });
      console.log('Message response:', response);
      showSuccess(`Loaded branch: ${branch.name}`);
    } catch (error) {
      console.error('Load branch error:', error);
      if (error.message.includes('Could not establish connection')) {
        showError('Content script not loaded on this page. Please refresh the page and try again.');
      } else {
        showError('Load failed: ' + error.message);
      }
    }
  } catch (error) {
    console.error('Load branch failed:', error);
    showError('Load branch failed: ' + error.message);
  }
}

async function deleteSaved(id) {
  if (!confirm('Are you sure you want to delete this snippet?')) {
    return;
  }
  
  try {
    const res = await new Promise((resolve) => {
      chrome.storage.local.get(['snipexport_saved_snippets'], resolve);
    });
    
    const arr = res.snipexport_saved_snippets || [];
    const filtered = arr.filter(x => x.id !== id);
    
    await new Promise((resolve) => {
      chrome.storage.local.set({ snipexport_saved_snippets: filtered }, resolve);
    });
    
    showSuccess('Snippet deleted');
    refresh();
    
  } catch (error) {
    console.error('Delete failed:', error);
    showError('Delete failed: ' + error.message);
  }
}

async function editBranchName(id) {
  try {
    const res = await new Promise((resolve) => {
      chrome.storage.local.get(['snipexport_branches'], resolve);
    });
    
    const arr = res.snipexport_branches || [];
    const branch = arr.find(x => x.id === id);
    if (!branch) {
      showError('Branch not found');
      return;
    }
    
    // Generate a new smart name suggestion
    const suggestedName = generateSmartName(branch.messages);
    
    const newName = prompt(`Edit branch name:\n(Current: "${branch.name}")\n(Suggested: "${suggestedName}")`, branch.name);
    if (!newName || newName === branch.name) return;
    
    // Update the branch name
    branch.name = newName;
    
    await new Promise((resolve) => {
      chrome.storage.local.set({ snipexport_branches: arr }, resolve);
    });
    
    showSuccess('Branch name updated');
    refresh();
    
  } catch (error) {
    console.error('Edit branch name failed:', error);
    showError('Edit branch name failed: ' + error.message);
  }
}

async function deleteBranch(id) {
  if (!confirm('Are you sure you want to delete this branch?')) {
    return;
  }
  
  try {
    const res = await new Promise((resolve) => {
      chrome.storage.local.get(['snipexport_branches'], resolve);
    });
    
    const arr = res.snipexport_branches || [];
    const filtered = arr.filter(x => x.id !== id);
    
    await new Promise((resolve) => {
      chrome.storage.local.set({ snipexport_branches: filtered }, resolve);
    });
    
    showSuccess('Branch deleted');
    refresh();
    
  } catch (error) {
    console.error('Delete branch failed:', error);
    showError('Delete branch failed: ' + error.message);
  }
}

function showExportResults(result) {
  const modal = document.createElement('div');
  modal.className = 'export-modal';
  modal.innerHTML = `
    <div class="export-content">
      <div class="export-header">
        <h3>Export Results</h3>
        <button class="close-btn">&times;</button>
      </div>
      <div class="export-body">
        <div class="result-section">
          <h4>Summary</h4>
          <p>${escapeHtml(result.summary || 'No summary available')}</p>
        </div>
        ${result.key_points && result.key_points.length > 0 ? `
          <div class="result-section">
            <h4>Key Points</h4>
            <ul>
              ${result.key_points.map(point => `<li>${escapeHtml(point)}</li>`).join('')}
            </ul>
          </div>
        ` : ''}
        ${result.sentiment ? `
          <div class="result-section">
            <h4>Sentiment</h4>
            <p>${escapeHtml(result.sentiment)} ${result.confidence ? `(Confidence: ${Math.round(result.confidence * 100)}%)` : ''}</p>
          </div>
        ` : ''}
        <div class="result-section">
          <h4>Provider</h4>
          <p>${escapeHtml(result.provider || 'Unknown')}</p>
        </div>
      </div>
      <div class="export-footer">
        <button class="copy-btn">Copy Results</button>
        <button class="close-btn">Close</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
  
  // Add event listeners
  modal.querySelectorAll('.close-btn').forEach(btn => {
    btn.addEventListener('click', () => modal.remove());
  });
  
  modal.querySelector('.copy-btn').addEventListener('click', () => {
    const text = JSON.stringify(result, null, 2);
    navigator.clipboard.writeText(text).then(() => {
      showSuccess('Results copied to clipboard');
    }).catch(() => {
      showError('Failed to copy to clipboard');
    });
  });
  
  // Close on background click
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
  });
}

async function fetchWithRetry(url, options = {}) {
  let lastError;
  
  for (let i = 0; i < MAX_RETRIES; i++) {
    try {
      const response = await fetch(url, {
        ...options,
        timeout: 10000
      });
      return response;
    } catch (error) {
      lastError = error;
      if (i < MAX_RETRIES - 1) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY * (i + 1)));
      }
    }
  }
  
  throw lastError;
}

function showSuccess(message) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = 'status-success';
  setTimeout(() => {
    status.textContent = '';
    status.className = '';
  }, 3000);
}

function showError(message, suggestions = []) {
  const status = document.getElementById('status');
  
  // Enhanced error messages with context
  const enhancedMessage = enhanceErrorMessage(message, suggestions);
  
  status.innerHTML = enhancedMessage;
  status.className = 'status-error';
  
  // Add click handlers for action buttons
  status.querySelectorAll('.error-action').forEach(button => {
    button.addEventListener('click', (e) => {
      e.preventDefault();
      const action = button.dataset.action;
      handleErrorAction(action);
    });
  });
  
  setTimeout(() => {
    status.textContent = '';
    status.className = '';
  }, 8000); // Longer timeout for actionable errors
}

function enhanceErrorMessage(message, suggestions) {
  const errorMap = {
    'No selections': {
      icon: '👆',
      title: 'No Messages Selected',
      description: 'You need to select messages first before saving.',
      actions: [
        { text: 'Show Instructions', action: 'show_instructions' },
        { text: 'Go to Chat', action: 'focus_tab' }
      ]
    },
    'Could not establish connection': {
      icon: '🔌',
      title: 'Content Script Not Loaded',
      description: 'The extension needs to be loaded on the chat page.',
      actions: [
        { text: 'Refresh Page', action: 'refresh_page' },
        { text: 'Reload Extension', action: 'show_reload_instructions' }
      ]
    },
    'Failed to fetch': {
      icon: '🌐',
      title: 'Backend Connection Failed',
      description: 'Cannot connect to the local backend server.',
      actions: [
        { text: 'Start Backend', action: 'show_backend_instructions' },
        { text: 'Check Port', action: 'check_port' }
      ]
    },
    'Too many selections': {
      icon: '📊',
      title: 'Selection Limit Exceeded',
      description: 'Please select fewer messages to continue.',
      actions: [
        { text: 'Clear All', action: 'clear_selections' },
        { text: 'Keep Recent', action: 'keep_recent' }
      ]
    },
    'Export failed': {
      icon: '⚠️',
      title: 'Export Failed',
      description: 'Unable to process the export request.',
      actions: [
        { text: 'Try Again', action: 'retry_export' },
        { text: 'Check Backend', action: 'show_backend_instructions' }
      ]
    }
  };
  
  // Find matching error type
  let errorInfo = null;
  for (const [key, info] of Object.entries(errorMap)) {
    if (message.toLowerCase().includes(key.toLowerCase())) {
      errorInfo = info;
      break;
    }
  }
  
  if (!errorInfo) {
    // Generic error format
    return `❌ ${message}`;
  }
  
  // Enhanced error format
  const actionsHtml = errorInfo.actions.map(action => 
    `<button class="error-action" data-action="${action.action}">${action.text}</button>`
  ).join('');
  
  return `
    <div class="error-enhanced">
      <div class="error-header">
        <span class="error-icon">${errorInfo.icon}</span>
        <strong>${errorInfo.title}</strong>
      </div>
      <div class="error-description">${errorInfo.description}</div>
      ${actionsHtml ? `<div class="error-actions">${actionsHtml}</div>` : ''}
    </div>
  `;
}

async function checkForDuplicates(selectedMessages) {
  try {
    // Get existing saved snippets and branches
    const { snipexport_saved_snippets = [], snipexport_branches = [] } = 
      await new Promise(resolve => chrome.storage.local.get(['snipexport_saved_snippets', 'snipexport_branches'], resolve));
    
    const currentContent = selectedMessages.map(m => m.text || '').join(' ').toLowerCase();
    const currentHash = simpleHash(currentContent);
    
    const duplicates = [];
    
    // Check against saved snippets
    for (const snippet of snipexport_saved_snippets) {
      try {
        const snippetMessages = JSON.parse(snippet.content);
        const snippetContent = snippetMessages.map(m => m.text || '').join(' ').toLowerCase();
        const snippetHash = simpleHash(snippetContent);
        
        const similarity = calculateSimilarity(currentContent, snippetContent);
        if (similarity > 0.8 || currentHash === snippetHash) {
          duplicates.push({
            type: 'snippet',
            title: snippet.title,
            similarity: similarity,
            id: snippet.id
          });
        }
      } catch (e) {
        // Skip invalid snippets
      }
    }
    
    // Check against branches
    for (const branch of snipexport_branches) {
      const branchContent = branch.messages.map(m => m.text || '').join(' ').toLowerCase();
      const branchHash = simpleHash(branchContent);
      
      const similarity = calculateSimilarity(currentContent, branchContent);
      if (similarity > 0.8 || currentHash === branchHash) {
        duplicates.push({
          type: 'branch',
          title: branch.name,
          similarity: similarity,
          id: branch.id
        });
      }
    }
    
    return {
      hasDuplicates: duplicates.length > 0,
      duplicates: duplicates.slice(0, 5), // Limit to 5 most similar
      totalCount: duplicates.length
    };
  } catch (error) {
    console.error('Duplicate check failed:', error);
    return { hasDuplicates: false, duplicates: [] };
  }
}

function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return hash;
}

function calculateSimilarity(str1, str2) {
  // Simple similarity based on common words
  const words1 = str1.split(/\s+/).filter(w => w.length > 3);
  const words2 = str2.split(/\s+/).filter(w => w.length > 3);
  
  if (words1.length === 0 || words2.length === 0) return 0;
  
  const commonWords = words1.filter(w => words2.includes(w));
  return commonWords.length / Math.max(words1.length, words2.length);
}

function showDuplicateWarning(duplicateInfo) {
  return new Promise((resolve) => {
    const modal = document.createElement('div');
    modal.className = 'preview-modal';
    
    const duplicatesList = duplicateInfo.duplicates.map(dup => `
      <div class="duplicate-item">
        <span class="duplicate-type">${dup.type === 'snippet' ? '💾' : '🌳'}</span>
        <span class="duplicate-title">${escapeHtml(dup.title)}</span>
        <span class="duplicate-similarity">${Math.round(dup.similarity * 100)}% similar</span>
      </div>
    `).join('');
    
    modal.innerHTML = `
      <div class="preview-content">
        <div class="preview-header">
          <h3>⚠️ Potential Duplicates Found</h3>
          <button class="preview-close">×</button>
        </div>
        <div class="preview-body">
          <div class="preview-stats">
            Found ${duplicateInfo.totalCount} similar items. Continuing will create a duplicate.
          </div>
          <div class="duplicates-list">
            ${duplicatesList}
          </div>
        </div>
        <div class="preview-footer">
          <button class="duplicate-cancel">Cancel</button>
          <button class="duplicate-continue">Save Anyway</button>
        </div>
      </div>
    `;
    
    document.body.appendChild(modal);
    setTimeout(() => modal.classList.add('visible'), 10);
    
    // Event listeners
    modal.querySelector('.preview-close').addEventListener('click', () => {
      modal.classList.remove('visible');
      setTimeout(() => modal.remove(), 300);
      resolve(false);
    });
    
    modal.querySelector('.duplicate-cancel').addEventListener('click', () => {
      modal.classList.remove('visible');
      setTimeout(() => modal.remove(), 300);
      resolve(false);
    });
    
    modal.querySelector('.duplicate-continue').addEventListener('click', () => {
      modal.classList.remove('visible');
      setTimeout(() => modal.remove(), 300);
      resolve(true);
    });
    
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('visible');
        setTimeout(() => modal.remove(), 300);
        resolve(false);
      }
    });
  });
}

async function handleErrorAction(action) {
  switch (action) {
    case 'show_instructions':
      showInstructionsModal();
      break;
    case 'focus_tab':
      // Focus the active tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) chrome.tabs.update(tab.id, { active: true });
      break;
    case 'refresh_page':
      const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (currentTab) chrome.tabs.reload(currentTab.id);
      showProgress('Refreshing page...');
      break;
    case 'show_reload_instructions':
      showReloadInstructionsModal();
      break;
    case 'show_backend_instructions':
      showBackendInstructionsModal();
      break;
    case 'check_port':
      checkBackendStatus();
      break;
    case 'clear_selections':
      await chrome.storage.local.set({ snipexport_selected: [] });
      showSuccess('All selections cleared');
      refresh();
      break;
    case 'keep_recent':
      const { snipexport_selected = [] } = await new Promise(resolve => 
        chrome.storage.local.get(['snipexport_selected'], resolve)
      );
      const recent = snipexport_selected.slice(-50); // Keep last 50
      await chrome.storage.local.set({ snipexport_selected: recent });
      showSuccess(`Kept ${recent.length} most recent selections`);
      refresh();
      break;
    case 'retry_export':
      // Retry last export - implement if needed
      showProgress('Retrying export...');
      break;
  }
}

function showSuccess(message) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = 'status-success';
  setTimeout(() => {
    status.textContent = '';
    status.className = '';
  }, 3000);
}

function showProgress(message) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = 'status-progress';
}

// Auto-refresh on open
refresh();