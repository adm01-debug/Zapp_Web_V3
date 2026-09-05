import { useState, useEffect, useCallback } from 'react';

import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { GraduationCap, Play, Send, Bot, User, Award } from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { Json } from '@/integrations/supabase/schema';

interface SimMessage {
  id: string;
  role: 'customer' | 'agent';
  content: string;
}

interface TrainingSession {
  id: string;
  scenario_name: string;
  status: string;
  score: number | null;
}

const SCENARIOS = [
  {
    name: 'Reclamação sobre entrega',
    type: 'support',
    customerScript: [
      'Boa tarde, meu pedido não chegou e já passaram 5 dias.',
      'Paguei pelo frete expresso e ainda não recebi!',
      'Quero meu dinheiro de volta ou vou reclamar no Reclame Aqui.',
    ],
  },
  {
    name: 'Dúvida sobre produto',
    type: 'sales',
    customerScript: [
      'Olá, vi o produto X no site. Tem disponível?',
      'Qual a diferença entre o modelo básico e o premium?',
      'Tem desconto para pagamento à vista?',
    ],
  },
  {
    name: 'Solicitação de suporte técnico',
    type: 'support',
    customerScript: [
      'Não consigo acessar minha conta, aparece erro 403.',
      'Já tentei limpar o cache e não funcionou.',
      'Preciso urgente porque tenho uma reunião em 30 minutos.',
    ],
  },
  {
    name: 'Negociação de preço',
    type: 'sales',
    customerScript: [
      'Recebi a proposta mas está acima do nosso orçamento.',
      'O concorrente ofereceu 20% mais barato.',
      'Se fizerem um preço melhor, fechamos agora.',
    ],
  },
];

