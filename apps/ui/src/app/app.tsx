import React, { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './features/auth/AuthContext';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { ChatPage } from './features/chat/ChatPage';
import { DashboardLayout } from './features/dashboard/DashboardLayout';
import { DataRecordsPage } from './features/data-records/DataRecordsPage';
import { AdminRoute } from './shared/components/AdminRoute';

const TemplatesPage = lazy(() =>
  import('./features/templates').then((m) => ({ default: m.TemplatesPage })),
);
const TemplateFormPage = lazy(() =>
  import('./features/templates').then((m) => ({ default: m.TemplateFormPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30000 },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/" element={<DashboardLayout />}>
              <Route index element={<Navigate to="/chat" replace />} />
              <Route path="chat" element={<ChatPage />} />
              <Route path="chat/:conversationId" element={<ChatPage />} />
              <Route path="records" element={<DataRecordsPage />} />
              <Route
                path="templates"
                element={
                  <AdminRoute>
                    <Suspense fallback={<p className="p-6 text-gray-500">Loading…</p>}>
                      <TemplatesPage />
                    </Suspense>
                  </AdminRoute>
                }
              />
              <Route
                path="templates/new"
                element={
                  <AdminRoute>
                    <Suspense fallback={<p className="p-6 text-gray-500">Loading…</p>}>
                      <TemplateFormPage />
                    </Suspense>
                  </AdminRoute>
                }
              />
              <Route
                path="templates/:id/edit"
                element={
                  <AdminRoute>
                    <Suspense fallback={<p className="p-6 text-gray-500">Loading…</p>}>
                      <TemplateFormPage />
                    </Suspense>
                  </AdminRoute>
                }
              />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;

