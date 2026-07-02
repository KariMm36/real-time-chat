import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { LogOut, Hash, MessageSquare, Users, Settings, Search, Edit3 } from 'lucide-react';
import AuthScreen from './components/AuthScreen';
import ChatArea from './components/ChatArea';

const PUBLIC_CHANNELS = [
  { id: '#general', name: 'general' },
  { id: '#gaming', name: 'gaming' },
  { id: '#tech', name: 'tech' },
  { id: '#random', name: 'random' },
];

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('token') || null);
  const [user, setUser] = useState(JSON.parse(localStorage.getItem('user')) || null);
  const [room, setRoom] = useState('#general');
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const [socketConnected, setSocketConnected] = useState(false);
  const [unreadCounts, setUnreadCounts] = useState({});
  const [sidebarTab, setSidebarTab] = useState('chats'); // 'chats' | 'contacts' | 'settings'
  const [sidebarSearch, setSidebarSearch] = useState('');

  const socketRef = useRef(null);
  const isPageFocused = useRef(true);

  // Request browser notification permissions on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission();
      }
    }
  }, []);

  // Monitor page visibility/focus for tab notifications
  useEffect(() => {
    const handleFocus = () => {
      isPageFocused.current = true;
      // Reset unread count for current room
      setUnreadCounts((prev) => ({ ...prev, [room]: 0 }));
    };
    const handleBlur = () => {
      isPageFocused.current = false;
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') handleFocus();
      else handleBlur();
    });

    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, [room]);

  // Update page title based on unread counts
  useEffect(() => {
    const totalUnread = Object.values(unreadCounts).reduce((a, b) => a + b, 0);
    if (totalUnread > 0) {
      document.title = `(${totalUnread}) banda Chat`;
    } else {
      document.title = 'banda Chat';
    }
  }, [unreadCounts]);

  // Handle Socket.io connection and listeners
  useEffect(() => {
    if (!token) {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
      return;
    }

    // Connect to server socket
    const socket = io('http://localhost:3001', {
      auth: { token },
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketConnected(true);
      socket.emit('join_room', { room });
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on('online_users', (usersList) => {
      setOnlineUsers(usersList);
    });

    socket.on('message_history', ({ room: messageRoom, messages: history }) => {
      if (messageRoom === room) {
        setMessages(history);
        socket.emit('read_messages', { room });
      }
    });

    socket.on('new_message', (msg) => {
      const isCurrentRoom = msg.room === room;
      if (isCurrentRoom) {
        setMessages((prev) => {
          // If this is our own optimistic message, replace it
          if (msg.clientTempId && prev.some((m) => m.clientTempId === msg.clientTempId)) {
            return prev.map((m) => (m.clientTempId === msg.clientTempId ? { ...msg, status: 'sent' } : m));
          }
          // Avoid duplicate appends for the sender if both arrived
          if (prev.some((m) => m.id === msg.id)) {
            return prev;
          }
          return [...prev, { ...msg, status: 'sent' }];
        });

        // If the user has this room active and focused, mark as read immediately
        if (isPageFocused.current) {
          socket.emit('read_messages', { room });
        }
      } else {
        // Increment unread count for other rooms
        setUnreadCounts((prev) => ({
          ...prev,
          [msg.room]: (prev[msg.room] || 0) + 1,
        }));
      }

      // Play alert if user is in a different room or tab is blurred
      if (!isCurrentRoom || !isPageFocused.current) {
        playNotificationSound();

        // Trigger native system push notification
        if ('Notification' in window && Notification.permission === 'granted') {
          let title = `New message from ${msg.sender_username}`;
          if (!msg.room.startsWith('dm_')) {
            title = `${msg.sender_username} in #${msg.room.replace('#', '')}`;
          }
          new Notification(title, {
            body: msg.type === 'poll' ? `📊 Created a poll: "${msg.text}"` : msg.text,
            tag: msg.room,
          });
        }
      }
    });

    socket.on('message_edited', ({ messageId, text, is_edited }) => {
      setMessages((prev) =>
        prev.map((msg) => (msg.id === messageId ? { ...msg, text, is_edited } : msg))
      );
    });

    socket.on('message_deleted', ({ messageId }) => {
      setMessages((prev) => prev.filter((msg) => msg.id !== messageId));
    });

    socket.on('messages_read', ({ room: readRoom, readerId }) => {
      if (readRoom === room) {
        setMessages((prev) =>
          prev.map((msg) => (msg.sender_id !== readerId ? { ...msg, is_read: true } : msg))
        );
      }
    });

    socket.on('user_typing', ({ room: typingRoom, username, isTyping }) => {
      if (typingRoom === room) {
        setTypingUsers((prev) => {
          if (isTyping) {
            return prev.includes(username) ? prev : [...prev, username];
          } else {
            return prev.filter((u) => u !== username);
          }
        });
      }
    });

    socket.on('reaction_updated', ({ messageId, userId, username, emoji, action }) => {
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.id !== messageId) return msg;

          let updatedReactions = [...(msg.reactions || [])];
          if (action === 'add') {
            if (!updatedReactions.some((r) => r.user_id === userId && r.emoji === emoji)) {
              updatedReactions.push({ user_id: userId, username, emoji });
            }
          } else if (action === 'remove') {
            updatedReactions = updatedReactions.filter(
              (r) => !(r.user_id === userId && r.emoji === emoji)
            );
          }

          return { ...msg, reactions: updatedReactions };
        })
      );
    });

    socket.on('poll_voted', ({ messageId, userId, optionIndex }) => {
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.id !== messageId) return msg;

          let updatedVotes = [...(msg.votes || [])];
          const existingVoteIndex = updatedVotes.findIndex((v) => v.user_id === userId);

          if (existingVoteIndex > -1) {
            updatedVotes[existingVoteIndex] = { user_id: userId, option_index: optionIndex };
          } else {
            updatedVotes.push({ user_id: userId, option_index: optionIndex });
          }

          return { ...msg, votes: updatedVotes };
        })
      );
    });

    // Fetch list of all users from REST API
    fetch('http://localhost:3001/api/users', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setAllUsers(data);
        }
      })
      .catch((err) => console.error('Fetch users error:', err));

    return () => {
      socket.disconnect();
    };
  }, [token, room]);

  // Audio Notification Synthesis using Web Audio API (Saves loading static assets)
  const playNotificationSound = () => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, ctx.currentTime); // C5
      osc.frequency.exponentialRampToValueAtTime(1040, ctx.currentTime + 0.08); // C6

      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {
      console.warn('Audio Context failed to play:', e);
    }
  };

  const handleAuthSuccess = (newToken, newUser) => {
    localStorage.setItem('token', newToken);
    localStorage.setItem('user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken(null);
    setUser(null);
    setRoom('#general');
    setMessages([]);
  };

  const handleSendMessage = (text) => {
    if (socketRef.current) {
      if (text.startsWith('/poll ')) {
        socketRef.current.emit('send_message', { room, text });
      } else {
        const clientTempId = 'opt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        const optimisticMsg = {
          id: clientTempId,
          clientTempId,
          room,
          sender_id: user.id,
          sender_username: user.username,
          sender_avatar: user.avatar,
          type: 'text',
          text,
          timestamp: new Date().toISOString(),
          reactions: [],
          votes: [],
          status: 'sending',
          is_edited: false,
          is_read: false
        };
        // Add locally
        setMessages((prev) => [...prev, optimisticMsg]);
        socketRef.current.emit('send_message', { room, text, clientTempId });
      }
    }
  };

  const handleEditMessage = (messageId, newText) => {
    if (socketRef.current) {
      socketRef.current.emit('edit_message', { room, messageId, newText });
    }
  };

  const handleDeleteMessage = (messageId) => {
    if (socketRef.current) {
      socketRef.current.emit('delete_message', { room, messageId });
    }
  };

  const handleSendTyping = (isTyping) => {
    if (socketRef.current) {
      socketRef.current.emit('typing', { room, isTyping });
    }
  };

  const handleAddReaction = (messageId, emoji) => {
    if (socketRef.current) {
      socketRef.current.emit('add_reaction', { room, messageId, emoji });
    }
  };

  const handleRemoveReaction = (messageId, emoji) => {
    if (socketRef.current) {
      socketRef.current.emit('remove_reaction', { room, messageId, emoji });
    }
  };

  const handleVote = (messageId, optionIndex) => {
    if (socketRef.current) {
      socketRef.current.emit('vote_poll', { room, messageId, optionIndex });
    }
  };

  const handleRoomSelect = (newRoom) => {
    setRoom(newRoom);
    setTypingUsers([]);
    setUnreadCounts((prev) => ({ ...prev, [newRoom]: 0 }));
    if (socketRef.current) {
      socketRef.current.emit('join_room', { room: newRoom });
      socketRef.current.emit('read_messages', { room: newRoom });
    }
  };

  const getDmRoomId = (otherUserId) => {
    const ids = [user.id, otherUserId].sort((a, b) => a - b);
    return `dm_${ids[0]}_${ids[1]}`;
  };

  // UI Helpers
  const getRoomDisplayName = () => {
    if (room.startsWith('dm_')) {
      const otherUserId = parseInt(room.replace('dm_', '').split('_').find(id => parseInt(id) !== user.id), 10);
      const otherUser = allUsers.find(u => u.id === otherUserId);
      return otherUser ? `${otherUser.avatar} ${otherUser.username}` : 'Direct Message';
    }
    const publicRoom = PUBLIC_CHANNELS.find(c => c.id === room);
    return publicRoom ? publicRoom.name : room;
  };

  const getRoomEmoji = () => {
    if (room.startsWith('dm_')) return '💬';
    const emojiMap = { '#general': '💬', '#gaming': '🎮', '#tech': '💻', '#random': '🎲' };
    return emojiMap[room] || '💬';
  };

  if (!token) {
    return <AuthScreen onAuthSuccess={handleAuthSuccess} />;
  }

  // Filter contacts by search string
  const filteredUsers = allUsers.filter((u) =>
    u.id !== user.id &&
    u.username.toLowerCase().includes(sidebarSearch.toLowerCase())
  );

  // Filter channels by search string
  const filteredChannels = PUBLIC_CHANNELS.filter((ch) =>
    ch.name.toLowerCase().includes(sidebarSearch.toLowerCase())
  );

  return (
    <div className="app-container">
      {/* Sidebar */}
      <div className="sidebar">
        {/* Sidebar Header (Figma style) */}
        <div className="sidebar-header-wrapper">
          <div className="sidebar-header-title">
            <span className="sidebar-title-text">banda Chat</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className={`indicator-dot ${socketConnected ? 'connected' : 'reconnecting'}`} style={{ width: '8px', height: '8px', borderRadius: '50%', display: 'inline-block' }}></span>
            </div>
          </div>

          {/* Search bar inside sidebar */}
          <div className="sidebar-search-bar">
            <Search size={14} className="text-secondary" style={{ color: 'var(--text-secondary)' }} />
            <input
              type="text"
              className="sidebar-search-input"
              placeholder="Search..."
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
            />
            {sidebarSearch && (
              <button 
                type="button" 
                onClick={() => setSidebarSearch('')} 
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Sidebar Navigation Tabs (Telegram style) */}
        <div className="sidebar-tabs">
          <button
            type="button"
            className={`sidebar-tab-btn ${sidebarTab === 'chats' ? 'active' : ''}`}
            onClick={() => setSidebarTab('chats')}
          >
            <MessageSquare size={16} />
            <span>Chats</span>
          </button>
          <button
            type="button"
            className={`sidebar-tab-btn ${sidebarTab === 'contacts' ? 'active' : ''}`}
            onClick={() => setSidebarTab('contacts')}
          >
            <Users size={16} />
            <span>Contacts</span>
          </button>
          <button
            type="button"
            className={`sidebar-tab-btn ${sidebarTab === 'settings' ? 'active' : ''}`}
            onClick={() => setSidebarTab('settings')}
          >
            <Settings size={16} />
            <span>Settings</span>
          </button>
        </div>

        {/* Scrollable list content based on tab selection */}
        <div className="sidebar-scrollable">
          {sidebarTab === 'chats' && (
            <>
              {/* Channels List */}
              {filteredChannels.length > 0 && (
                <div className="room-list">
                  {filteredChannels.map((ch) => {
                    const emojiMap = { '#general': '💬', '#gaming': '🎮', '#tech': '💻', '#random': '🎲' };
                    const unread = unreadCounts[ch.id] || 0;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        className={`sidebar-item ${room === ch.id ? 'active' : ''}`}
                        onClick={() => handleRoomSelect(ch.id)}
                      >
                        <div className="avatar-badge" style={{ width: '38px', height: '38px', fontSize: '18px' }}>
                          {emojiMap[ch.id] || '📢'}
                        </div>
                        <div className="sidebar-item-name-col">
                          <div className="sidebar-item-header">
                            <span className="sidebar-item-name">#{ch.name}</span>
                          </div>
                          <span className="sidebar-item-sub">Group channel</span>
                        </div>
                        {unread > 0 && <span className="unread-badge">{unread}</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Direct Messages List */}
              {filteredUsers.length > 0 && (
                <div className="user-list" style={{ marginTop: '8px' }}>
                  {filteredUsers
                    .filter((u) => {
                      // Only show users we already have messages with in the "Chats" tab
                      const dmId = getDmRoomId(u.id);
                      const hasMessages = messages.length > 0 && room === dmId; // fall back to show active DMs or show all if search is active
                      return hasMessages || sidebarSearch || unreadCounts[dmId] > 0 || onlineUsers.some(ou => ou.id === u.id);
                    })
                    .map((u) => {
                      const dmId = getDmRoomId(u.id);
                      const isOnline = onlineUsers.some((ou) => ou.id === u.id);
                      const unread = unreadCounts[dmId] || 0;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          className={`sidebar-item ${room === dmId ? 'active' : ''}`}
                          onClick={() => handleRoomSelect(dmId)}
                        >
                          <div className={`avatar-badge ${isOnline ? 'online' : ''}`} style={{ width: '38px', height: '38px', fontSize: '18px' }}>
                            {u.avatar}
                          </div>
                          <div className="sidebar-item-name-col">
                            <div className="sidebar-item-header">
                              <span className="sidebar-item-name">{u.username}</span>
                            </div>
                            <span className="sidebar-item-sub">
                              {isOnline ? 'online' : 'offline'}
                            </span>
                          </div>
                          {unread > 0 && <span className="unread-badge">{unread}</span>}
                        </button>
                      );
                    })}
                </div>
              )}
            </>
          )}

          {sidebarTab === 'contacts' && (
            <div className="user-list">
              {filteredUsers.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)', fontSize: '12px' }}>
                  No contacts found
                </div>
              ) : (
                filteredUsers.map((u) => {
                  const dmId = getDmRoomId(u.id);
                  const isOnline = onlineUsers.some((ou) => ou.id === u.id);
                  const unread = unreadCounts[dmId] || 0;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`sidebar-item ${room === dmId ? 'active' : ''}`}
                      onClick={() => handleRoomSelect(dmId)}
                    >
                      <div className={`avatar-badge ${isOnline ? 'online' : ''}`} style={{ width: '38px', height: '38px', fontSize: '18px' }}>
                        {u.avatar}
                      </div>
                      <div className="sidebar-item-name-col">
                        <div className="sidebar-item-header">
                          <span className="sidebar-item-name">{u.username}</span>
                        </div>
                        <span className="sidebar-item-sub">{isOnline ? 'online' : 'offline'}</span>
                      </div>
                      {unread > 0 && <span className="unread-badge">{unread}</span>}
                    </button>
                  );
                })
              )}
            </div>
          )}

          {sidebarTab === 'settings' && (
            <div className="settings-panel">
              <div className="settings-avatar-large">
                {user.avatar}
              </div>
              <div className="settings-username">
                @{user.username}
                <div style={{ fontSize: '12px', color: 'var(--tg-blue)', marginTop: '4px', fontWeight: '500' }}>online</div>
              </div>

              <div className="settings-info-card">
                <div className="settings-info-item">
                  <span className="settings-info-label">User ID</span>
                  <span className="settings-info-value">#{user.id}</span>
                </div>
                <div className="settings-info-item">
                  <span className="settings-info-label">Status</span>
                  <span className="settings-info-value">Developer</span>
                </div>
                <div className="settings-info-item">
                  <span className="settings-info-label">Member Since</span>
                  <span className="settings-info-value">
                    {user.created_at ? new Date(user.created_at).toLocaleDateString() : 'Recent'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                className="logout-action-btn"
                onClick={handleLogout}
              >
                Log Out
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Chat Screen */}
      <ChatArea
        messages={messages}
        room={room}
        roomName={getRoomDisplayName()}
        roomEmoji={getRoomEmoji()}
        currentUser={user}
        typingUsers={typingUsers}
        authToken={token}
        onSendMessage={handleSendMessage}
        onSendTyping={handleSendTyping}
        onAddReaction={handleAddReaction}
        onRemoveReaction={handleRemoveReaction}
        onVote={handleVote}
        onEditMessage={handleEditMessage}
        onDeleteMessage={handleDeleteMessage}
      />
    </div>
  );
}
