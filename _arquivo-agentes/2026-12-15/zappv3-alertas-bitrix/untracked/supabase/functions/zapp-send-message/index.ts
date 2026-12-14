// zapp-send-message — caminho ÚNICO de mensagem interna da Promo Brindes.
//
// Motivo (ordem do dono, 2026-12-14): toda mensagem aos colaboradores da PROMO
// BRINDES — contato individual OU grupo de trabalho — sai pelo Zapp, nunca pelo
// Bitrix24. Esta edge é o transporte: SQL (pg_net) e outras edges chamam aqui;
// nada mais fala direto com a Evolution para enviar mensagem interna.
//
// Contrato zapp-send-message@v1:
//   { to, text, instance?, delay?, contact_id?, metadata? }
//     to   = telefone (com ou sem +55) OU JID (...@s.whatsapp.net | ...@g.us)
//     text = texto plano (o chamador formata — aqui não há BB-code nem markdown)
//
// Comportamento:
//   1. resolve a instância (body.instance → vault evolution_instance_name → wpp2);
//   2. instância pausada (zapp.is_instance_paused) → 200 com skipped, sem envio;
//   3. token por instância (evolution_instance_token_<inst>) → token wpp2 → chave global;
//   4. POST {url}/message/sendText/{instance} {number, text, delay} com timeout 15s
//      e SEM retry (POST ambíguo duplicaria a mensagem no WhatsApp);
//   5. sempre 200 (nunca 5xx) — o chamador decide o que fazer com {sent:false}.
//
// Auth: requireServiceRoleOrCron (service role bearer OU x-cron-secret).
import { createZappAdminClient } from '../_shared/db-client.ts';
import { requireServiceRoleOrCron } from '../_shared/auth.ts';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getSecret } from '../_shared/vault.ts';
import { isInstancePaused } from '../_shared/instance-pause.ts';
import { parseOrReject } from '../_shared/contract-kit.ts';
import { CONTRACT_SCHEMAS } from '../_shared/contract-schemas.ts';
import { readJsonBodyOrEmpty } from '../_shared/validation.ts';
import { getLogger } from '../_shared/logger.ts';

const log = getLogger('zapp-send-message');

const FETCH_TIMEOUT_MS = 15_000;
const DEFAULT_INSTANCE = 'wpp2';
const MAX_TEXT = 4_096;

function json(req: Request, body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

/**
 * Telefone digitado por humano (máscara, +55, DDD) ou JID de contato/grupo.
 * JID passa intacto; telefone com 10/11 dígitos ganha o DDI 55.
 */
export function normalizeTarget(raw: string): string {
  const value = raw.trim();
  if (value.includes('@')) return value;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

/** Id da mensagem na resposta da Evolution (GO/REST variam o formato). */
export function extractMessageId(payload: unknown): string | null {
  const root = asRecord(payload);
  const key = asRecord(root.key);
  const data = asRecord(root.data);
  const dataKey = asRecord(data.key);
  for (const candidate of [key.id, root.id, root.messageId, dataKey.id, data.id]) {
    if (typeof candidate === 'string' && candidate.length > 0) return candidate;
  }
  return null;
}

async function resolveToken(instance: string): Promise<string | null> {
  return (await getSecret(`evolution_instance_token_${instance}`)) ??
    (await getSecret('evolution_instance_token_wpp2')) ??
    (await getSecret('evolution_api_key'));
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: getCorsHeaders(req) });

  const authErr = requireServiceRoleOrCron(req);
  if (authErr) return authErr;

  const parsed = parseOrReject(
    'zapp-send-message',
    CONTRACT_SCHEMAS['zapp-send-message'],
    req,
    await readJsonBodyOrEmpty(req),
    { extraHeaders: getCorsHeaders(req) },
  );
  if (parsed.ok === false) return parsed.response;

  const body = asRecord(parsed.data);
  const to = normalizeTarget(String(body.to ?? ''));
  const text = String(body.text ?? '').slice(0, MAX_TEXT);
  const isGroup = to.includes('@g.us');

  if (!to || !text) {
    return json(req, { sent: false, error: 'to e text são obrigatórios', to, group: isGroup }, 400);
  }

  const supabase = createZappAdminClient();
  const instance = String(body.instance ?? (await getSecret('evolution_instance_name')) ?? DEFAULT_INSTANCE);

  if (await isInstancePaused(supabase, instance)) {
    log.warn('instância pausada — envio bloqueado', { instance, to, group: isGroup });
    return json(req, { sent: false, skipped: 'instance_paused', instance, to, group: isGroup });
  }

  const url = ((await getSecret('evolution_api_url')) ?? '').replace(/\/+$/, '');
  const apikey = await resolveToken(instance);
  if (!url || !apikey) {
    log.error('vault sem evolution_api_url/token', { instance });
    return json(req, { sent: false, error: 'vault: evolution_api_url ou token da instância ausente', instance, to, group: isGroup });
  }

  const delay = typeof body.delay === 'number' && Number.isFinite(body.delay) ? Math.max(0, body.delay) : 0;

  try {
    const res = await fetch(`${url}/message/sendText/${instance}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey },
      body: JSON.stringify({ number: to, text, delay }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const raw = await res.text();
    if (!res.ok) {
      log.error('Evolution sendText falhou', { instance, status: res.status, body: raw.slice(0, 300) });
      return json(req, {
        sent: false,
        error: `Evolution sendText HTTP ${res.status}`,
        instance,
        to,
        group: isGroup,
      });
    }

    let payload: unknown = null;
    try { payload = JSON.parse(raw); } catch { /* resposta não-JSON: segue sem id */ }
    const messageId = extractMessageId(payload);
    log.info('mensagem interna enviada', { instance, to, group: isGroup, messageId });
    return json(req, { sent: true, instance, to, group: isGroup, message_id: messageId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error('Evolution sendText exception', { instance, error: msg });
    return json(req, { sent: false, error: `Evolution sendText exception: ${msg}`, instance, to, group: isGroup });
  }
});
