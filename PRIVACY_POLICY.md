# Privacy Policy for ChatKeeper

**Last Updated: September 16, 2025**

## Overview

ChatKeeper is a browser extension that helps users capture and organize conversations from AI chat platforms. We are committed to protecting your privacy and being transparent about how our extension works.

## Data Collection

### What We Collect
- **Chat Messages**: Only the text content you explicitly select from supported chat platforms
- **Metadata**: Timestamps, message authors (user/assistant), and conversation structure
- **Usage Data**: Basic functionality usage (no personal identifiers)

### What We DON'T Collect
- We do not collect personal information (name, email, etc.)
- We do not track your browsing history
- We do not collect data from unsupported websites
- We do not access your chat platforms' accounts or authentication

## Data Storage

### Local Storage
- All selected chat data is stored locally in your browser
- Data is stored using Chrome's storage API on your device
- No data is transmitted to external servers without your explicit action

### Optional Backend Storage
- Users can optionally run a local backend server
- Data sent to backend is under your complete control
- Backend runs on localhost (your computer only)
- No external cloud services are used

## Data Usage

### How We Use Your Data
- Display captured conversations in the extension interface
- Organize conversations by categories you choose
- Export functionality (when AI API keys are configured)

### Data Sharing
- We do not share your data with third parties
- We do not sell your data
- All data processing happens locally on your device

## Permissions Explained

### Required Permissions
- **activeTab**: To access the current tab when you click the extension
- **scripting**: To inject content scripts for message selection
- **storage**: To save your selected conversations locally
- **clipboardWrite**: To copy conversation data when requested

### Host Permissions
We only access these specific AI chat platforms:
- chat.openai.com, chatgpt.com
- claude.ai
- gemini.google.com, bard.google.com, aistudio.google.com
- chat.bing.com, bing.com

## Data Security

- All data is stored locally using Chrome's secure storage APIs
- No data transmission occurs without user consent
- Extension follows Chrome security best practices
- Source code is available for transparency

## User Control

### Your Rights
- You can delete all stored data at any time
- You control which conversations to capture
- You choose what data to export (if using backend)
- You can uninstall the extension to remove all data

### Data Deletion
- Uninstalling the extension removes all stored data
- Local backend data can be deleted by removing the database file
- No residual data remains on external servers

## Third-Party Services

### AI API Integration (Optional)
- If you configure OpenAI or Anthropic API keys, data may be sent to these services for analysis
- This is entirely optional and under your control
- API usage follows the respective service's privacy policies
- API keys are stored locally and never transmitted to our servers

## Changes to Privacy Policy

We may update this privacy policy to reflect changes in our practices or for legal compliance. Users will be notified of significant changes through the extension update notes.

## Contact Information

For questions about this privacy policy or data practices:
- GitHub: [Your GitHub Repository]
- Email: [Your Contact Email]

## Compliance

This extension is designed to comply with:
- Chrome Web Store policies
- GDPR requirements for EU users
- CCPA requirements for California users
- General privacy best practices

---

**Note**: This extension prioritizes user privacy by design. All core functionality works without any external data transmission.
