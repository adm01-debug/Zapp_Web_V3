-- Resgatado de volume Docker orfao (esquema d64ed244844e); NAO e migration.
-- Itens: TABLE:staging_whatsapp_chats, TABLE:staging_whaticket_contacts
-- Bancos de origem (exemplos): 61edf03e40e4/postgres (+0)

CREATE TABLE public.staging_whaticket_contacts (
    id text,
    whaticket_id text,
    name text,
    treatment_name text,
    number text,
    email text,
    is_verified text,
    is_group text,
    whatsapp_user_id text,
    profile_pic_url text,
    last_ticket_id text,
    last_ticket_status text,
    last_message_at text,
    tags_json text,
    phone_normalized text,
    phone_ddd text,
    phone_local text,
    matched_contact_id text,
    matched_company_id text,
    match_source text,
    match_score text,
    crm_contact_name text,
    crm_company_name text,
    status text,
    has_valid_name text,
    is_new_contact text,
    action_taken text,
    error_message text,
    whaticket_created_at text,
    whaticket_updated_at text,
    processed_at text,
    created_at text,
    updated_at text
);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN id SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN whaticket_id SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN name SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN treatment_name SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN number SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN email SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN is_verified SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN is_group SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN whatsapp_user_id SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN profile_pic_url SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN last_ticket_id SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN last_ticket_status SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN last_message_at SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN tags_json SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN phone_normalized SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN phone_ddd SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN phone_local SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN matched_contact_id SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN matched_company_id SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN match_source SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN match_score SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN crm_contact_name SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN crm_company_name SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN status SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN has_valid_name SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN is_new_contact SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN action_taken SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN error_message SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN whaticket_created_at SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN whaticket_updated_at SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN processed_at SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN created_at SET (pg_attver=22138976);
ALTER TABLE ONLY public.staging_whaticket_contacts ALTER COLUMN updated_at SET (pg_attver=22138976);
CREATE TABLE public.staging_whatsapp_chats (
    id text,
    remote_jid text,
    push_name text,
    phone_normalized text,
    total_messages text,
    last_message_at text,
    matched_contact_id text,
    matched_company_id text,
    match_type text,
    match_score text,
    classificacao text,
    classificacao_confianca text,
    classificacao_json text,
    disc_primario text,
    disc_secundario text,
    disc_scores text,
    vak_primario text,
    vak_scores text,
    perfil_json text,
    status text,
    error_message text,
    processed_at text,
    created_at text,
    updated_at text
);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN id SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN remote_jid SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN push_name SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN phone_normalized SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN total_messages SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN last_message_at SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN matched_contact_id SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN matched_company_id SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN match_type SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN match_score SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN classificacao SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN classificacao_confianca SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN classificacao_json SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN disc_primario SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN disc_secundario SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN disc_scores SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN vak_primario SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN vak_scores SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN perfil_json SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN status SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN error_message SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN processed_at SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN created_at SET (pg_attver=22216352);
ALTER TABLE ONLY public.staging_whatsapp_chats ALTER COLUMN updated_at SET (pg_attver=22216352);
