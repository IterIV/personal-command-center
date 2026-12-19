import { AuthGate } from './components/AuthGate';
import { DashboardPage } from './components/DashboardPage';

export default function App() {
  return (
    <AuthGate>
      {({ onLogout, onLogoutAll, onSessionExpired }) => (
        <DashboardPage
          onLogout={onLogout}
          onLogoutAll={onLogoutAll}
          onSessionExpired={onSessionExpired}
        />
      )}
    </AuthGate>
  );
}
