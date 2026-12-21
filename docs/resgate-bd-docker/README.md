# Resgate de trabalho de agentes encontrado em bancos Docker orfaos

Estes arquivos **nao sao migrations** e **nao devem ser aplicados automaticamente**.
Cada `.sql` traz a definicao (DDL) de objetos que existiam em bancos de teste criados por agentes
(volumes Docker orfaos) e que **nao apareciam em nenhuma migration** deste repositorio nem de outro.

Foram preservados aqui para nao se perder nada antes da limpeza desses volumes. Muitos itens sao
sondas descartaveis (`dbg*`, `trg1`, `nova3`...). Outros podem ser trabalho real; revisar e, se for o
caso, transformar em migration propria.

Backup completo (esquema + dados logicos de todos os bancos auditados): `D:\Backups\docker-db-dumps-20261221`.

| Arquivo (hash do esquema) | Bancos que o continham | Objetos |
|---|---|---|
| `000030070771.sql` | 59 | FUNCTION:leitura_papeis_alheias, FUNCTION:leitura_papeis_proprias, FUNCTION:leitura_papeis |
| `06ff3706f7c0.sql` | 1 | TYPE:my_enum, TRIGGER:trg_t1, FUNCTION:f_over, FUNCTION:f_noarg |
| `40bb6474fe1a.sql` | 1 | FUNCTION:nova_rpc |
| `4174dd21c17f.sql` | 1 | TABLE:cron_log, TABLE:sched_cmd |
| `5588dfcec439.sql` | 1 | FUNCTION:leitura_papeis_authenticated, FUNCTION:papel_visivel |
| `5a9b49ceb7d7.sql` | 1 | FUNCTION:agent_knowledge_context |
| `6f004eb52395.sql` | 1 | FUNCTION:nova4, FUNCTION:nova3, FUNCTION:nova5 |
| `7b21b4f224ae.sql` | 1 | FUNCTION:getlim |
| `86d36cac92c4.sql` | 2 | FUNCTION:_e44_noop_trigger |
| `965dd20da7eb.sql` | 1 | TABLE:pt2, TABLE:pt2_a |
| `9b5866766e5a.sql` | 2 | TRIGGER:trg1 |
| `a61651b6517b.sql` | 1 | TABLE:tambem_com_rls, VIEW:minha_view |
| `af51641ca0a7.sql` | 1 | FUNCTION:vp2 |
| `c7781b6498e1.sql` | 1 | TABLE:caso_notx, TABLE:caso_d, TABLE:caso_a |
| `caeb6579b338.sql` | 1 | TRIGGER:trg_child, FUNCTION:trg2 |
| `cc0c0b6bd586.sql` | 2 | TYPE:contact_state, TYPE:text_range, TYPE:contact_label, FUNCTION:get_contact |
| `d64ed244844e.sql` | 1 | TABLE:staging_whatsapp_chats, TABLE:staging_whaticket_contacts |
| `e2fd977ff465.sql` | 2 | FUNCTION:trg_fn |
| `ee4ad8013421.sql` | 1 | TABLE:empty_t |
