import Card from '../components/common/Card';
import { PageHeader } from '../components/common/ui';
import { useAuth } from '../hooks/useAuth';
import { AccountPanel } from './SettingsPage';

export default function AccountPage() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader
        title="My account"
        subtitle={`${user?.roleLabel ?? 'User'} workspace · update your name, login email or password.`}
      />
      <Card>
        <AccountPanel />
      </Card>
    </>
  );
}
