import { motion } from 'framer-motion';
import { ShieldAlert, Home, ArrowLeft, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNavigate, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getLogger } from '@/lib/logger';

const log = getLogger('AccessDenied');

/** Access Denied. */
export default function AccessDenied() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/';

  useEffect(() => {
    // Log unauthorized access attempt locally for telemetry
    log.error('Access denied', { route: from });

    // Log to Supabase audit trail if we have a user
    const logEvent = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const { error: secErr } = await supabase.rpc('log_security_event', {
          p_event_type: 'unauthorized_access',
          p_resource: from,
          p_action: 'NAVIGATE',
          p_status: 'denied',
          p_details: {
            referrer: document.referrer,
            timestamp: new Date().toISOString(),
          },
        });
        if (secErr) log.warn('[security] log_security_event falhou', secErr);
      }
    };
    void logEvent();
  }, [from]);

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4">
      {/* Background Effect */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute left-1/2 top-1/2 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-destructive/10 blur-[120px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="relative z-10 w-full max-w-md text-center"
      >
        <div className="relative mb-8 inline-block">
          <motion.div
            animate={{
              scale: [1, 1.1, 1],
              rotate: [0, 5, -5, 0],
            }}
            transition={{ duration: 4, repeat: Infinity }}
            className="mx-auto flex h-24 w-24 items-center justify-center rounded-3xl bg-destructive/10"
          >
            <ShieldAlert className="h-12 w-12 text-destructive" />
          </motion.div>
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.5 }}
            className="absolute -right-2 -top-2 rounded-xl border border-border bg-background p-2 shadow-lg"
          >
            <Lock className="h-4 w-4 text-muted-foreground" />
          </motion.div>
        </div>

        <motion.h1
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="mb-4 text-3xl font-bold"
        >
          Acesso Negado
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="mb-8 text-muted-foreground"
        >
          Você não tem as permissões necessárias para acessar esta página. Se acredita que isso é um
          erro, entre em contato com o administrador.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="flex flex-col justify-center gap-3 sm:flex-row"
        >
          <Button variant="outline" className="gap-2" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4" />
            Voltar
          </Button>
          <Button className="gap-2" onClick={() => navigate('/')}>
            <Home className="h-4 w-4" />
            Início
          </Button>
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1 }}
          className="mt-12 text-xs text-muted-foreground/50"
        >
          ID da tentativa: {Math.random().toString(36).substring(2, 10).toUpperCase()}
        </motion.div>
      </motion.div>
    </div>
  );
}
