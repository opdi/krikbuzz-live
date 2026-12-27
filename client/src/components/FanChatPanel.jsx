import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient, ApiError } from '../api/client.js';
import { useAuthStore } from '../store/useAuthStore.js';
import { useMatchStore } from '../store/useMatchStore.js';

const MAX_CHAT_LENGTH = 500;

export default function FanChatPanel({ matchId }) {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);

  const chatMessages = useMatchStore((s) => s.chatMessages);
  const appendChatMessage = useMatchStore((s) => s.appendChatMessage);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const requestSeqRef = useRef(0);

  useEffect(() => {
    requestSeqRef.current += 1;
    setText('');
    setError('');
    setSending(false);
  }, [matchId, user?.id, token]);

  if (!matchId) return null;

  const isUnauthenticated = !user || !token;
  const isNonFan = Boolean(user && user.role !== 'fan');
  const trimmed = text.trim();
  const isDisabled = isUnauthenticated || isNonFan || sending;

  async function handleSubmit(e) {
    e.preventDefault();
    if (isDisabled) return;

    if (!trimmed) {
      setError('Please enter a message before sending.');
      return;
    }
    if (trimmed.length > MAX_CHAT_LENGTH) {
      setError(`Message must be at most ${MAX_CHAT_LENGTH} characters.`);
      return;
    }

    const reqId = ++requestSeqRef.current;
    const activeMatchId = matchId;
    const activeToken = token;

    setError('');
    setSending(true);

    try {
      const res = await apiClient.sendChat(activeMatchId, trimmed, activeToken);
      if (
        requestSeqRef.current !== reqId ||
        useMatchStore.getState().selectedMatchId !== activeMatchId ||
        useAuthStore.getState().token !== activeToken
      ) {
        return;
      }

      if (res?.message) {
        appendChatMessage(activeMatchId, res.message);
      }
      setText('');
    } catch (err) {
      if (
        requestSeqRef.current !== reqId ||
        useMatchStore.getState().selectedMatchId !== activeMatchId ||
        useAuthStore.getState().token !== activeToken
      ) {
        return;
      }
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError('Session expired. Please log in again to chat.');
        } else if (err.status === 403) {
          setError('Only fan accounts can post in fan chat.');
        } else if (err.status === 422) {
          setError(err.message || 'Message rejected by AI moderation.');
        } else if (err.status === 429) {
          setError(err.message || 'Rate limit exceeded: maximum 5 messages per 10 seconds.');
        } else if (err.status === 503) {
          setError('Chat moderation is temporarily unavailable. Please try again.');
        } else {
          setError(err.message || 'Unable to send message.');
        }
      } else {
        setError('Network error. Unable to send message.');
      }
    } finally {
      if (requestSeqRef.current === reqId) {
        setSending(false);
      }
    }
  }

  return (
    <section
      aria-label="Live fan chat"
      className="rounded-xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Live Fan Chat
          </h2>
          <p className="text-[11px] text-slate-400">
            AI-moderated • Live messages only (max 5 per 10s)
          </p>
        </div>
        <span className="text-xs text-slate-500">{chatMessages.length}</span>
      </div>

      {isUnauthenticated && (
        <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-300 flex items-center justify-between gap-2">
          <span>Log in as a fan to join the live chat.</span>
          <Link
            to="/login"
            className="shrink-0 rounded-md bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 font-medium text-white"
          >
            Log in
          </Link>
        </div>
      )}

      {isNonFan && (
        <p className="rounded-lg bg-amber-950/40 border border-amber-800/70 p-3 text-xs text-amber-200">
          Only fan accounts can post in fan chat.
        </p>
      )}

      <div
        aria-live="polite"
        className="rounded-lg bg-slate-950 border border-slate-800 p-3 max-h-56 overflow-y-auto space-y-2"
      >
        {chatMessages.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-4">
            No live chat messages yet while connected.
          </p>
        ) : (
          chatMessages.map((msg) => (
            <div key={msg.id} className="text-xs space-y-0.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-emerald-400 truncate">
                  {msg.senderName}
                </span>
                {msg.createdAt && (
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </div>
              <p className="text-slate-200 break-words">{msg.text}</p>
            </div>
          ))
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-950/60 border border-red-800 p-2.5 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-2" noValidate>
        <div className="flex items-center justify-between">
          <label htmlFor="fan-chat-input" className="text-xs font-medium text-slate-300">
            Message
          </label>
          <span className="text-[11px] text-slate-500">
            {text.length}/{MAX_CHAT_LENGTH}
          </span>
        </div>

        <div className="flex gap-2">
          <input
            id="fan-chat-input"
            type="text"
            maxLength={MAX_CHAT_LENGTH}
            disabled={isDisabled}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={isUnauthenticated ? 'Log in to chat...' : 'Share your reaction...'}
            className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={isDisabled || !trimmed}
            className="shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 text-sm font-semibold text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {sending ? 'Sending...' : 'Send'}
          </button>
        </div>
      </form>
    </section>
  );
}
