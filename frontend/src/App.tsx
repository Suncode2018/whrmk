import React from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useSearchParams,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppLayout } from './components/AppLayout';
import { PdaLayout } from './components/PdaLayout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import type { MenuKey } from './types';
import { ClientsPage } from './pages/ClientsPage';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { LedgerPage } from './pages/LedgerPage';
import { LoginPage } from './pages/LoginPage';
import { OperationsPage } from './pages/OperationsPage';
import { OrdersPage } from './pages/OrdersPage';
import { PdaHomePage } from './pages/pda/PdaHomePage';
import { PdaReceivingPage } from './pages/pda/PdaReceivingPage';
import { ProductionPlansPage } from './pages/ProductionPlansPage';
import { ProductsPage } from './pages/ProductsPage';
import { ReceivingPage } from './pages/ReceivingPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { SummaryPage } from './pages/SummaryPage';
import { UsersPage } from './pages/UsersPage';
import { WarehousesPage } from './pages/WarehousesPage';

const OperationsRedirect: React.FC = () => {
  const [sp] = useSearchParams();
  const txType = (sp.get('type') || '').toUpperCase();
  const next = new URLSearchParams(sp);
  next.delete('type');
  const qs = next.toString();
  const target =
    txType === 'OUTBOUND'
      ? '/dispatch'
      : txType === 'TRANSFER'
      ? '/transfer'
      : txType === 'ADJUSTMENT'
      ? '/cycle-count'
      : '/receiving';
  return <Navigate to={qs ? `${target}?${qs}` : target} replace />;
};

const OutboundRedirect: React.FC = () => {
  const [sp] = useSearchParams();
  const qs = sp.toString();
  return <Navigate to={qs ? `/dispatch?${qs}` : '/dispatch'} replace />;
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-[#0d0d0d] text-sm text-neutral-500">
        กำลังโหลดข้อมูลผู้ใช้งาน...
      </div>
    );
  }
  if (!user) {
    return (
      <Navigate
        to="/login"
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }
  return <>{children}</>;
};

const RequireAdmin: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAdmin, firstAllowedPath } = useAuth();
  if (!isAdmin) {
    return <Navigate to={firstAllowedPath} replace />;
  }
  return <>{children}</>;
};

const RequireMenu: React.FC<{ menu: MenuKey; children: React.ReactNode }> = ({
  menu,
  children,
}) => {
  const { can, firstAllowedPath } = useAuth();
  if (!can(menu, 'read')) {
    return <Navigate to={firstAllowedPath} replace />;
  }
  return <>{children}</>;
};

const NoAccessPage: React.FC = () => (
  <div className="owui-card p-10 text-center max-w-md mx-auto mt-12 space-y-2">
    <h2 className="text-base font-semibold text-neutral-900 dark:text-white">
      ยังไม่ได้รับสิทธิ์เข้าถึงเมนู
    </h2>
    <p className="text-xs text-neutral-500 dark:text-neutral-400">
      กรุณาติดต่อผู้ดูแลระบบ (Admin) เพื่อกำหนดสิทธิ์การเข้าใช้งานเมนูให้กับบัญชีของคุณ
    </p>
  </div>
);

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ThemeProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/pda"
                element={
                  <RequireAuth>
                    <PdaLayout />
                  </RequireAuth>
                }
              >
                <Route index element={<PdaHomePage />} />
                <Route
                  path="receiving"
                  element={
                    <RequireMenu menu="receiving">
                      <PdaReceivingPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="receiving/:orderId"
                  element={
                    <RequireMenu menu="receiving">
                      <PdaReceivingPage />
                    </RequireMenu>
                  }
                />
              </Route>
              <Route
                element={
                  <RequireAuth>
                    <AppLayout />
                  </RequireAuth>
                }
              >
                <Route
                  path="/"
                  element={
                    <RequireMenu menu="dashboard">
                      <DashboardPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/orders"
                  element={
                    <RequireMenu menu="orders">
                      <OrdersPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/production-plans"
                  element={
                    <RequireMenu menu="orders">
                      <ProductionPlansPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/receiving"
                  element={
                    <RequireMenu menu="receiving">
                      <ReceivingPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/putaway"
                  element={
                    <RequireMenu menu="putaway">
                      <OperationsPage key="op-putaway" mode="putaway" />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/production-issue"
                  element={
                    <RequireMenu menu="production_issue">
                      <OperationsPage key="op-production-issue" mode="production_issue" />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/outsource-issue"
                  element={
                    <RequireMenu menu="outsource_issue">
                      <OperationsPage key="op-outsource-issue" mode="outsource_issue" />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/dispatch"
                  element={
                    <RequireMenu menu="dispatch">
                      <OperationsPage key="op-dispatch" mode="dispatch" />
                    </RequireMenu>
                  }
                />
                <Route path="/outbound" element={<OutboundRedirect />} />
                <Route
                  path="/transfer"
                  element={
                    <RequireMenu menu="transfer">
                      <OperationsPage key="op-transfer" mode="transfer" />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/returns"
                  element={
                    <RequireMenu menu="returns">
                      <OperationsPage key="op-returns" mode="returns" />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/cycle-count"
                  element={
                    <RequireAdmin>
                      <OperationsPage key="op-cycle-count" mode="cycle_count" />
                    </RequireAdmin>
                  }
                />
                <Route
                  path="/summary"
                  element={
                    <RequireMenu menu="summary">
                      <SummaryPage />
                    </RequireMenu>
                  }
                />
                <Route path="/operations" element={<OperationsRedirect />} />
                <Route
                  path="/inventory"
                  element={
                    <RequireMenu menu="inventory">
                      <InventoryPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/ledger"
                  element={
                    <RequireMenu menu="ledger">
                      <LedgerPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/clients"
                  element={
                    <RequireMenu menu="clients">
                      <ClientsPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/products"
                  element={
                    <RequireMenu menu="products">
                      <ProductsPage key="products-all" />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/linked-products"
                  element={
                    <RequireMenu menu="products">
                      <ProductsPage key="products-linked" linkedOnly />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/warehouses"
                  element={
                    <RequireMenu menu="warehouses">
                      <WarehousesPage />
                    </RequireMenu>
                  }
                />
                <Route
                  path="/suppliers"
                  element={
                    <RequireMenu menu="suppliers">
                      <SuppliersPage />
                    </RequireMenu>
                  }
                />
                <Route path="/no-access" element={<NoAccessPage />} />
                <Route
                  path="/users"
                  element={
                    <RequireAdmin>
                      <UsersPage />
                    </RequireAdmin>
                  }
                />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
};

export default App;
