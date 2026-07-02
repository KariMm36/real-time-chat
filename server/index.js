require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_chat_token_key_123!';

app.use(cors({
  origin: 'http://localhost:5173', 
  methods: ['GET', 'POST'],
  credentials: true
}));
app.use(express.json());


function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access token required' });

  jwt.verify(token, JWT_SECRET, (err, decodedUser) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = decodedUser;
    next();
  });
}

// REST Routes
app.post('/api/auth/register', async (req, res) => {
  const { username, password, avatar } = req.body;
  if (!username || !password || !avatar) {
    return res.status(400).json({ error: 'All fields are required' });
  }
  try {
    const existing = await db.getUserByUsername(username);
    if (existing) {
      return res.status(400).json({ error: 'Username already taken' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const newUser = await db.createUser(username, passwordHash, avatar);
    const token = jwt.sign({ id: newUser.id, username: newUser.username }, JWT_SECRET, { expiresIn: '7d' });

    res.status(201).json({ token, user: newUser });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }
  try {
    const user = await db.getUserByUsername(username);
    if (!user) {
      return res.status(400).json({ error: 'Invalid username or password' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Invalid username or password' });
    }

    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        avatar: user.avatar,
        created_at: user.created_at
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/users', authenticateToken, async (req, res) => {
  try {
    const users = await db.getAllUsers();
    // Exclude the current user from the listing if desired, or send all
    res.json(users);
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/messages/search', authenticateToken, async (req, res) => {
  const { room, q } = req.query;
  if (!room || !q) {
    return res.status(400).json({ error: 'Parameters "room" and "q" are required' });
  }
  try {
    const results = await db.searchMessagesInRoom(room, q);
    res.json(results);
  } catch (error) {
    console.error('Search messages error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Setup HTTP server & Socket.io
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: 'http://localhost:5173',
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Store connected sockets
const activeSockets = new Map(); // socket.id -> { id, username, avatar }

// Socket.io JWT Auth Middleware
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) {
    return next(new Error('Authentication error: Token missing'));
  }
  jwt.verify(token, JWT_SECRET, async (err, decoded) => {
    if (err) {
      return next(new Error('Authentication error: Token invalid'));
    }
    try {
      const user = await db.getUserById(decoded.id);
      if (!user) {
        return next(new Error('Authentication error: User not found'));
      }
      socket.user = user; // attach user (id, username, avatar) to socket
      next();
    } catch (dbErr) {
      next(dbErr);
    }
  });
});

function broadcastOnlineUsers() {
  const uniqueUsersMap = new Map();
  for (const user of activeSockets.values()) {
    uniqueUsersMap.set(user.id, user);
  }
  io.emit('online_users', Array.from(uniqueUsersMap.values()));
}

io.on('connection', (socket) => {
  console.log(`User connected: ${socket.user.username} (${socket.id})`);
  activeSockets.set(socket.id, socket.user);
  
  // Broadcast updated user list
  broadcastOnlineUsers();

  // Join Room/DM
  socket.on('join_room', async ({ room }) => {
    // Leave previous rooms
    Array.from(socket.rooms).forEach((r) => {
      if (r !== socket.id) {
        socket.leave(r);
      }
    });

    socket.join(room);
    console.log(`User ${socket.user.username} joined room: ${room}`);

    try {
      const messages = await db.getMessagesByRoom(room);
      socket.emit('message_history', { room, messages });
    } catch (err) {
      console.error('Error fetching message history:', err);
    }
  });

  // New message / poll command
  socket.on('send_message', async ({ room, text, clientTempId }) => {
    if (!text || !text.trim()) return;

    try {
      // Parse for poll command: /poll "Question" "Option 1" "Option 2" ...
      const pollRegex = /^\/poll\s+"([^"]+)"\s*(.*)$/;
      const match = text.match(pollRegex);
      let type = 'text';
      let pollOptions = null;
      let parsedText = text;

      if (match) {
        const question = match[1];
        const optionsText = match[2];
        const optionMatches = optionsText.match(/"([^"]+)"/g);
        if (optionMatches && optionMatches.length >= 2) {
          type = 'poll';
          parsedText = question;
          pollOptions = optionMatches.map(opt => opt.replace(/"/g, ''));
        }
      }

      const msg = await db.createMessage({
        room,
        senderId: socket.user.id,
        senderUsername: socket.user.username,
        senderAvatar: socket.user.avatar,
        type,
        text: parsedText,
        pollOptions
      });

      if (clientTempId) {
        msg.clientTempId = clientTempId;
      }

      io.to(room).emit('new_message', msg);
    } catch (err) {
      console.error('Error creating message:', err);
    }
  });

  // Edit message
  socket.on('edit_message', async ({ room, messageId, newText }) => {
    if (!newText || !newText.trim()) return;
    try {
      const updated = await db.updateMessage(messageId, socket.user.id, newText);
      if (updated) {
        io.to(room).emit('message_edited', {
          messageId,
          text: newText,
          is_edited: true
        });
      }
    } catch (err) {
      console.error('Error editing message:', err);
    }
  });

  // Delete message
  socket.on('delete_message', async ({ room, messageId }) => {
    try {
      const deleted = await db.deleteMessage(messageId, socket.user.id);
      if (deleted) {
        io.to(room).emit('message_deleted', { messageId });
      }
    } catch (err) {
      console.error('Error deleting message:', err);
    }
  });

  // Mark messages as read
  socket.on('read_messages', async ({ room }) => {
    try {
      await db.markMessagesAsRead(room, socket.user.id);
      io.to(room).emit('messages_read', {
        room,
        readerId: socket.user.id
      });
    } catch (err) {
      console.error('Error marking messages as read:', err);
    }
  });

  // Typing status
  socket.on('typing', ({ room, isTyping }) => {
    socket.to(room).emit('user_typing', {
      room,
      username: socket.user.username,
      isTyping
    });
  });

  // Reactions
  socket.on('add_reaction', async ({ room, messageId, emoji }) => {
    try {
      const reaction = await db.addReaction(messageId, socket.user.id, socket.user.username, emoji);
      if (reaction) {
        io.to(room).emit('reaction_updated', {
          messageId,
          userId: socket.user.id,
          username: socket.user.username,
          emoji,
          action: 'add'
        });
      }
    } catch (err) {
      console.error('Error adding reaction:', err);
    }
  });

  socket.on('remove_reaction', async ({ room, messageId, emoji }) => {
    try {
      await db.removeReaction(messageId, socket.user.id, emoji);
      io.to(room).emit('reaction_updated', {
        messageId,
        userId: socket.user.id,
        username: socket.user.username,
        emoji,
        action: 'remove'
      });
    } catch (err) {
      console.error('Error removing reaction:', err);
    }
  });

  // Poll Vote
  socket.on('vote_poll', async ({ room, messageId, optionIndex }) => {
    try {
      const vote = await db.votePoll(messageId, socket.user.id, optionIndex);
      if (vote) {
        io.to(room).emit('poll_voted', {
          messageId,
          userId: socket.user.id,
          optionIndex
        });
      }
    } catch (err) {
      console.error('Error voting on poll:', err);
    }
  });

  socket.on('disconnect', () => {
    console.log(`User disconnected: ${socket.user.username} (${socket.id})`);
    activeSockets.delete(socket.id);
    broadcastOnlineUsers();
  });
});

// Initialize DB tables and start server
db.initDb()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`Server listening on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Could not start server due to database initialization failure:', err);
    process.exit(1);
  });
