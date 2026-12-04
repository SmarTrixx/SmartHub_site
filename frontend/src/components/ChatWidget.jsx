import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  FiMessageCircle, FiX, FiSend, FiMinimize2,
  FiExternalLink,
} from 'react-icons/fi';
import { chatAPI } from '../services/api';

// ---------------------------------------------------------------------------
// Markdown-lite renderer
// Converts **bold**, *italic*, bullet lists, and [text](url) links
// No external library needed.
// ---------------------------------------------------------------------------
const renderMarkdown = (text) => {
  if (!text) return null;

  const lines = text.split('\n');
  const elements = [];
  let listItems = [];
  let key = 0;

  const flushList = () => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`list-${key++}`} className="list-disc list-inside space-y-1 my-1">
          {listItems.map((item, i) => (
            <li key={i} className="text-sm">{parseLine(item)}</li>
          ))}
        </ul>
      );
      listItems = [];
    }
  };

  const parseLine = (line) => {
    // Parse inline: **bold**, *italic*, [text](url)
    const parts = [];
    let remaining = line;
    let pKey = 0;

    while (remaining.length > 0) {
      // Bold **text**
      const boldMatch = remaining.match(/\*\*(.+?)\*\*/);
      // Link [text](url)
      const linkMatch = remaining.match(/\[(.+?)\]\((https?:\/\/[^\s)]+)\)/);

      const boldIdx = boldMatch ? remaining.indexOf(boldMatch[0]) : Infinity;
      const linkIdx = linkMatch ? remaining.indexOf(linkMatch[0]) : Infinity;

      if (boldIdx === Infinity && linkIdx === Infinity) {
        parts.push(<span key={pKey++}>{remaining}</span>);
        break;
      }

      if (boldIdx <= linkIdx) {
        if (boldIdx > 0) parts.push(<span key={pKey++}>{remaining.slice(0, boldIdx)}</span>);
        parts.push(<strong key={pKey++} className="font-semibold">{boldMatch[1]}</strong>);
        remaining = remaining.slice(boldIdx + boldMatch[0].length);
      } else {
        if (linkIdx > 0) parts.push(<span key={pKey++}>{remaining.slice(0, linkIdx)}</span>);
        const isInternal = linkMatch[2].includes('smarthubz.vercel.app') || linkMatch[2].startsWith('/');
        const linkTo = isInternal
          ? linkMatch[2].replace(/^https?:\/\/smarthubz\.vercel\.app/, '')
          : linkMatch[2];
        parts.push(
          isInternal ? (
            <Link key={pKey++} to={linkTo}
              className="text-[#0057FF] underline hover:text-cyan-600 break-all">
              {linkMatch[1]}
            </Link>
          ) : (
            <a key={pKey++} href={linkTo} target="_blank" rel="noopener noreferrer"
              className="text-[#0057FF] underline hover:text-cyan-600 break-all inline-flex items-center gap-0.5 flex-wrap">
              {linkMatch[1]} <FiExternalLink size={11} className="flex-shrink-0" />
            </a>
          )
        );
        remaining = remaining.slice(linkIdx + linkMatch[0].length);
      }
    }
    return parts;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) { flushList(); elements.push(<br key={key++} />); continue; }
    if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
      listItems.push(trimmed.slice(2));
    } else {
      flushList();
      elements.push(
        <p key={key++} className="text-sm leading-relaxed">{parseLine(trimmed)}</p>
      );
    }
  }
  flushList();
  return elements;
};

// ---------------------------------------------------------------------------
// Quick-action chips shown on first open
// ---------------------------------------------------------------------------
const QUICK_ACTIONS = [
  { label: '🎨 See our work',        message: 'Show me your portfolio projects' },
  { label: '⚡ Our services',         message: 'What services do you offer?' },
  { label: '💬 Get a quote',          message: 'How do I get a project quote?' },
  { label: '🕐 Availability',         message: 'Are you currently available for new projects?' },
  { label: '🛠️ Web development',      message: 'Do you build websites and web apps?' },
  { label: '🎯 Graphic design',       message: 'What graphic design services do you offer?' },
];

