import { AuthGate } from './components/AuthGate';
import { DashboardPage } from './components/DashboardPage';

export default function App() {
  return (
    <AuthGate>
      {({ onLogout, onLogoutAll }) => (
        <DashboardPage onLogout={onLogout} onLogoutAll={onLogoutAll} />
      )}
    </AuthGate>
  );
}
