import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppLayout } from './components/AppLayout';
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
import { ProductsPage } from './pages/ProductsPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { UsersPage } from './pages/UsersPage';
import { WarehousesPage } from './pages/WarehousesPage';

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
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-[#0d0d0d] text-sm text-neutral-500">
        กำลังโหลดข้อมูลผู้ใช้งาน...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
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
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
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
                  path="/operations"
                  element={
                    <RequireMenu menu="operations">
                      <OperationsPage />
                    </RequireMenu>
                  }
                />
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
                      <ProductsPage />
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
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
};

export default App;