// ---------------------------------------------------------------------------
// Single message bubble
// ---------------------------------------------------------------------------
const MessageBubble = ({ msg }) => {
  const isUser = msg.role === 'user';
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-3`}
    >
      {!isUser && (
        <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#0057FF] to-cyan-500 flex items-center justify-center mr-2 flex-shrink-0 mt-0.5 shadow">
          <span className="text-white text-xs font-bold">S</span>
        </div>
      )}
      <div className={`max-w-[80%] rounded-2xl px-4 py-3 shadow-sm break-words min-w-0 ${
        isUser
          ? 'bg-gradient-to-br from-[#0057FF] to-cyan-600 text-white rounded-br-sm'
          : 'bg-white/80 backdrop-blur border border-white/60 text-gray-800 rounded-bl-sm'
      }`}>
        {isUser
          ? <p className="text-sm leading-relaxed">{msg.content}</p>
          : renderMarkdown(msg.content)
        }
        <span className={`text-xs mt-1 block ${isUser ? 'text-white/60 text-right' : 'text-gray-400'}`}>
          {msg.time}
        </span>
      </div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// Typing indicator
// ---------------------------------------------------------------------------
const TypingIndicator = () => (
  <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2 mb-3">
    <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#0057FF] to-cyan-500 flex items-center justify-center shadow">
      <span className="text-white text-xs font-bold">S</span>
    </div>
    <div className="bg-white/80 backdrop-blur border border-white/60 rounded-2xl rounded-bl-sm px-4 py-3 shadow-sm">
      <div className="flex gap-1 items-center h-4">
        {[0, 1, 2].map(i => (
          <span key={i} className="w-2 h-2 rounded-full bg-[#0057FF]/60"
            style={{ animation: `chatBounce 1s ease-in-out ${i * 0.2}s infinite` }} />
        ))}
      </div>
    </div>
    <style>{`
      @keyframes chatBounce {
        0%,100% { transform: translateY(0); opacity: 0.4; }
        50%      { transform: translateY(-4px); opacity: 1; }
      }
    `}</style>
  </motion.div>
);

// ---------------------------------------------------------------------------
// Main widget
// ---------------------------------------------------------------------------
const ChatWidget = () => {
  const [open,     setOpen]     = useState(false);
  const [messages, setMessages] = useState([]);
  const [input,    setInput]    = useState('');
  const [loading,  setLoading]  = useState(false);
  const [unread,   setUnread]   = useState(0);
  const [showQuickActions, setShowQuickActions] = useState(true);

  const bottomRef  = useRef(null);
  const inputRef   = useRef(null);
  const hasGreeted = useRef(false);

  const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Initial greeting
  useEffect(() => {
    if (!hasGreeted.current) {
      hasGreeted.current = true;
      setMessages([{
        role:    'assistant',
        content: "Hi there! 👋 I'm the Smarthubz assistant. I can help you explore our portfolio, learn about our services, or get the ball rolling on your next project.\n\nWhat can I help you with today?",
        time:    now(),
      }]);
    }
  }, []);

  // Auto-scroll to bottom
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // Focus input when opened
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 150);
      setUnread(0);
    }
  }, [open]);

  const sendMessage = useCallback(async (text) => {
    const content = (text || input).trim();
    if (!content || loading) return;

    setInput('');
    setShowQuickActions(false);

    const userMsg = { role: 'user', content, time: now() };
    setMessages(prev => [...prev, userMsg]);
    setLoading(true);

    try {
      // Send full history (excluding time field) to backend
      const history = [...messages, userMsg].map(({ role, content }) => ({ role, content }));
      const res = await chatAPI.send(history);
      const assistantMsg = { role: 'assistant', content: res.data.reply, time: now() };
      setMessages(prev => [...prev, assistantMsg]);
      if (!open) setUnread(c => c + 1);
    } catch (err) {
      const errMsg = err.response?.data?.reply || err.response?.data?.message
        || "Sorry, I couldn't connect right now. Please try again in a moment.";
      setMessages(prev => [...prev, { role: 'assistant', content: errMsg, time: now() }]);
    } finally {
      setLoading(false);
    }
  }, [input, loading, messages, open]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  return (
    <>
      {/* ── Chat panel ── */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 20 }}
            animate={{ opacity: 1, scale: 1,    y: 0  }}
            exit={  { opacity: 0, scale: 0.92, y: 20  }}
            transition={{ type: 'spring', stiffness: 300, damping: 28 }}
            className="fixed bottom-24 right-4 z-50 w-[350px] sm:w-[380px] max-h-[580px] flex flex-col rounded-[1.75rem] shadow-2xl border border-white/30 bg-white/30 backdrop-blur-2xl overflow-hidden"
            style={{ maxHeight: 'min(580px, calc(100vh - 110px))' }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-r from-[#0057FF] to-cyan-600">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shadow">
                  <span className="text-white font-bold text-sm">S</span>
                </div>
                <div>
                  <p className="font-bold text-white text-sm leading-tight">Smarthubz Assistant</p>
                  <p className="text-white/70 text-xs flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block" />
                    Online · AI-powered
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => setOpen(false)}
                  className="p-1.5 rounded-full hover:bg-white/20 transition-colors text-white/80 hover:text-white"
                  aria-label="Minimise chat">
                  <FiMinimize2 size={16} />
                </button>
                <button onClick={() => setOpen(false)}
                  className="p-1.5 rounded-full hover:bg-white/20 transition-colors text-white/80 hover:text-white"
                  aria-label="Close chat">
                  <FiX size={18} />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1 scroll-smooth"
              style={{ background: 'linear-gradient(135deg, rgba(240,245,255,0.95) 0%, rgba(224,242,255,0.95) 100%)' }}>

              {messages.map((msg, i) => <MessageBubble key={i} msg={msg} />)}
              {loading && <TypingIndicator />}

              {/* Quick action chips — shown until first user message */}
              {showQuickActions && !loading && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-2">
                  <p className="text-xs text-gray-500 mb-2 pl-9">Quick questions:</p>
                  <div className="flex flex-wrap gap-2 pl-9">
                    {QUICK_ACTIONS.map((qa) => (
                      <button key={qa.label} onClick={() => sendMessage(qa.message)}
                        className="text-xs bg-white/80 hover:bg-[#0057FF] hover:text-white border border-[#0057FF]/30 text-[#0057FF] px-3 py-1.5 rounded-full transition-all shadow-sm font-medium">
                        {qa.label}
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}

              <div ref={bottomRef} />
            </div>

            {/* Input */}
            <div className="px-4 py-3 border-t border-white/40 bg-white/60 backdrop-blur">
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask me anything…"
                  rows={1}
                  className="flex-1 resize-none bg-white/80 border border-gray-200 rounded-2xl px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#0057FF]/40 max-h-28 overflow-y-auto"
                  style={{ lineHeight: '1.4' }}
                  disabled={loading}
                  onInput={(e) => {
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
                  }}
                />
                <button
                  onClick={() => sendMessage()}
                  disabled={!input.trim() || loading}
                  className="flex-shrink-0 w-10 h-10 rounded-full bg-gradient-to-br from-[#0057FF] to-cyan-600 text-white flex items-center justify-center hover:shadow-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  aria-label="Send message">
                  <FiSend size={16} />
                </button>
              </div>
              <p className="text-center text-xs text-gray-400 mt-2">
                AI assistant · <Link to="/contact" className="hover:text-[#0057FF] transition-colors" onClick={() => setOpen(false)}>Prefer to talk to a human?</Link>
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Floating bubble ── */}
      <motion.button
        onClick={() => setOpen(o => !o)}
        whileHover={{ scale: 1.08 }}
        whileTap={  { scale: 0.95 }}
        className="fixed bottom-5 right-5 z-50 w-14 h-14 rounded-full bg-gradient-to-br from-[#0057FF] to-cyan-600 text-white shadow-xl flex items-center justify-center hover:shadow-2xl transition-shadow"
        aria-label="Open chat assistant"
      >
        <AnimatePresence mode="wait">
          {open ? (
            <motion.span key="close" initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.15 }}>
              <FiX size={24} />
            </motion.span>
          ) : (
            <motion.span key="open" initial={{ rotate: 90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: -90, opacity: 0 }} transition={{ duration: 0.15 }}>
              <FiMessageCircle size={24} />
            </motion.span>
          )}
        </AnimatePresence>

        {/* Unread badge */}
        {unread > 0 && !open && (
          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}
            className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 text-white text-xs flex items-center justify-center font-bold shadow">
            {unread}
          </motion.span>
        )}

        {/* Pulse ring when closed */}
        {!open && (
          <span className="absolute inset-0 rounded-full border-2 border-[#0057FF]/40 animate-ping" style={{ animationDuration: '2.5s' }} />
        )}
      </motion.button>
    </>
  );
};

export default ChatWidget;
