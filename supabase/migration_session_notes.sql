-- Migration : table des notes de séance (commentaire libre après une révision)
-- À exécuter dans l'éditeur SQL de Supabase (Dashboard > SQL Editor > New query)

create table if not exists session_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  note text not null,
  score_pct integer,
  total integer,
  correct integer,
  categories text
);

comment on table session_notes is 'Commentaires libres laissés par l''utilisateur après une séance de révision (ex: "c''était vraiment dur").';
comment on column session_notes.categories is 'Résumé de la sélection de la séance (ex: noms des catégories ou "Tout le carnet").';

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
