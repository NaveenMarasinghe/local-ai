import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import { listTemplates } from '../api/templates.api';

export function useTemplates() {
  const { token } = useAuth();
  return useQuery({
    queryKey: ['templates'],
    queryFn: () => listTemplates(token!),
    enabled: !!token,
  });
}
