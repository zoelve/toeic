-- Migration : ajoute une "aide" d'usage séparée de la traduction (vocab)
-- À exécuter dans l'éditeur SQL de Supabase (Dashboard > SQL Editor > New query)

alter table vocabulaire add column if not exists aide text;

comment on column vocabulaire.aide is 'Note d''usage courte (construction, position dans la phrase) affichée en rouge sous l''exemple, séparée de la traduction pour ne pas gêner la lecture rapide.';
