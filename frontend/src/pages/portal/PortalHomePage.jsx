import { Link } from 'react-router-dom';
import { Bike, Copy, ExternalLink, Warehouse, WashingMachine } from 'lucide-react';
import Card from '../../components/common/Card';
import { PageHeader } from '../../components/common/ui';
import { useStore } from '../../context/StoreContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../hooks/useAuth';

const PORTALS = [
  { role: 'rider', permission: 'rider', name: 'Rider portal', icon: Bike, text: 'Accept or reject work, pick up, drop, deliver, collect money.' },
  { role: 'warehouse', permission: 'orders', name: 'Warehouse portal', icon: Warehouse, text: 'Receive clothes, send them to washing, give washed clothes to a delivery rider or the customer.' },
  { role: 'washing', permission: 'orders', name: 'Washing portal', icon: WashingMachine, text: 'Receive clothes, mark them Ready, send them back to the warehouse.' },
];

/** For the shop: opens each portal and gives the links for the phones of the staff. */
export default function PortalHomePage() {
  const { db } = useStore();
  const { can, authDisabled } = useAuth();
  const ui = useUI();
  const { origin, hostname } = window.location;

  const copy = async (link) => {
    try {
      await navigator.clipboard.writeText(link);
      ui.toast('Link copied');
    } catch {
      ui.toast('Could not copy. Select the link and copy it by hand.', 'warning');
    }
  };

  const linkRow = (path, label) => (
    <div key={path} className="portal-link">
      {label && <strong>{label}</strong>}
      <code>{origin}{path}</code>
      <button type="button" className="btn btn-sm" onClick={() => copy(origin + path)}><Copy size={14} /> Copy link</button>
      <Link className="btn btn-sm btn-primary" to={path}><ExternalLink size={14} /> Open</Link>
    </div>
  );

  return (
    <>
      <PageHeader title="Portals" subtitle="Simple phone screens for riders, the warehouse and washing." />
      {authDisabled
        ? <div className="callout tone-amber">Login is switched off now, so anyone with a link can open the whole shop, not only that portal. Switch login on before you send links outside.</div>
        : <div className="callout tone-teal"><span>Give each person a login on the <Link to="/staff">Staff page</Link> with the role rider, warehouse staff or washing staff. After signing in they see only their own portal.</span></div>}
      {['localhost', '127.0.0.1'].includes(hostname) && <div className="callout tone-blue">These links work only on this computer. On a phone, use the address of your server instead of “{hostname}”.</div>}
      {PORTALS.filter((p) => can(p.permission)).map(({ role, name, icon: Icon, text }) => {
        const people = db.staff.filter((s) => s.role === role && s.active);
        return (
          <Card key={role} className="panel">
            <div className="panel-head"><h2 className="panel-title"><Icon size={17} /> {name}</h2></div>
            <p className="muted-text">{text}</p>
            <div className="portal-links">
              {role === 'rider' && authDisabled
                ? people.map((r) => linkRow(`/portal/rider?rider=${r.id}`, r.name))
                : linkRow(`/portal/${role}`)}
              {role === 'rider' && authDisabled && people.length === 0 && <span className="muted-text">No rider yet. Add one on the Staff page.</span>}
              {!authDisabled && <span className="field-hint">{people.length === 0 ? 'Nobody has this role yet.' : people.map((s) => `${s.name}${s.email ? '' : ' (no login yet)'}`).join(', ')}</span>}
            </div>
          </Card>
        );
      })}
    </>
  );
}
