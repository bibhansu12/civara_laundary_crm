import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import Card from '../components/common/Card';
import { EmptyState } from '../components/common/ui';
import { useAuth } from '../hooks/useAuth';

export default function NoAccessPage() {
  const { user } = useAuth();
  return (
    <Card>
      <EmptyState
        icon={Lock}
        title="You don't have access to this page"
        text={`Your role (${user?.roleLabel}) can't open this module. Ask the owner to change access in Settings → Roles & access.`}
        action={<Link to="/" className="btn btn-primary btn-sm">Go to dashboard</Link>}
      />
    </Card>
  );
}
