import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Send, MessageCircle, PenSquare, ExternalLink, User, Inbox } from 'lucide-react';
import Card from '../components/common/Card';
import { PageHeader, SearchInput, EmptyState, Avatar, Segmented } from '../components/common/ui';
import CustomerPicker from '../components/customers/CustomerPicker';
import { Modal } from '../components/common/Modal';
import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { formatTime, formatShortDate, isSameDay, relativeTime } from '../utils/format';
import { fillTemplate, TEMPLATE_LABELS, whatsappLink } from '../utils/messages';
import { OPEN_STATUSES } from '../utils/constants';

export default function MessagesPage() {
  const { db, sendMessage, markThreadRead } = useStore();
  const ui = useUI();
  const [params, setParams] = useSearchParams();
  const active = params.get('c');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [text, setText] = useState('');
  const [channel, setChannel] = useState('whatsapp');
  const [picking, setPicking] = useState(false);
  const [newCustomer, setNewCustomer] = useState(null);
  const endRef = useRef(null);

  const threads = useMemo(() => {
    const map = new Map();
    db.messages.forEach((m) => {
      const t = map.get(m.customerId) ?? { customerId: m.customerId, last: null, unread: 0 };
      if (!t.last || m.at > t.last.at) t.last = m;
      if (m.direction === 'in' && !m.read) t.unread += 1;
      map.set(m.customerId, t);
    });
    const q = query.trim().toLowerCase();
    return [...map.values()]
      .map((t) => ({ ...t, customer: db.customers.find((c) => c.id === t.customerId) }))
      .filter((t) => t.customer && (!q || t.customer.name.toLowerCase().includes(q) || t.customer.phone.includes(q)))
      .filter((t) => filter === 'all' || t.unread > 0)
      .sort((a, b) => b.last.at.localeCompare(a.last.at));
  }, [db.messages, db.customers, query, filter]);

  const customer = db.customers.find((c) => c.id === active);
  const thread = db.messages.filter((m) => m.customerId === active).sort((a, b) => a.at.localeCompare(b.at));
  const openOrder = db.orders.filter((o) => o.customerId === active && OPEN_STATUSES.includes(o.status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const unreadInThread = thread.some((m) => m.direction === 'in' && !m.read);

  useEffect(() => {
    if (active && unreadInThread) markThreadRead(active);
  }, [active, unreadInThread, markThreadRead]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [active, thread.length]);

  const send = (e) => {
    e?.preventDefault();
    if (!text.trim() || !active) return;
    sendMessage(active, text.trim(), channel);
    setText('');
  };

  const useTemplate = (key) => {
    if (!key) return;
    setText(fillTemplate(db.settings.templates[key], { customer, order: openOrder, settings: db.settings }));
  };

  return (
    <>
      <PageHeader
        title="Messages"
        subtitle="Customer conversations over WhatsApp and SMS."
        actions={<button type="button" className="btn btn-primary" onClick={() => setPicking(true)}><PenSquare size={16} /> New message</button>}
      />

      <Card className="inbox">
        <aside className="inbox-list">
          <SearchInput value={query} onChange={setQuery} placeholder="Search conversations…" />
          <Segmented small label="Filter" value={filter} onChange={setFilter} options={[{ key: 'all', label: 'All' }, { key: 'unread', label: 'Unread' }]} />
          <div className="inbox-threads">
            {threads.length === 0 && <div className="empty-state">No conversations.</div>}
            {threads.map((t) => (
              <button key={t.customerId} type="button" className={`thread-item ${t.customerId === active ? 'active' : ''} ${t.unread ? 'is-unread' : ''}`} onClick={() => setParams({ c: t.customerId })}>
                <Avatar name={t.customer.name} size="sm" />
                <span className="thread-main">
                  <span className="thread-top"><strong>{t.customer.name}</strong><small>{relativeTime(t.last.at)}</small></span>
                  <span className="thread-text">{t.last.direction === 'out' ? 'You: ' : ''}{t.last.text}</span>
                </span>
                {t.unread > 0 && <span className="nav-badge">{t.unread}</span>}
              </button>
            ))}
          </div>
        </aside>

        <section className="inbox-thread">
          {!customer ? (
            <EmptyState icon={Inbox} title="Pick a conversation" text="Or start a new message to any customer." />
          ) : (
            <>
              <header className="thread-head">
                <Avatar name={customer.name} />
                <div className="grow">
                  <strong>{customer.name}</strong>
                  <div className="muted-text">{customer.phone}{openOrder ? ` · open order ${openOrder.number}` : ''}</div>
                </div>
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => ui.openCustomer(customer.id)} aria-label="Customer profile" title="Customer profile"><User size={15} /></button>
                {openOrder && <button type="button" className="btn btn-sm" onClick={() => ui.openOrder(openOrder.id)}>{openOrder.number}</button>}
              </header>
              <div className="thread-body">
                {thread.map((m, i) => {
                  const showDay = i === 0 || !isSameDay(thread[i - 1].at, m.at);
                  return (
                    <div key={m.id}>
                      {showDay && <div className="day-sep">{formatShortDate(m.at)}</div>}
                      <div className={`bubble ${m.direction === 'out' ? 'is-out' : 'is-in'}`}>
                        <p>{m.text}</p>
                        <span>{formatTime(m.at)} · {m.channel === 'sms' ? 'SMS' : 'WhatsApp'}</span>
                      </div>
                    </div>
                  );
                })}
                {thread.length === 0 && <div className="empty-state">No messages yet. Say hello.</div>}
                <div ref={endRef} />
              </div>
              <form className="composer" onSubmit={send}>
                <div className="composer-tools">
                  <select className="input input-sm auto" value="" onChange={(e) => useTemplate(e.target.value)} aria-label="Insert template">
                    <option value="">Insert template…</option>
                    {Object.entries(TEMPLATE_LABELS).map(([k, label]) => <option key={k} value={k} disabled={!openOrder && k !== 'reminder'}>{label}</option>)}
                  </select>
                  <Segmented small label="Channel" value={channel} onChange={setChannel} options={[{ key: 'whatsapp', label: 'WhatsApp' }, { key: 'sms', label: 'SMS' }]} />
                  {channel === 'whatsapp' && text.trim() && (
                    <a className="link-btn" href={whatsappLink(customer.phone, text.trim())} target="_blank" rel="noreferrer" onClick={() => send()}>
                      <ExternalLink size={13} /> Send via WhatsApp app
                    </a>
                  )}
                </div>
                <div className="composer-row">
                  <textarea
                    className="input textarea"
                    rows={2}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                    placeholder="Type a message… (Enter to send, Shift+Enter for new line)"
                  />
                  <button type="submit" className="btn btn-primary" disabled={!text.trim()} aria-label="Send"><Send size={16} /></button>
                </div>
              </form>
            </>
          )}
        </section>
      </Card>

      {picking && (
        <Modal
          open
          size="sm"
          onClose={() => setPicking(false)}
          title="New message"
          footer={
            <>
              <button type="button" className="btn" onClick={() => setPicking(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={!newCustomer} onClick={() => { setParams({ c: newCustomer }); setPicking(false); setNewCustomer(null); }}>
                <MessageCircle size={15} /> Open chat
              </button>
            </>
          }
        >
          <CustomerPicker value={newCustomer} onChange={setNewCustomer} />
        </Modal>
      )}
    </>
  );
}
