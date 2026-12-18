import { Layers } from 'lucide-react';
import Card from '../components/common/Card';

export default function PlaceholderPage({ title }) {
  return (
    <>
      <div className="page-heading">
        <h1>{title}</h1>
        <p>This module is not built yet.</p>
      </div>
      <Card>
        <div className="empty-box">
          <Layers size={24} className="empty-box-icon" />
          <strong>{title} is coming soon</strong>
          <span>Once this module is built, everything for {title.toLowerCase()} will live here.</span>
        </div>
      </Card>
    </>
  );
}
