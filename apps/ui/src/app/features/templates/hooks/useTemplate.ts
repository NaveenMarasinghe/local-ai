import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import { getTemplate } from '../api/templates.api';

export function useTemplate(id: string | undefined) {
  const { token } = useAuth();
  return useQuery({
    queryKey: ['templates', id],
    queryFn: () => getTemplate(token!, id!),
    enabled: !!token && !!id,
  });
}
