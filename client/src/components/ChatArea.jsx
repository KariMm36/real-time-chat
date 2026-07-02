import React, { useState, useEffect, useRef } from 'react';
import { Send, Search, X, Edit3, Trash2 } from 'lucide-react';
import PollCard from './PollCard';

const EMOJI_LIST = ['👍', '❤️', '😂', '🔥', '😮', '😢'];

export default function ChatArea({ 
  messages, 
  room, 
  roomName, 
  roomEmoji = '💬',
  currentUser, 
  typingUsers, 
  authToken,
  onSendMessage, 
  onSendTyping, 
  onAddReaction, 
  onRemoveReaction, 
  onVote,
  onEditMessage,
  onDeleteMessage
}) {
  const [inputText, setInputText] = useState('');
  const [isTypingState, setIsTypingState] = useState(false);
  
  // Search States
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  
  // Edit States
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editInputText, setEditInputText] = useState('');

  const feedRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const inputRef = useRef(null);

  // Auto scroll to bottom on new messages
  useEffect(() => {
    if (feedRef.current && !showSearch) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [messages, typingUsers]);

  // Reset states on room change
  useEffect(() => {
    setInputText('');
    setEditingMessageId(null);
    setShowSearch(false);
    setSearchQuery('');
    setSearchResults([]);
    if (inputRef.current) inputRef.current.focus();
  }, [room]);

  // Handle message search API queries
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }

    const delayDebounce = setTimeout(() => {
      fetch(`http://localhost:3001/api/messages/search?room=${encodeURIComponent(room)}&q=${encodeURIComponent(searchQuery)}`, {
        headers: { Authorization: `Bearer ${authToken}` }
      })
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data)) {
            setSearchResults(data);
          }
        })
        .catch((err) => console.error('Search query error:', err));
    }, 300); // Debounce API requests by 300ms

    return () => clearTimeout(delayDebounce);
  }, [searchQuery, room, authToken]);

  const handleInputChange = (e) => {
    setInputText(e.target.value);
    if (!isTypingState) {
      setIsTypingState(true);
      onSendTyping(true);
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      setIsTypingState(false);
      onSendTyping(false);
    }, 1500);
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    onSendMessage(inputText);
    setInputText('');
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    setIsTypingState(false);
    onSendTyping(false);
  };

  const getGroupedReactions = (reactions = []) => {
    const groups = {};
    reactions.forEach((r) => {
      if (!groups[r.emoji]) groups[r.emoji] = [];
      groups[r.emoji].push(r);
    });
    return groups;
  };

  const handleReactionClick = (messageId, emoji, userReactions = []) => {
    const alreadyReacted = userReactions.some((r) => r.user_id === currentUser.id);
    if (alreadyReacted) onRemoveReaction(messageId, emoji);
    else onAddReaction(messageId, emoji);
  };

  const handleEditSubmit = (messageId) => {
    if (!editInputText.trim()) return;
    onEditMessage(messageId, editInputText);
    setEditingMessageId(null);
  };

  const scrollToMessage = (messageId) => {
    const element = document.getElementById(`msg-${messageId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // Add temporary flash effect
      element.style.outline = '2px solid var(--accent)';
      element.style.borderRadius = '16px';
      setTimeout(() => {
        element.style.outline = 'none';
      }, 2000);
    }
  };

  const formatTime = (timestamp) => {
    if (!timestamp) return '';
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const isDm = room.startsWith('dm_');
  const subtitle = isDm ? 'Private conversation' : `${messages.length} messages`;

  // Helper to render highlights in search text
  const renderHighlightedText = (text, query) => {
    if (!query) return text;
    const parts = text.split(new RegExp(`(${query})`, 'gi'));
    return parts.map((part, index) => 
      part.toLowerCase() === query.toLowerCase() 
        ? <span key={index} className="search-highlight">{part}</span> 
        : part
    );
  };

  return (
    <div className="chat-window">
      {/* Header */}
      <div className="chat-header">
        <div className="chat-title-area">
          <div className="chat-room-avatar">{roomEmoji}</div>
          <div className="chat-title">
            <span className="chat-title-name">{roomName}</span>
            <span className="chat-subtitle">{subtitle}</span>
          </div>
        </div>
        <div>
          <button 
            type="button" 
            className="header-action-btn"
            onClick={() => setShowSearch(!showSearch)}
            title="Search Messages"
          >
            <Search size={18} />
          </button>
        </div>
      </div>

      {/* Main chat body with optional side search panel */}
      <div className="chat-body-container">
        {/* Messages Feed */}
        <div className="messages-feed" ref={feedRef} style={{ width: showSearch ? 'calc(100% - 320px)' : '100%' }}>
          {messages.length === 0 ? (
            <div className="empty-chat-state">
              <div className="empty-chat-icon">{roomEmoji}</div>
              <h2>Start the conversation</h2>
              <p>
                {isDm
                  ? 'Send a private message to get started.'
                  : `Welcome to ${roomName}! Be the first to say something.`}
              </p>
              <div className="empty-chat-hint">
                💡 Tip: /poll "Question" "Option A" "Option B"
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isOutgoing = msg.sender_id === currentUser.id;
              const groupedReactions = getGroupedReactions(msg.reactions);
              const prevMsg = messages[idx - 1];
              const showSender = !isOutgoing && (!prevMsg || prevMsg.sender_id !== msg.sender_id);
              const isEditing = editingMessageId === msg.id;

              return (
                <div
                  key={msg.id}
                  id={`msg-${msg.id}`}
                  className={`message-wrapper ${isOutgoing ? 'outgoing' : ''}`}
                >
                  <div className="message-bubble-container">
                    {showSender && (
                      <span className="message-sender">{msg.sender_avatar} {msg.sender_username}</span>
                    )}

                    {msg.type === 'poll' ? (
                      <PollCard
                        message={msg}
                        currentUserId={currentUser.id}
                        onVote={onVote}
                      />
                    ) : (
                      <div className="message-bubble">
                        {isEditing ? (
                          <div className="inline-edit-container">
                            <textarea
                              className="inline-edit-input"
                              value={editInputText}
                              onChange={(e) => setEditInputText(e.target.value)}
                              rows={2}
                            />
                            <div className="inline-edit-actions">
                              <button 
                                type="button" 
                                className="edit-action-btn"
                                onClick={() => setEditingMessageId(null)}
                              >
                                Cancel
                              </button>
                              <button 
                                type="button" 
                                className="edit-action-btn save"
                                onClick={() => handleEditSubmit(msg.id)}
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {msg.text}
                            {msg.is_edited && <span className="edited-tag">(edited)</span>}
                            <span className="timestamp">
                              {formatTime(msg.timestamp)}
                              {msg.status === 'sending' ? (
                                <span className="delivery-status">
                                  <span className="status-tick sending"></span>
                                </span>
                              ) : isOutgoing ? (
                                <span className="delivery-status">
                                  <span className={`status-tick ${msg.is_read ? 'read' : 'sent'}`}>
                                    {msg.is_read ? '✓✓' : '✓'}
                                  </span>
                                </span>
                              ) : null}
                            </span>
                          </>
                        )}

                        {/* Message hovering actions toolbar */}
                        {!isEditing && msg.status !== 'sending' && (
                          <div className="message-action-toolbar">
                            {/* Reactions panel */}
                            {EMOJI_LIST.map((emoji) => {
                              const reactionsForEmoji = groupedReactions[emoji] || [];
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  className="reaction-btn-icon"
                                  onClick={() => handleReactionClick(msg.id, emoji, reactionsForEmoji)}
                                >
                                  {emoji}
                                </button>
                              );
                            })}
                            
                            {/* Owner editing actions */}
                            {isOutgoing && msg.type !== 'poll' && (
                              <>
                                <div className="toolbar-divider" />
                                <button 
                                  type="button" 
                                  className="toolbar-btn" 
                                  title="Edit Message"
                                  onClick={() => {
                                    setEditingMessageId(msg.id);
                                    setEditInputText(msg.text);
                                  }}
                                >
                                  <Edit3 size={12} />
                                </button>
                                <button 
                                  type="button" 
                                  className="toolbar-btn delete" 
                                  title="Delete Message"
                                  onClick={() => onDeleteMessage(msg.id)}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Reaction badges */}
                    {msg.reactions && msg.reactions.length > 0 && !isEditing && (
                      <div className="reaction-container">
                        {Object.entries(groupedReactions).map(([emoji, userList]) => {
                          const hasReacted = userList.some(r => r.user_id === currentUser.id);
                          return (
                            <button
                              key={emoji}
                              type="button"
                              className={`reaction-badge ${hasReacted ? 'user-reacted' : ''}`}
                              onClick={() => handleReactionClick(msg.id, emoji, userList)}
                            >
                              <span>{emoji}</span>
                              <span>{userList.length}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Slide-out Search Panel */}
        {showSearch && (
          <div className="search-panel-drawer">
            <div className="search-panel-header">
              <h3>Search Messages</h3>
              <button 
                type="button" 
                className="close-search-btn"
                onClick={() => setShowSearch(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="search-panel-input-wrapper">
              <div className="search-panel-input-bar">
                <Search size={14} className="text-secondary" />
                <input 
                  type="text"
                  className="search-panel-input"
                  placeholder="Search in this chat..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>
            <div className="search-results-list">
              {!searchQuery.trim() ? (
                <div className="search-results-empty">
                  <span>Type to search message history.</span>
                </div>
              ) : searchResults.length === 0 ? (
                <div className="search-results-empty">
                  <span>No matches found.</span>
                </div>
              ) : (
                searchResults.map((result) => (
                  <button
                    key={result.id}
                    type="button"
                    className="search-result-item"
                    onClick={() => scrollToMessage(result.id)}
                  >
                    <div className="search-result-meta">
                      <span className="search-result-sender">{result.sender_username}</span>
                      <span className="search-result-time">{formatTime(result.timestamp)}</span>
                    </div>
                    <div className="search-result-text">
                      {renderHighlightedText(result.text, searchQuery)}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Typing Indicators */}
      {typingUsers.length > 0 && (
        <div className="typing-wrapper">
          <div className="typing-indicator">
            <div className="typing-dots">
              <span className="typing-dot"></span>
              <span className="typing-dot"></span>
              <span className="typing-dot"></span>
            </div>
            <span>{typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing…</span>
          </div>
        </div>
      )}

      {/* Input */}
      <div className="chat-input-container">
        <form onSubmit={handleFormSubmit} className="chat-input-bar">
          <input
            ref={inputRef}
            type="text"
            className="chat-input-field"
            placeholder={isDm ? `Message ${roomName}…` : `Message #${roomName}… or /poll "Q" "A" "B"`}
            value={inputText}
            onChange={handleInputChange}
          />
          <button type="submit" className="chat-send-btn" disabled={!inputText.trim()}>
            <Send size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}
