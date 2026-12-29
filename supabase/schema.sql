-- Schéma Supabase pour le vocabulaire TOEIC
-- À exécuter dans l'éditeur SQL de Supabase (Dashboard > SQL Editor > New query)

create extension if not exists pgcrypto;

create table if not exists vocabulaire (
  id uuid primary key default gen_random_uuid(),
  expression text not null unique,
  traduction text not null,
  exemple text,
  categorie text not null,
  source text default 'fiche-grammaire-toeic',
  fois_revu integer not null default 0,
  fois_correct integer not null default 0,
  derniere_revision timestamptz,
  created_at timestamptz not null default now(),
  date_ajout timestamptz,
  aide text
);

comment on column vocabulaire.date_ajout is 'Horodatage du lot d''ajout ("mots du jour") : les mots ajoutés ensemble partagent la même valeur ; NULL pour les mots plus anciens non concernés par cette fonctionnalité.';
comment on column vocabulaire.aide is 'Note d''usage courte (construction, position dans la phrase) affichée en rouge sous l''exemple, séparée de la traduction pour ne pas gêner la lecture rapide.';

comment on table vocabulaire is 'Vocabulaire TOEIC extrait des fiches de révision, révisé quotidiennement.';

-- Active la Row Level Security
alter table vocabulaire enable row level security;

-- ⚠️ Ce projet est un outil de révision personnel, sans authentification.
-- La clé "publishable"/anon donnée à l'app a donc besoin d'un accès direct en
-- lecture/écriture sur cette table. Ne réutilise pas cette clé sur un projet
-- public : n'importe qui la possédant pourrait lire/modifier ces lignes.
create policy "lecture publique vocabulaire"
  on vocabulaire for select
  to anon
  using (true);

create policy "insertion publique vocabulaire"
  on vocabulaire for insert
  to anon
  with check (true);

create policy "mise a jour publique vocabulaire"
  on vocabulaire for update
  to anon
  using (true)
  with check (true);

-- Table des règles de grammaire/collocations TOEIC (onglet "Règles")
create table if not exists regles (
  id uuid primary key default gen_random_uuid(),
  regle text not null unique,
  explication text not null,
  exemple text,
  categorie text not null default 'general',
  created_at timestamptz not null default now(),
  date_ajout timestamptz
);

comment on table regles is 'Règles de grammaire/collocations TOEIC (ex: "should + verbe de base", "whose + nom") affichées dans l''onglet Règles du carnet.';
comment on column regles.date_ajout is 'Horodatage du lot d''ajout, même logique que vocabulaire.date_ajout.';

alter table regles enable row level security;

create policy "lecture publique regles"
  on regles for select
  to anon
  using (true);

create policy "insertion publique regles"
  on regles for insert
  to anon
  with check (true);

create policy "mise a jour publique regles"
  on regles for update
  to anon
  using (true)
  with check (true);

-- Table des notes de séance (commentaire libre après une révision)
create table if not exists session_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  note text not null,
  score_pct integer,
  total integer,
  correct integer,
  categories text,
  missed_word_ids jsonb,
  word_ids jsonb
);

comment on table session_notes is 'Commentaires libres laissés par l''utilisateur après une séance de révision (ex: "c''était vraiment dur").';
comment on column session_notes.categories is 'Résumé de la sélection de la séance (ex: noms des catégories ou "Tout le carnet").';
comment on column session_notes.missed_word_ids is 'IDs des mots ratés pendant la séance (tableau JSON), pour pouvoir les rejouer directement depuis la note.';
comment on column session_notes.word_ids is 'IDs de tous les mots de la séance (tableau JSON), au cas où on veuille revoir l''ensemble plutôt que seulement les mots ratés.';

alter table session_notes enable row level security;

create policy "lecture publique session_notes"
  on session_notes for select
  to anon
  using (true);

create policy "insertion publique session_notes"
  on session_notes for insert
  to anon
  with check (true);

create policy "mise a jour publique session_notes"
  on session_notes for update
  to anon
  using (true)
  with check (true);