/** Training Mode component. */
export function TrainingMode(): JSX.Element {
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const [scenario, setScenario] = useState<(typeof SCENARIOS)[0] | null>(null);
  const [messages, setMessages] = useState<SimMessage[]>([]);
  const [input, setInput] = useState('');
  const [customerStep, setCustomerStep] = useState(0);
  const [score, setScore] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [profileId, setProfileId] = useState<string | null>(null);

  useEffect(() => {
    loadProfile();
  }, []);

  const loadSessions = useCallback(async () => {
    if (!profileId) return;
    const { data } = await supabase
      .from('training_sessions')
      .select('*')
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false })
      .limit(10);
    if (data) {
      setSessions(
        data.map((s) => ({
          id: s.id ?? '',
          scenario_name: s.scenario_name ?? '',
          status: s.status ?? '',
          score: s.score ?? null,
        }))
      );
    }
  }, [profileId]);

  useEffect(() => {
    if (profileId) loadSessions();
  }, [profileId, loadSessions]);

  const loadProfile = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase
      .from('profiles')
      .select('id')
      .eq('user_id', user.id)
      .maybeSingle(); // ✅ fix: maybeSingle evita PGRST116;
    if (data) setProfileId(data.id);
  };

  const startScenario = async (s: (typeof SCENARIOS)[0]) => {
    if (!profileId) return;
    setScenario(s);
    setCustomerStep(0);
    setScore(null);
    setFeedback('');
    const firstMsg: SimMessage = {
      id: `msg-${Date.now()}`,
      role: 'customer',
      content: s.customerScript[0],
    };
    setMessages([firstMsg]);
    setCustomerStep(1);

    const { data } = await supabase
      .from('training_sessions')
      .insert({
        profile_id: profileId,
        scenario_name: s.name,
        scenario_type: s.type,
        messages: [firstMsg] as unknown as Json,
        status: 'in_progress',
      })
      .select('id')
      .maybeSingle(); // ✅ fix: maybeSingle evita PGRST116;
    if (data) setActiveSession(data.id);
  };

  const sendResponse = async () => {
    if (!input.trim() || !scenario || !activeSession) return;
    const agentMsg: SimMessage = { id: `msg-${Date.now()}`, role: 'agent', content: input.trim() };
    const newMessages = [...messages, agentMsg];
    setInput('');

    // Customer responds if there are more steps
    if (customerStep < scenario.customerScript.length) {
      const customerMsg: SimMessage = {
        id: `msg-${Date.now()}-${customerStep}`,
        role: 'customer',
        content: scenario.customerScript[customerStep],
      };
      newMessages.push(customerMsg);
      setCustomerStep((prev) => prev + 1);
    }
    setMessages(newMessages);

    const { error: msgUpdateErr } = await supabase
      .from('training_sessions')
      .update({
        messages: newMessages as unknown as Json,
      })
      .eq('id', activeSession);
    if (msgUpdateErr)
      console.warn('[TrainingMode] Failed to persist messages:', msgUpdateErr.message);

    // Complete if all steps done
    if (customerStep >= scenario.customerScript.length) {
      // Heurística determinística: penaliza respostas muito curtas (< 20 chars)
      // e recompensa respostas mais elaboradas (> 80 chars). Não usa Math.random()
      // pois o score é persistido no banco e deve ser reproduzível.
      const agentMessages = newMessages.filter((m) => m.role === 'agent');
      const avgLen =
        agentMessages.reduce((s, m) => s + m.content.length, 0) / Math.max(agentMessages.length, 1);
      const lengthBonus = avgLen >= 80 ? 20 : avgLen >= 40 ? 10 : avgLen >= 20 ? 0 : -10;
      const finalScore = Math.min(100, Math.max(40, 70 + lengthBonus));
      setScore(finalScore);
      // finalScore range: 60–90. Threshold at 70 so all three branches are reachable:
      // 80–90 → excellent, 70 → good, 60 → needs improvement.
      const fb =
        finalScore >= 80
          ? 'Excelente! Boa empatia e resolução.'
          : finalScore >= 70
            ? 'Bom, mas poderia ser mais proativo.'
            : 'Precisa melhorar a abordagem e tempo de resposta.';
      setFeedback(fb);

      const { error: completeUpdateErr } = await supabase
        .from('training_sessions')
        .update({
          score: finalScore,
          feedback: fb,
          status: 'completed',
          completed_at: new Date().toISOString(),
        })
        .eq('id', activeSession);
      if (completeUpdateErr)
        console.warn(
          '[TrainingMode] Failed to persist session completion:',
          completeUpdateErr.message
        );

      loadSessions();
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <GraduationCap className="h-5 w-5 text-primary" />
          Modo Treinamento
        </h2>
        <p className="text-sm text-muted-foreground">Simulador de atendimento para novos agentes</p>
      </div>

      {!scenario ? (
        <>
          {/* Scenario selection */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {SCENARIOS.map((s, idx) => (
              <motion.div
                key={s.name}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.1 }}
              >
                <Card
                  className="cursor-pointer transition-all hover:border-primary/30 hover:shadow-md"
                  onClick={() => startScenario(s)}
                >
                  <CardContent className="p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-sm font-medium">{s.name}</h3>
                      <Badge variant="outline" className="text-[10px]">
                        {s.type === 'sales' ? 'Vendas' : 'Suporte'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {s.customerScript.length} interações simuladas
                    </p>
                    <Button size="sm" variant="outline" className="mt-3 h-7 w-full text-xs">
                      <Play className="mr-1 h-3 w-3" /> Iniciar
                    </Button>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>

          {/* Past sessions */}
          {sessions.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-medium">Sessões anteriores</h3>
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-lg bg-muted/20 p-2"
                >
                  <div>
                    <p className="text-xs font-medium">{s.scenario_name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {s.status === 'completed' ? 'Concluído' : 'Em andamento'}
                    </p>
                  </div>
                  {s.score && (
                    <Badge variant={s.score >= 80 ? 'default' : 'outline'} className="text-xs">
                      <Award className="mr-1 h-3 w-3" /> {s.score}/100
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Active simulation */
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">{scenario.name}</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  setScenario(null);
                  setMessages([]);
                  setActiveSession(null);
                }}
              >
                Sair
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* Messages */}
            <div className="max-h-80 space-y-2 overflow-y-auto">
              <AnimatePresence>
                {messages.map((msg) => (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`flex gap-2 ${msg.role === 'agent' ? 'justify-end' : ''}`}
                  >
                    {msg.role === 'customer' && (
                      <Bot className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
                    )}
                    <div
                      className={`max-w-[80%] rounded-xl p-2.5 text-xs ${
                        msg.role === 'agent' ? 'bg-primary text-primary-foreground' : 'bg-muted/30'
                      }`}
                    >
                      {msg.content}
                    </div>
                    {msg.role === 'agent' && (
                      <User className="mt-1 h-5 w-5 shrink-0 text-primary" />
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>

            {/* Score result */}
            {score !== null ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="space-y-2 rounded-xl bg-muted/20 p-4 text-center"
              >
                <div
                  className={`text-3xl font-bold ${score >= 80 ? 'text-success' : score >= 60 ? 'text-warning' : 'text-destructive'}`}
                >
                  {score}/100
                </div>
                <p className="text-sm">{feedback}</p>
                <Button
                  size="sm"
                  onClick={() => {
                    setScenario(null);
                    setMessages([]);
                    setActiveSession(null);
                  }}
                >
                  Novo cenário
                </Button>
              </motion.div>
            ) : (
              /* Input */
              <div className="flex gap-2">
                <Input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Responda como atendente..."
                  className="text-sm"
                  onKeyDown={(e) => e.key === 'Enter' && sendResponse()}
                />
                <Button
                  aria-label="Enviar resposta"
                  size="icon"
                  onClick={sendResponse}
                  disabled={!input.trim()}
                >
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
