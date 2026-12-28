-- Migration : rattache les notes de séance aux mots précis de la séance
-- À exécuter dans l'éditeur SQL de Supabase (Dashboard > SQL Editor > New query)

alter table session_notes add column if not exists missed_word_ids jsonb;
alter table session_notes add column if not exists word_ids jsonb;

comment on column session_notes.missed_word_ids is 'IDs des mots ratés pendant la séance (tableau JSON), pour pouvoir les rejouer directement depuis la note.';
comment on column session_notes.word_ids is 'IDs de tous les mots de la séance (tableau JSON), au cas où on veuille revoir l''ensemble plutôt que seulement les mots ratés.';
