import React, { useState, useRef, useEffect } from 'react';
import { X, Send, MessageCircleQuestion, ArrowUpRight } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api } from '../utils/api.js';
import { getPriceRange } from '../utils/variants.js';
import SafeImage from './SafeImage.jsx';

const STARTER_PROMPTS = [
  'Suggest a brunch outfit under ₹1500',
  'What coupons are active right now?',
  'How do cancellations & refunds work?',
  'Show trending jeans and loafers',
];

export default function ChatbotDrawer() {
  const { chatOpen, setChatOpen, openProduct } = useStore();
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Welcome to SHINE. Ask me for outfit recommendations, sizing help, active promo codes, or order & refund info.',
      products: [],
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  if (!chatOpen) return null;

  const sendMessage = async (textOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    setInput('');

    const nextHistory = [...messages, { role: 'user', text }];
    setMessages(nextHistory);
    setSending(true);

    try {
      const res = await api.sendChat(
        text,
        messages.map((m) => ({ role: m.role, text: m.text }))
      );
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.reply,
          products: res.suggestedProducts || [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: err.message || 'Unable to connect to the Style Assistant right now.',
          isError: true,
          products: [],
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95]">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={() => setChatOpen(false)} />
      <aside className="absolute right-0 top-0 bottom-0 w-full max-w-sm bg-white shadow-2xl flex flex-col animate-shine-drawer">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-neutral-200 flex items-center justify-between bg-neutral-950 text-white">
          <div className="flex items-center gap-2.5">
            <MessageCircleQuestion className="w-4 h-4 text-orange-400" />
            <div>
              <h3 className="font-display text-xs font-bold tracking-wide">Need Help? · SHINE Assistant</h3>
              <p className="text-[10px] text-neutral-300">Sizing, outfits, coupons &amp; refunds</p>
            </div>
          </div>
          <button onClick={() => setChatOpen(false)} aria-label="Close assistant" className="text-neutral-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-neutral-50/50">
          {messages.map((m, i) => (
            <div key={i} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[88%] px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-neutral-950 text-white rounded-lg rounded-br-none'
                    : m.isError
                    ? 'bg-red-50 text-red-900 border border-red-200 rounded-lg rounded-bl-none'
                    : 'bg-white text-neutral-800 border border-neutral-200 rounded-lg rounded-bl-none'
                }`}
              >
                {m.text}
              </div>

              {m.products?.length > 0 && (
                <div className="mt-2 space-y-1.5 w-[88%]">
                  {m.products.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        setChatOpen(false);
                        openProduct(p.id);
                      }}
                      className="w-full flex items-center gap-2.5 p-2 bg-white border border-neutral-200 hover:border-neutral-950 text-left transition-colors"
                    >
                      <div className="w-10 h-12 bg-neutral-100 overflow-hidden shrink-0">
                        <SafeImage src={p.images?.[0]?.url} alt={p.name} width={200} className="w-full h-full object-cover" style={p.images?.[0]?.style} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] font-semibold text-neutral-900 truncate">{p.name}</p>
                        <p className="text-[11px] font-bold text-orange-600 tabular-nums">
                          {(() => {
                            const pr = getPriceRange(p);
                            return pr.hasRange
                              ? `from ₹${Number(pr.minPrice).toLocaleString('en-IN')}`
                              : `₹${Number(pr.minPrice || p.price).toLocaleString('en-IN')}`;
                          })()}
                        </p>
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="flex items-start">
              <div className="px-3.5 py-2.5 bg-white border border-neutral-200 rounded-lg text-xs text-neutral-400">
                Thinking...
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Starter Prompts */}
        {messages.length <= 2 && (
          <div className="px-4 py-2.5 border-t border-neutral-100 bg-white flex flex-wrap gap-1.5">
            {STARTER_PROMPTS.map((sp) => (
              <button
                key={sp}
                onClick={() => sendMessage(sp)}
                className="px-2.5 py-1 border border-neutral-200 text-[11px] text-neutral-700 hover:border-neutral-950 hover:text-neutral-950 transition-colors"
              >
                {sp}
              </button>
            ))}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="p-3 border-t border-neutral-200 bg-white flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about outfits, sizes, orders..."
            className="flex-1 h-9 px-3 border border-neutral-300 text-xs focus:outline-none focus:border-neutral-950"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="w-9 h-9 bg-neutral-950 text-white flex items-center justify-center hover:bg-neutral-800 disabled:opacity-40 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </aside>
    </div>
  );
}
