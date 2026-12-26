import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { MenuLauncherGrid } from '../components/FrequentMenusStrip';
import type { DashboardSummary } from '../types';

export const DashboardPage: React.FC = () => {
  const { data } = useQuery<DashboardSummary>({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiFetch<DashboardSummary>('/api/dashboard/summary'),
  });

  return <MenuLauncherGrid summary={data} />;
};
