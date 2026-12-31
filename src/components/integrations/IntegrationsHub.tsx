import { useState } from 'react';
import { motion } from '@/components/ui/motion';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Zap, Bug, ArrowRight, Building2, Wifi } from 'lucide-react';
import { N8nIntegrationView } from './N8nIntegrationView';
import { SentryIntegrationView } from './SentryIntegrationView';
import { CrmPromoIntegrationView } from './CrmPromoIntegrationView';
import { EvolutionApiIntegrationView } from './EvolutionApiIntegrationView';

type IntegrationView = 'hub' | 'n8n' | 'sentry' | 'crm-promo' | 'evolution-api';

const integrations = [
  {
    id: 'evolution-api' as const,
    name: 'Evolution API',
    description: 'Conexão com WhatsApp via Evolution API. Configure URL e chave de acesso.',
    icon: Wifi,
    color: 'bg-whatsapp',
    status: 'available' as const,
  },
  {
    id: 'n8n' as const,
    name: 'n8n',
    description: 'Automação de workflows via webhooks. Conecte eventos do sistema a fluxos n8n.',
    icon: Zap,
    color: 'bg-warning',
    status: 'available' as const,
  },
  {
    id: 'sentry' as const,
    name: 'Sentry',
    description: 'Monitoramento de erros, performance e session replays em tempo real.',
    icon: Bug,
    color: 'bg-[hsl(255_35%_27%)]',
    status: 'available' as const,
  },
  {
    id: 'crm-promo' as const,
    name: 'CRM Promo',
    description: 'CRM proprio da Promo: conversas do WhatsApp viram leads no nosso sistema.',
    icon: Building2,
    color: 'bg-[hsl(160_84%_39%)]',
    status: 'available' as const,
  },
];

/** Integrations Hub component for the integrations section. */
export function IntegrationsHub() {
  const [currentView, setCurrentView] = useState<IntegrationView>('hub');

  if (currentView === 'evolution-api')
    return (
      <div>
        <div className="p-4 pb-0">
          <Button variant="ghost" size="sm" onClick={() => setCurrentView('hub')}>
            ← Voltar
          </Button>
        </div>
        <EvolutionApiIntegrationView />
      </div>
    );

  if (currentView === 'n8n')
    return (
      <div>
        <div className="p-4 pb-0">
          <Button variant="ghost" size="sm" onClick={() => setCurrentView('hub')}>
            ← Voltar
          </Button>
        </div>
        <N8nIntegrationView />
      </div>
    );

  if (currentView === 'sentry')
    return (
      <div>
        <div className="p-4 pb-0">
          <Button variant="ghost" size="sm" onClick={() => setCurrentView('hub')}>
            ← Voltar
          </Button>
        </div>
        <SentryIntegrationView />
      </div>
    );

  if (currentView === 'crm-promo')
    return (
      <div>
        <div className="p-4 pb-0">
          <Button variant="ghost" size="sm" onClick={() => setCurrentView('hub')}>
            ← Voltar
          </Button>
        </div>
        <CrmPromoIntegrationView />
      </div>
    );

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="font-display text-2xl font-bold text-foreground">Integrações</h1>
        <p className="text-sm text-muted-foreground">Conecte ferramentas externas ao seu sistema</p>
      </motion.div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {integrations.map((integration, i) => (
          <motion.div
            key={integration.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
          >
            <Card className="h-full border-secondary/30 transition-colors hover:border-primary/30">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`h-10 w-10 rounded-lg ${integration.color} flex items-center justify-center`}
                    >
                      <integration.icon className="h-5 w-5 text-foreground" />
                    </div>
                    <div>
                      <CardTitle className="text-base">{integration.name}</CardTitle>
                    </div>
                  </div>
                  <Badge variant="outline" className="text-[10px]">
                    {integration.status === 'available' ? 'Disponível' : integration.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription className="mb-4 text-xs">
                  {integration.description}
                </CardDescription>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() => setCurrentView(integration.id)}
                >
                  Configurar <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </CardContent>
            </Card>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
