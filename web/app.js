// Client Supabase vendorisé localement (web/vendor/supabase.js) pour ne
// dépendre d'aucun CDN externe à l'exécution.
const { createClient } = window.supabase;

// Mêmes valeurs que .env.example — clé "publishable"/anon, faite pour être
// exposée côté client (voir la mise en garde dans supabase/schema.sql).
const SUPABASE_URL = 'https://cbtjqpoglcudgppulxjm.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_oUEKbEsybqM62xnMfRmwXQ_PJHaCFoj';

const supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const MASTERY_THRESHOLD = 3; // fois_correct >= 3 => mot "maîtrisé"

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const state = {
  words: [],
  categories: [],           // [{ slug, label, words, masteredCount, pct }]
  selectedCats: new Set(['__all__']),
  session: null,            // { queue, index, results:[{id,correct}], missedWords:[] }
  badgesBeforeSession: new Set(),
  lastMissedWords: [],
  regles: [],
  selectedRegleCat: '__all__',
  sessionNotes: [],
  lastSessionStats: null,
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function prettyCategory(slug) {
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function isMastered(word) {
  return (word.fois_correct || 0) >= MASTERY_THRESHOLD;
}

function isStarted(word) {
  return (word.fois_revu || 0) > 0;
}

function dateKey(d) {
  return d.toISOString().slice(0, 10);
}

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('is-visible'), 2200);
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ------------------------------------------------------------------ */
/* Data loading                                                        */
/* ------------------------------------------------------------------ */

async function loadWords() {
  const { data, error } = await supabaseClient
    .from('vocabulaire')
    .select('id, expression, traduction, exemple, categorie, fois_revu, fois_correct, derniere_revision, date_ajout, aide')
    .order('categorie', { ascending: true });

  if (error) {
    showToast("Impossible de charger le carnet — vérifie ta connexion.");
    console.error(error);
    return [];
  }
  return data;
}

async function loadRegles() {
  const { data, error } = await supabaseClient
    .from('regles')
    .select('id, regle, explication, exemple, categorie, date_ajout')
    .order('categorie', { ascending: true });

  if (error) {
    // Table pas encore créée côté Supabase, ou réseau indisponible : on
    // affiche simplement un onglet vide plutôt que de casser le dashboard.
    console.error(error);
    return [];
  }
  return data;
}

function buildCategories(words) {
  const map = new Map();
  for (const w of words) {
    if (!map.has(w.categorie)) map.set(w.categorie, []);
    map.get(w.categorie).push(w);
  }
  return [...map.entries()]
    .map(([slug, list]) => {
      const mastered = list.filter(isMastered).length;
      return {
        slug,
        label: prettyCategory(slug),
        words: list,
        masteredCount: mastered,
        pct: list.length ? Math.round((mastered / list.length) * 100) : 0,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
}

/* ------------------------------------------------------------------ */
/* Stats                                                                */
/* ------------------------------------------------------------------ */

function computeStats(words) {
  const total = words.length;
  const mastered = words.filter(isMastered).length;
  const started = words.filter(isStarted).length;
  const inProgress = started - mastered;
  const untouched = total - started;
  const masteryPct = total ? Math.round((mastered / total) * 100) : 0;
  const totalRevisions = words.reduce((s, w) => s + (w.fois_revu || 0), 0);

  const days = new Set(
    words.filter((w) => w.derniere_revision).map((w) => dateKey(new Date(w.derniere_revision)))
  );

  const streak = computeStreak(days);
  const categoriesTouched = new Set(
    words.filter(isStarted).map((w) => w.categorie)
  ).size;
  const totalCategories = new Set(words.map((w) => w.categorie)).size;

  return {
    total, mastered, started, inProgress, untouched, masteryPct,
    totalRevisions, days, streak, categoriesTouched, totalCategories,
  };
}

function computeStreak(daySet) {
  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);

  // Si rien n'a été fait aujourd'hui, la série "en cours" part d'hier.
  if (!daySet.has(dateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (daySet.has(dateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/* ------------------------------------------------------------------ */
/* Badges                                                               */
/* ------------------------------------------------------------------ */

const BADGES = [
  { id: 'premier-pas', emoji: '🌱', name: 'Premier pas', cond: (s) => s.started >= 1 },
  { id: 'dix-mots', emoji: '📗', name: '10 maîtrisés', cond: (s) => s.mastered >= 10 },
  { id: 'cinquante-mots', emoji: '📚', name: '50 maîtrisés', cond: (s) => s.mastered >= 50 },
  { id: 'cent-mots', emoji: '🏛️', name: '100 maîtrisés', cond: (s) => s.mastered >= 100 },
  { id: 'deux-cent-cinquante', emoji: '🏆', name: '250 maîtrisés', cond: (s) => s.mastered >= 250 },
  { id: 'toutes-maitrisees', emoji: '👑', name: 'Carnet complet', cond: (s) => s.total > 0 && s.mastered === s.total },
  { id: 'serie-3', emoji: '🔥', name: '3 jours de suite', cond: (s) => s.streak >= 3 },
  { id: 'serie-7', emoji: '🔥🔥', name: '7 jours de suite', cond: (s) => s.streak >= 7 },
  { id: 'serie-30', emoji: '🔥🔥🔥', name: '30 jours de suite', cond: (s) => s.streak >= 30 },
  { id: 'toutes-categories', emoji: '🗂️', name: 'Toutes catégories touchées', cond: (s) => s.totalCategories > 0 && s.categoriesTouched === s.totalCategories },
  { id: 'cent-revisions', emoji: '💯', name: '100 révisions', cond: (s) => s.totalRevisions >= 100 },
  { id: 'cinq-cent-revisions', emoji: '⭐', name: '500 révisions', cond: (s) => s.totalRevisions >= 500 },
];

function unlockedBadgeIds(stats) {
  return new Set(BADGES.filter((b) => b.cond(stats)).map((b) => b.id));
}

/* ------------------------------------------------------------------ */
/* Rendering — Dashboard                                                */
/* ------------------------------------------------------------------ */

function setRing(circleEl, valueEl, pct) {
  const r = circleEl.r.baseVal.value;
  const circumference = 2 * Math.PI * r;
  circleEl.style.strokeDasharray = `${circumference}`;
  const offset = circumference * (1 - pct / 100);
  requestAnimationFrame(() => {
    circleEl.style.strokeDashoffset = `${offset}`;
  });
  if (valueEl) valueEl.textContent = `${pct}%`;
}

function renderHero(stats) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bonjour.' : hour < 18 ? 'Bon après-midi.' : 'Bonsoir.';
  document.getElementById('hero-greeting').textContent = greeting;

  let sub;
  if (stats.streak > 0) {
    sub = `Série en cours : ${stats.streak} jour${stats.streak > 1 ? 's' : ''}. ${stats.untouched} mots n'ont encore jamais été vus.`;
  } else if (stats.started === 0) {
    sub = `${stats.total} mots t'attendent dans le carnet. Prêt pour la première série ?`;
  } else {
    sub = `Aucune série en cours — une petite séance aujourd'hui pour repartir ?`;
  }
  document.getElementById('hero-sub').textContent = sub;
}

function renderStatGrid(stats) {
  document.getElementById('stat-total').textContent = stats.total;
  document.getElementById('stat-mastered').textContent = stats.mastered;
  document.getElementById('stat-progress').textContent = stats.inProgress;
  document.getElementById('stat-new').textContent = stats.untouched;
}

function renderHeatmap(stats) {
  const el = document.getElementById('heatmap');
  el.innerHTML = '';
  const weeks = 10;
  const totalDays = weeks * 7;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const start = new Date(today);
  start.setDate(start.getDate() - (totalDays - 1));
  // aligner sur un lundi
  const offset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - offset);

  const cursor = new Date(start);
  while (cursor <= today) {
    const key = dateKey(cursor);
    const cell = document.createElement('div');
    cell.className = 'cell';
    if (cursor > today) {
      cell.style.visibility = 'hidden';
    } else {
      const level = stats.days.has(key) ? 3 : 0;
      cell.classList.add(`lvl${level}`);
      cell.title = `${key}${stats.days.has(key) ? ' — révisé' : ''}`;
    }
    el.appendChild(cell);
    cursor.setDate(cursor.getDate() + 1);
  }
}

function renderBadges(stats, containerId = 'badges-grid', captionId = 'badges-caption') {
  const unlocked = unlockedBadgeIds(stats);
  const grid = document.getElementById(containerId);
  grid.innerHTML = '';
  for (const b of BADGES) {
    const on = unlocked.has(b.id);
    const div = document.createElement('div');
    div.className = `badge ${on ? '' : 'is-locked'}`;
    div.innerHTML = `<span class="badge-emoji">${b.emoji}</span><span class="badge-name">${b.name}</span>`;
    grid.appendChild(div);
  }
  const caption = document.getElementById(captionId);
  if (caption) caption.textContent = `${unlocked.size} / ${BADGES.length} débloquées`;
  return unlocked;
}

function renderCategoryBars() {
  const wrap = document.getElementById('category-bars');
  wrap.innerHTML = '';
  for (const cat of state.categories) {
    const row = document.createElement('div');
    row.className = 'category-row';
    row.innerHTML = `
      <span class="category-name">${cat.label}</span>
      <span class="category-track"><span class="category-fill" style="width:${cat.pct}%"></span></span>
      <span class="category-pct">${cat.pct}%</span>
    `;
    row.addEventListener('click', () => {
      state.selectedCats = new Set([cat.slug]);
      switchView('categories');
      renderCategoriesView();
    });
    wrap.appendChild(row);
  }
}

function renderDashboard() {
  const stats = computeStats(state.words);
  renderHero(stats);
  renderStatGrid(stats);
  setRing(document.getElementById('ring-mastery'), document.getElementById('ring-mastery-value'), stats.masteryPct);
  renderHeatmap(stats);
  renderBadges(stats);
  renderCategoryBars();
  renderNewWordsPanel();
  document.getElementById('streak-count').textContent = stats.streak;
}

function renderNewWordsPanel() {
  const batches = allBatches();
  const [latest, ...older] = batches;

  const panel = document.getElementById('new-words-panel');
  const chip = document.getElementById('chip-new');
  panel.hidden = !latest;
  chip.hidden = !latest;
  if (latest) {
    document.getElementById('new-words-caption').textContent = `${latest.words.length} mot${latest.words.length > 1 ? 's' : ''}`;
  }

  const historyWrap = document.getElementById('batch-history');
  const historyList = document.getElementById('batch-history-list');
  historyWrap.hidden = older.length === 0;
  historyList.innerHTML = '';
  for (const batch of older) {
    const row = document.createElement('button');
    row.className = 'batch-row';
    row.innerHTML = `
      <span class="batch-row-date">${formatBatchDate(batch.key)}</span>
      <span class="batch-row-count">${batch.words.length} mot${batch.words.length > 1 ? 's' : ''} →</span>
    `;
    row.addEventListener('click', () => startSession(shuffle(batch.words), `Lot du ${formatBatchDate(batch.key)}`));
    historyList.appendChild(row);
  }
}

/* ------------------------------------------------------------------ */
/* Rendering — Categories / setup view                                  */
/* ------------------------------------------------------------------ */

function renderCategoriesView() {
  const grid = document.getElementById('category-chips');
  grid.innerHTML = '';
  for (const cat of state.categories) {
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.dataset.cat = cat.slug;
    chip.textContent = `${cat.label} (${cat.words.length})`;
    if (state.selectedCats.has(cat.slug)) chip.classList.add('is-selected');
    chip.addEventListener('click', () => toggleCategoryChip(cat.slug));
    grid.appendChild(chip);
  }
  syncSpecialChips();
}

function syncSpecialChips() {
  document.getElementById('chip-all').classList.toggle('is-selected', state.selectedCats.has('__all__'));
  document.getElementById('chip-priority').classList.toggle('is-selected', state.selectedCats.has('__priority__'));
  document.getElementById('chip-new').classList.toggle('is-selected', state.selectedCats.has('__new__'));
}

function toggleCategoryChip(slug) {
  state.selectedCats.delete('__all__');
  state.selectedCats.delete('__priority__');
  state.selectedCats.delete('__new__');
  if (state.selectedCats.has(slug)) {
    state.selectedCats.delete(slug);
  } else {
    state.selectedCats.add(slug);
  }
  if (state.selectedCats.size === 0) state.selectedCats.add('__all__');
  renderCategoriesView();
}

function selectSpecial(mode) {
  state.selectedCats = new Set([mode]);
  renderCategoriesView();
}

// Tous les lots d'ajout, du plus récent au plus ancien : les mots ajoutés
// le même jour civil forment un lot. Rien n'est jamais perdu — "Mots du
// jour" met le jour le plus récent en avant, les jours précédents restent
// accessibles dans l'historique.
function dayKey(iso) {
  return iso.slice(0, 10);
}

function allBatches() {
  const map = new Map();
  for (const w of state.words) {
    if (!w.date_ajout) continue;
    const key = dayKey(w.date_ajout);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(w);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([key, words]) => ({ key, words }));
}

function latestBatchKey() {
  const batches = allBatches();
  return batches.length ? batches[0].key : null;
}

function latestBatchWords() {
  const batches = allBatches();
  return batches.length ? batches[0].words : [];
}

function formatBatchDate(dayIso) {
  const d = new Date(`${dayIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dayIso;
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function wordsForSelection() {
  if (state.selectedCats.has('__all__')) return state.words;
  if (state.selectedCats.has('__new__')) return latestBatchWords();
  if ([...state.selectedCats].some((s) => s.startsWith('__batch__:'))) {
    const key = [...state.selectedCats].find((s) => s.startsWith('__batch__:')).slice('__batch__:'.length);
    return state.words.filter((w) => w.date_ajout && dayKey(w.date_ajout) === key);
  }
  if (state.selectedCats.has('__priority__')) {
    return [...state.words]
      .sort((a, b) => {
        const av = a.fois_revu || 0, bv = b.fois_revu || 0;
        if (av !== bv) return av - bv;
        const ad = a.derniere_revision ? new Date(a.derniere_revision).getTime() : 0;
        const bd = b.derniere_revision ? new Date(b.derniere_revision).getTime() : 0;
        return ad - bd;
      })
      .slice(0, 60);
  }
  return state.words.filter((w) => state.selectedCats.has(w.categorie));
}

function selectionLabel() {
  if (state.selectedCats.has('__all__')) return 'Tout le carnet';
  if (state.selectedCats.has('__priority__')) return 'À réviser en priorité';
  if (state.selectedCats.has('__new__')) return 'Mots du jour';
  const batch = [...state.selectedCats].find((s) => s.startsWith('__batch__:'));
  if (batch) return `Lot du ${formatBatchDate(batch.slice('__batch__:'.length))}`;
  return [...state.selectedCats].map(prettyCategory).join(', ') || 'Sélection';
}

/* ------------------------------------------------------------------ */
/* Notes de séance                                                      */
/* ------------------------------------------------------------------ */

async function saveSessionNote() {
  const input = document.getElementById('results-note-input');
  const note = input.value.trim();
  if (!note) {
    showToast('Écris un commentaire avant d\'enregistrer.');
    return;
  }
  const stats = state.lastSessionStats || {};
  const { error } = await supabaseClient.from('session_notes').insert({
    note,
    score_pct: stats.pct,
    total: stats.total,
    correct: stats.correct,
    categories: stats.categories,
    missed_word_ids: stats.missedWordIds || [],
    word_ids: stats.wordIds || [],
  });
  if (error) {
    showToast("Impossible d'enregistrer la note — réessaie.");
    console.error(error);
    return;
  }
  input.value = '';
  showToast('Note enregistrée.');
  state.sessionNotes = await loadSessionNotes();
  renderSessionNotes();
}

async function loadSessionNotes() {
  const { data, error } = await supabaseClient
    .from('session_notes')
    .select('id, created_at, note, score_pct, total, correct, categories, missed_word_ids, word_ids')
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) {
    // Table pas encore créée côté Supabase, ou réseau indisponible : on
    // masque simplement le panneau plutôt que de casser le dashboard.
    console.error(error);
    return [];
  }
  return data;
}

function renderSessionNotes() {
  const panel = document.getElementById('session-notes-panel');
  const list = document.getElementById('session-notes-list');
  const notes = state.sessionNotes || [];
  panel.hidden = notes.length === 0;
  list.innerHTML = '';
  for (const n of notes) {
    const row = document.createElement('div');
    row.className = 'session-note-row';
    const date = new Date(n.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    const missedIds = n.missed_word_ids || [];
    const allIds = n.word_ids || [];
    const replayIds = missedIds.length ? missedIds : allIds;
    const replayCount = replayIds.filter((id) => state.words.some((w) => w.id === id)).length;

    row.innerHTML = `
      <div class="session-note-meta">
        <span>${date}${n.categories ? ' · ' + n.categories : ''}</span>
        ${n.score_pct != null ? `<span class="session-note-score">${n.score_pct}%</span>` : ''}
      </div>
      <p class="session-note-text">${n.note}</p>
      ${replayCount ? `<button class="session-note-replay" data-note-id="${n.id}">🔁 Revoir ${missedIds.length ? 'les mots ratés' : 'ces mots'} (${replayCount})</button>` : ''}
    `;
    list.appendChild(row);
  }

  list.querySelectorAll('.session-note-replay').forEach((btn) => {
    btn.addEventListener('click', () => {
      const note = notes.find((n) => n.id === btn.dataset.noteId);
      if (!note) return;
      const missedIds = note.missed_word_ids || [];
      const allIds = note.word_ids || [];
      const replayIds = missedIds.length ? missedIds : allIds;
      const words = replayIds.map((id) => state.words.find((w) => w.id === id)).filter(Boolean);
      if (words.length === 0) {
        showToast('Ces mots ne sont plus disponibles.');
        return;
      }
      startSession(shuffle(words), `Reprise de la note du ${new Date(note.created_at).toLocaleDateString('fr-FR')}`);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Rendering — Règles view                                              */
/* ------------------------------------------------------------------ */

function regleCategories() {
  return [...new Set(state.regles.map((r) => r.categorie))].sort((a, b) => a.localeCompare(b, 'fr'));
}

function renderReglesFilters() {
  const wrap = document.getElementById('regles-filters');
  wrap.innerHTML = '';

  const allChip = document.createElement('button');
  allChip.className = 'chip chip-all';
  allChip.textContent = 'Toutes les règles';
  allChip.classList.toggle('is-selected', state.selectedRegleCat === '__all__');
  allChip.addEventListener('click', () => { state.selectedRegleCat = '__all__'; renderReglesView(); });
  wrap.appendChild(allChip);

  for (const cat of regleCategories()) {
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.textContent = prettyCategory(cat);
    chip.classList.toggle('is-selected', state.selectedRegleCat === cat);
    chip.addEventListener('click', () => { state.selectedRegleCat = cat; renderReglesView(); });
    wrap.appendChild(chip);
  }
}

function renderReglesView() {
  renderReglesFilters();
  const list = document.getElementById('regles-list');
  list.innerHTML = '';

  if (state.regles.length === 0) {
    list.innerHTML = '<p class="hero-sub">Aucune règle enregistrée pour le moment.</p>';
    return;
  }

  const filtered = state.selectedRegleCat === '__all__'
    ? state.regles
    : state.regles.filter((r) => r.categorie === state.selectedRegleCat);

  for (const r of filtered) {
    const card = document.createElement('div');
    card.className = 'regle-card';
    card.innerHTML = `
      <span class="regle-tag">${prettyCategory(r.categorie)}</span>
      <h3 class="regle-title">${r.regle}</h3>
      <p class="regle-explication">${r.explication}</p>
      ${r.exemple ? `<p class="regle-exemple">${r.exemple}</p>` : ''}
    `;
    list.appendChild(card);
  }

  const randomBtn = document.getElementById('regles-random-start');
  randomBtn.disabled = filtered.length === 0;
}

/* ------------------------------------------------------------------ */
/* Règles — mode révision aléatoire                                     */
/* ------------------------------------------------------------------ */

function startReglesQuiz() {
  const pool = state.selectedRegleCat === '__all__'
    ? state.regles
    : state.regles.filter((r) => r.categorie === state.selectedRegleCat);
  if (pool.length === 0) {
    showToast('Aucune règle dans cette sélection.');
    return;
  }
  state.reglesQuiz = { queue: shuffle(pool), index: 0 };
  switchView('regles-quiz');
  renderRegleQuizCard();
}

function renderRegleQuizCard() {
  const { queue, index } = state.reglesQuiz;
  const r = queue[index];
  const flashcard = document.getElementById('regle-flashcard');

  flashcard.style.transition = 'none';
  flashcard.classList.remove('is-flipped');
  void flashcard.offsetWidth; // force reflow

  document.getElementById('regle-card-category').textContent = prettyCategory(r.categorie);
  document.getElementById('regle-card-front-text').textContent = r.regle;
  document.getElementById('regle-card-back-text').textContent = r.explication;
  document.getElementById('regle-card-back-example').textContent = r.exemple || '';

  document.getElementById('regles-quiz-count').textContent = `${index + 1} / ${queue.length}`;
  document.getElementById('regles-quiz-progress-fill').style.width = `${(index / queue.length) * 100}%`;

  document.getElementById('regle-btn-prev').disabled = index === 0;
  const nextBtn = document.getElementById('regle-btn-next');
  nextBtn.innerHTML = index + 1 >= queue.length
    ? 'Terminer <span class="know-icon">✓</span>'
    : 'Suivante <span class="know-icon">→</span>';

  requestAnimationFrame(() => {
    flashcard.style.transition = '';
  });
}

function flipRegleCard() {
  document.getElementById('regle-flashcard').classList.toggle('is-flipped');
}

function regleQuizPrev() {
  if (state.reglesQuiz.index === 0) return;
  state.reglesQuiz.index -= 1;
  renderRegleQuizCard();
}

function regleQuizNext() {
  const { queue, index } = state.reglesQuiz;
  if (index + 1 >= queue.length) {
    switchView('regles');
    return;
  }
  state.reglesQuiz.index += 1;
  renderRegleQuizCard();
}

function quitReglesQuiz() {
  state.reglesQuiz = null;
  switchView('regles');
}

/* ------------------------------------------------------------------ */
/* Quiz                                                                 */
/* ------------------------------------------------------------------ */

function startQuiz() {
  const pool = wordsForSelection();
  if (pool.length === 0) {
    showToast('Aucun mot dans cette sélection.');
    return;
  }
  const lengthSel = document.getElementById('session-length').value;
  const n = lengthSel === '0' ? pool.length : Math.min(Number(lengthSel), pool.length);
  startSession(shuffle(pool).slice(0, n), selectionLabel());
}

function startSessionWithMissedWords() {
  if (state.lastMissedWords.length === 0) return;
  startSession(shuffle(state.lastMissedWords), 'Mots ratés (rejoués)');
}

function startSession(queue, label) {
  state.badgesBeforeSession = unlockedBadgeIds(computeStats(state.words));
  state.session = { queue, index: 0, results: [], missedWords: [], label: label || 'Sélection' };

  switchView('quiz');
  renderCurrentCard();
}

function renderCurrentCard() {
  const { queue, index } = state.session;
  const word = queue[index];
  const flashcard = document.getElementById('flashcard');

  // Désactive la transition le temps de repasser en recto et de changer le
  // texte, sinon la traduction déjà mise à jour est visible une fraction de
  // seconde pendant l'animation de "déflip" de l'ancienne carte.
  flashcard.style.transition = 'none';
  flashcard.classList.remove('is-flipped');
  void flashcard.offsetWidth; // force reflow

  document.getElementById('card-category').textContent = prettyCategory(word.categorie);
  document.getElementById('card-front-text').textContent = word.expression;
  document.getElementById('card-back-text').textContent = word.traduction;
  document.getElementById('card-back-example').textContent = word.exemple || '';
  const hintEl = document.getElementById('card-back-hint');
  hintEl.textContent = word.aide || '';
  hintEl.hidden = !word.aide;

  document.getElementById('quiz-count').textContent = `${index + 1} / ${queue.length}`;
  document.getElementById('quiz-progress-fill').style.width = `${(index / queue.length) * 100}%`;

  requestAnimationFrame(() => {
    flashcard.style.transition = '';
  });
}

function flipCard() {
  document.getElementById('flashcard').classList.toggle('is-flipped');
}

async function answerCard(correct) {
  const { queue, index } = state.session;
  const word = queue[index];

  state.session.results.push({ id: word.id, correct });
  if (!correct) state.session.missedWords.push(word);

  // mise à jour optimiste locale + persistance Supabase (comme scripts/marquer-revision.mjs)
  word.fois_revu = (word.fois_revu || 0) + 1;
  word.fois_correct = (word.fois_correct || 0) + (correct ? 1 : 0);
  word.derniere_revision = new Date().toISOString();

  supabaseClient
    .from('vocabulaire')
    .update({
      fois_revu: word.fois_revu,
      fois_correct: word.fois_correct,
      derniere_revision: word.derniere_revision,
    })
    .eq('id', word.id)
    .then(({ error }) => { if (error) console.error(error); });

  if (state.session.index + 1 >= queue.length) {
    finishSession();
  } else {
    state.session.index += 1;
    renderCurrentCard();
  }
}

function quitQuiz() {
  state.session = null;
  switchView('dashboard');
  refreshDashboard();
}

function finishSession() {
  const { results } = state.session;
  const yes = results.filter((r) => r.correct).length;
  const no = results.length - yes;
  const pct = results.length ? Math.round((yes / results.length) * 100) : 0;

  document.getElementById('quiz-progress-fill').style.width = '100%';

  const emoji = pct >= 90 ? '🏆' : pct >= 70 ? '🎉' : pct >= 40 ? '💪' : '🌱';
  const title = pct >= 90 ? 'Sans faute ou presque !' : pct >= 70 ? 'Belle série !' : pct >= 40 ? 'Ça progresse.' : 'On garde le cap.';
  const sub = no === 0
    ? 'Tous les mots connus, direction la suite.'
    : `${no} mot${no > 1 ? 's' : ''} à revoir bientôt — ils reviendront en priorité.`;

  document.getElementById('results-emoji').textContent = emoji;
  document.getElementById('results-title').textContent = title;
  document.getElementById('results-sub').textContent = sub;
  document.getElementById('results-yes').textContent = yes;
  document.getElementById('results-no').textContent = no;
  setRing(document.getElementById('results-ring'), document.getElementById('results-score'), pct);

  state.lastSessionStats = {
    pct,
    total: results.length,
    correct: yes,
    categories: state.session.label,
    missedWordIds: state.session.missedWords.map((w) => w.id),
    wordIds: state.session.queue.map((w) => w.id),
  };
  document.getElementById('results-note-input').value = '';

  state.lastMissedWords = state.session.missedWords.slice();
  const replayBtn = document.getElementById('results-replay-missed');
  replayBtn.hidden = state.lastMissedWords.length === 0;
  replayBtn.textContent = `🔁 Rejouer les ${state.lastMissedWords.length} mot${state.lastMissedWords.length > 1 ? 's' : ''} raté${state.lastMissedWords.length > 1 ? 's' : ''}`;

  const newStats = computeStats(state.words);
  const nowUnlocked = renderBadges(newStats, 'badges-grid', 'badges-caption');
  const freshlyUnlocked = [...nowUnlocked].filter((id) => !state.badgesBeforeSession.has(id));

  const wrap = document.getElementById('results-new-badges');
  wrap.innerHTML = '';
  if (freshlyUnlocked.length) {
    const label = document.createElement('p');
    label.style.cssText = 'width:100%;font-size:12px;color:var(--ink-soft);margin:0 0 4px;';
    label.textContent = 'Nouvelle récompense débloquée';
    wrap.appendChild(label);
    for (const id of freshlyUnlocked) {
      const b = BADGES.find((x) => x.id === id);
      const div = document.createElement('div');
      div.className = 'badge';
      div.innerHTML = `<span class="badge-emoji">${b.emoji}</span><span class="badge-name">${b.name}</span>`;
      wrap.appendChild(div);
    }
  }

  switchView('results');
}

/* ------------------------------------------------------------------ */
/* View switching                                                       */
/* ------------------------------------------------------------------ */

function switchView(name) {
  for (const el of document.querySelectorAll('.view')) el.classList.remove('is-active');
  document.getElementById(`view-${name}`).classList.add('is-active');
  for (const tab of document.querySelectorAll('.tab')) {
    const active = tab.dataset.view === name || (name === 'quiz' && tab.dataset.view === 'categories') || (name === 'results' && tab.dataset.view === 'categories') || (name === 'regles-quiz' && tab.dataset.view === 'regles');
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function refreshDashboard() {
  state.words = await loadWords();
  state.categories = buildCategories(state.words);
  renderDashboard();
}

/* ------------------------------------------------------------------ */
/* Init                                                                  */
/* ------------------------------------------------------------------ */

function bindEvents() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const view = tab.dataset.view;
      switchView(view);
      if (view === 'categories') renderCategoriesView();
      if (view === 'regles') renderReglesView();
    });
  });

  document.getElementById('cta-revise').addEventListener('click', () => {
    switchView('categories');
    renderCategoriesView();
  });

  document.getElementById('cta-new-words').addEventListener('click', () => {
    const words = latestBatchWords();
    if (words.length === 0) return;
    startSession(shuffle(words), 'Mots du jour');
  });

  document.getElementById('cta-random').addEventListener('click', () => {
    if (state.words.length === 0) {
      showToast('Le carnet est vide.');
      return;
    }
    const n = Math.min(20, state.words.length);
    startSession(shuffle(state.words).slice(0, n), 'Révision aléatoire');
  });

  document.getElementById('regles-random-start').addEventListener('click', startReglesQuiz);
  document.getElementById('regle-flashcard').addEventListener('click', flipRegleCard);
  document.getElementById('regle-btn-prev').addEventListener('click', regleQuizPrev);
  document.getElementById('regle-btn-next').addEventListener('click', regleQuizNext);
  document.getElementById('regles-quiz-quit').addEventListener('click', quitReglesQuiz);

  document.getElementById('chip-all').addEventListener('click', () => selectSpecial('__all__'));
  document.getElementById('chip-priority').addEventListener('click', () => selectSpecial('__priority__'));
  document.getElementById('chip-new').addEventListener('click', () => selectSpecial('__new__'));
  document.getElementById('start-quiz').addEventListener('click', startQuiz);

  document.getElementById('flashcard').addEventListener('click', flipCard);
  document.getElementById('btn-know').addEventListener('click', () => answerCard(true));
  document.getElementById('btn-dont-know').addEventListener('click', () => answerCard(false));
  document.getElementById('quiz-quit').addEventListener('click', quitQuiz);

  document.getElementById('results-replay-missed').addEventListener('click', startSessionWithMissedWords);
  document.getElementById('results-note-save').addEventListener('click', saveSessionNote);
  document.getElementById('results-again').addEventListener('click', () => {
    switchView('categories');
    renderCategoriesView();
  });
  document.getElementById('results-dashboard').addEventListener('click', () => {
    switchView('dashboard');
    refreshDashboard();
  });

  document.addEventListener('keydown', (e) => {
    if (document.getElementById('view-quiz').classList.contains('is-active')) {
      if (e.code === 'Space') { e.preventDefault(); flipCard(); }
      if (e.key === 'ArrowRight') answerCard(true);
      if (e.key === 'ArrowLeft') answerCard(false);
    } else if (document.getElementById('view-regles-quiz').classList.contains('is-active')) {
      if (e.code === 'Space') { e.preventDefault(); flipRegleCard(); }
      if (e.key === 'ArrowRight') regleQuizNext();
      if (e.key === 'ArrowLeft') regleQuizPrev();
    }
  });
}

async function init() {
  bindEvents();
  await refreshDashboard();
  state.regles = await loadRegles();
  state.sessionNotes = await loadSessionNotes();
  renderSessionNotes();
}

init();
