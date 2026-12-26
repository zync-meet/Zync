import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { apiRequest } from '@/lib/api-request';

/** GitHub sends people back here with ?installation_id=… after they chose their repositories. */
export const useGitHubInstallation = (uid?: string) => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const installationId = params.get('installation_id');
  useEffect(() => {
    if (!installationId || !uid) {return;}
    navigate('/dashboard/workspace?action=create_project', { replace: true });
    apiRequest('/api/github/install', { method: 'POST', body: { installationId } }).then(
      () => {
        toast.success('Zync can now see the repositories you chose');
        queryClient.invalidateQueries({ queryKey: ['me'] });
        queryClient.invalidateQueries({ queryKey: ['github'] });
      },
      (error) => toast.error((error as Error).message, { duration: 10000 })
    );
  }, [installationId, uid, navigate, queryClient]);
};
