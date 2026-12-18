import { useState } from 'react';
import { Send, ExternalLink } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Field, Segmented } from '../common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { fillTemplate, TEMPLATE_LABELS, whatsappLink } from '../../utils/messages';

export default function MessageComposer({ customerId, orderId, template = 'ready', onClose }) {
  const { db, sendMessage } = useStore();
  const { toast } = useUI();
  const customer = db.customers.find((c) => c.id === customerId);
  const order = db.orders.find((o) => o.id === orderId);
  const [key, setKey] = useState(order ? template : 'custom');
  const [channel, setChannel] = useState('whatsapp');
  const [text, setText] = useState(() => (order ? fillTemplate(db.settings.templates[template], { customer, order, settings: db.settings }) : ''));

  const pickTemplate = (k) => {
    setKey(k);
    if (k !== 'custom') setText(fillTemplate(db.settings.templates[k], { customer, order, settings: db.settings }));
  };

  const log = () => {
    if (!text.trim()) return false;
    sendMessage(customerId, text.trim(), channel);
    return true;
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Message ${customer?.name ?? ''}`}
      subtitle={`${customer?.phone ?? ''}${order ? ` · ${order.number}` : ''}`}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          {channel === 'whatsapp' && (
            <button
              type="button"
              className="btn"
              disabled={!text.trim()}
              onClick={() => {
                if (log()) {
                  window.open(whatsappLink(customer?.phone, text.trim()), '_blank', 'noopener');
                  toast('Opened in WhatsApp and saved to messages');
                  onClose();
                }
              }}
            >
              <ExternalLink size={15} /> Open WhatsApp
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!text.trim()}
            onClick={() => {
              if (log()) {
                toast('Message sent');
                onClose();
              }
            }}
          >
            <Send size={15} /> Send
          </button>
        </>
      }
    >
      <div className="form-stack">
        <Segmented
          small
          label="Channel"
          value={channel}
          onChange={setChannel}
          options={[{ key: 'whatsapp', label: 'WhatsApp' }, { key: 'sms', label: 'SMS' }]}
        />
        <Field label="Template">
          <select className="input" value={key} onChange={(e) => pickTemplate(e.target.value)}>
            <option value="custom">Write my own</option>
            {Object.entries(TEMPLATE_LABELS).map(([k, label]) => (
              <option key={k} value={k} disabled={!order}>{label}{!order ? ' (needs an order)' : ''}</option>
            ))}
          </select>
        </Field>
        <Field label="Message" hint={`${text.length} characters`}>
          <textarea className="input textarea" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your message…" />
        </Field>
      </div>
    </Modal>
  );
}
