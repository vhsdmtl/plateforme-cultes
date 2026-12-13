// Mode démo : mêmes fonctions que store-supabase.js, données dans le navigateur.
// Sert à essayer la plateforme avant de brancher Supabase. Les règles d'accès
// principales sont reproduites pour que la démo se comporte comme la vraie.
import { TYPES, GABARITS, DEPARTEMENTS } from './donnees-demo.js';
import { clotureParDefaut, isoDate, versHeure, hm, uuid, equipesDuMois } from './util.js';

const CLE = 'hesed-demo-v4';
const VEDETTE = ['Dirigeants', 'Traduction – Interprétariat', 'Portiers', 'Sainte Cène', 'Accueil', 'Gestion du culte', "Les Lévites d'Honneur", 'Hesed Choir', 'La Tente de David', 'DSP', 'Communication', 'Sonorisation', 'DTIC', 'Protocoles', 'Sécurité', 'Loge Pastorale', 'Catering et soins pastoraux', "Médecine d'Honneur", 'Logistique', 'Tribus', 'Amis des Nouveaux', "Amis de l'Assemblée", "Enfance d'Honneur"];
const DEPS = DEPARTEMENTS.map((d, k) => ({ id: 'dep-' + k, ...d, visibilite: VEDETTE.includes(d.nom) ? 'vedette' : 'masque' }));
const CLE_VIS = 'hesed-demo-visibilite';
try { Object.entries(JSON.parse(localStorage.getItem(CLE_VIS) || '{}')).forEach(([id, v]) => { const d = DEPS.find(x => x.id === id); if (d) d.visibilite = v; }); } catch { /* rien */ }
const depId = nom => DEPS.find(d => d.nom === nom).id;
const code12 = () => Math.random().toString(16).slice(2, 8) + Math.random().toString(16).slice(2, 8);
const canal = 'BroadcastChannel' in window ? new BroadcastChannel(CLE) : null;
const ecouteurs = new Set();      // changements de données (temps réel)
const ecouteursRole = new Set();  // changement de rôle (équivaut à une connexion)
canal?.addEventListener('message', () => ecouteurs.forEach(f => f()));

const ROLES_DEMO = {
  public: null,
  admin: { id: 'u-admin', nom: 'Ministère du culte', email: 'admin@demo', role: 'admin' },
  gestion: { id: 'u-gestion', nom: 'Gestion du culte', email: 'gestion@demo', role: 'gestion' },
  communication: { id: 'u-com', nom: 'Communication', email: 'com@demo', role: 'communication' },
  lecteur: { id: 'u-lecteur', nom: 'Dirigeant du jour', email: 'dirigeant@demo', role: 'lecteur' },
  chef: { id: 'u-chef', nom: 'Chef des portiers', email: 'portiers@demo', role: 'chef_departement' },
};

function charger() {
  try { const d = JSON.parse(localStorage.getItem(CLE)); if (d?.cultes) return d; } catch { /* vide */ }
  const d = graines();
  try { localStorage.setItem(CLE, JSON.stringify(d)); } catch { /* stockage indisponible */ }
  return d;
}
function sauver(db) {
  try { localStorage.setItem(CLE, JSON.stringify(db)); } catch { /* stockage indisponible */ }
  canal?.postMessage('maj');
  ecouteurs.forEach(f => f());
}

function copieGabarit(db, culte, type) {
  db.timing = db.timing.filter(i => i.culte_id !== culte.id);
  GABARITS.filter(g => g.type_code === type).sort((a, b) => a.ordre - b.ordre).forEach(g => {
    db.timing.push({
      id: uuid(), culte_id: culte.id, ordre: g.ordre,
      heure_prevue: versHeure(hm(culte.heure_debut) + g.decalage_min), duree_min: g.duree_min,
      moment: g.moment, intervenant: g.intervenant, notes: null, est_annonces: g.est_annonces, facultatif: g.facultatif,
      debut_reel: null, fin_reel: null,
    });
  });
}

const CHAMPS_DEROULE = ['ordre', 'heure_prevue', 'duree_min', 'moment', 'intervenant'];
function invalider(db, culteId) {
  const c = db.cultes.find(x => x.id === culteId);
  if (c) Object.assign(c, { valide_gestion_nom: null, valide_gestion_le: null, valide_ministre_nom: null, valide_ministre_le: null });
}

function nouvelleAffectation(culteId, sv, extra = {}) {
  return { id: uuid(), culte_id: culteId, serviteur_id: sv.id, departement_id: sv.departement_id, nom: sv.nom, poste: null, type: 'service',
    priere_le: null, priere_mode: null, priere_par: null, poste_le: null, poste_mode: null, poste_par: null,
    a_confirmer: false, absence: null, note: null, cree_le: new Date().toISOString(), ...extra };
}

function rotationInterne(db, culteId, dep = null) {
  const c = db.cultes.find(x => x.id === culteId); let n = 0;
  (db.rotations ?? []).filter(r => r.actif && (!dep || r.departement_id === dep)).forEach(r => {
    const eqs = equipesDuMois(r, c.date_culte);
    db.serviteurs.filter(s => s.departement_id === r.departement_id && s.actif && eqs.includes(s.equipe)).forEach(s => {
      if (db.affectations.some(a => a.culte_id === culteId && a.serviteur_id === s.id)) return;
      db.affectations.push(nouvelleAffectation(culteId, s)); n++;
    });
  });
  return n;
}

function nouveauCulte(db, c) {
  const culte = {
    id: uuid(), jeton_pointage: code12() + code12().slice(0, 4), titre: null, heure_fin: null, theme: null, orateur: null, dirigeant: null, reference_biblique: null, statut: 'prevu',
    valide_gestion_nom: null, valide_gestion_le: null, valide_ministre_nom: null, valide_ministre_le: null,
    direct_item_id: null, cloture_manuelle: false, cree_le: new Date().toISOString(), ...c,
  };
  if (!culte.cloture_manuelle || !culte.annonces_cloture) culte.annonces_cloture = clotureParDefaut(culte.date_culte);
  db.cultes.push(culte);
  copieGabarit(db, culte, culte.type_code);
  rotationInterne(db, culte.id);
  return culte;
}

function graines() {
  const db = { cultes: [], timing: [], annonces: [], profils: Object.values(ROLES_DEMO).filter(Boolean), chefs: [], serviteurs: [], affectations: [], rotations: [] };
  const auj = new Date(); auj.setHours(0, 0, 0, 0);
  const dim = new Date(auj); dim.setDate(auj.getDate() + ((7 - auj.getDay()) % 7 || 7)); // prochain dimanche
  const d = n => { const x = new Date(dim); x.setDate(dim.getDate() + n); return isoDate(x); };
  const c1 = nouveauCulte(db, { type_code: 'dim1', date_culte: d(0), heure_debut: '07:30:00', heure_fin: '09:00:00', theme: 'Vases d’honneur pour sa gloire', orateur: 'Pasteur résident', dirigeant: 'Frère Daniel', reference_biblique: '2 Timothée 2 : 20-21' });
  nouveauCulte(db, { type_code: 'dim2', date_culte: d(0), heure_debut: '10:00:00', heure_fin: '12:00:00', theme: 'Vases d’honneur pour sa gloire', orateur: 'Pasteur résident', dirigeant: 'Sœur Esther', reference_biblique: '2 Timothée 2 : 20-21' });
  nouveauCulte(db, { type_code: 'mercredi', date_culte: d(3), heure_debut: '19:30:00', heure_fin: '21:00:00' });
  nouveauCulte(db, { type_code: 'dim1', date_culte: d(7), heure_debut: '07:30:00', heure_fin: '09:00:00' });
  nouveauCulte(db, { type_code: 'dim2', date_culte: d(7), heure_debut: '10:00:00', heure_fin: '12:00:00' });
  const noel = nouveauCulte(db, { type_code: 'special', titre: 'Veillée de Noël', date_culte: d(11), heure_debut: '18:00:00', heure_fin: '20:00:00' });
  copieGabarit(db, noel, 'mercredi');
  const a = (titre, texte, departement, nom, support, statut = 'soumise', lue_par = 'dirigeant') => db.annonces.push({
    id: uuid(), culte_id: c1.id, titre, texte, departement, demandeur_nom: nom, demandeur_contact: '514-555-0100',
    support, support_description: support !== 'aucun' ? 'Affiche + vidéo de 30 s' : null, statut,
    commentaire_gestion: null, hors_delai: false, ordre: null, lue_par, depose_le: new Date(Date.now() - 864e5 * 2).toISOString(),
  });
  db.chefs.push({ profil_id: 'u-chef', departement_id: depId('Portiers') });
  const equipes = {
    'Portiers': [['Jean Tanoh', 'Porte A'], ['Paul Kouamé', 'Porte B'], ['Ruth Aka', 'Allée centrale'], ['Samuel Yao', 'Balcon'], ['Grâce Ndri', null], ['Daniel Koffi', null]],
    'Accueil': [['Esther Bamba', 'Point d’accueil'], ['Miriam Diallo', 'Point d’accueil'], ['Joël Assi', 'Entrée'], ['Naomi Brou', null]],
    'Sonorisation': [['Marc Séka', 'Console'], ['David Ouattara', 'Retours'], ['Élie Konan', null]],
    'Les Lévites d’Honneur': [['Sarah N’Guessan', 'Chant'], ['Lydie Gnagne', 'Chant'], ['Josué Adou', 'Clavier'], ['Caleb Zadi', 'Batterie']],
  };
  Object.entries(equipes).forEach(([dep, l]) => l.forEach(([nom, poste], k) => {
    const sv = { id: uuid(), departement_id: depId(dep.replace('’', "'")), nom, telephone: '514-555-01' + String(k).padStart(2, '0'), actif: true, code: code12(), cree_le: new Date().toISOString() };
    db.serviteurs.push(sv);
    if (poste !== null || k < 5) db.affectations.push(nouvelleAffectation(c1.id, sv, { poste, type: poste ? 'service' : 'reserve' }));
  }));
  const premier = new Date(); const moisDep = `${premier.getFullYear()}-${String(premier.getMonth() + 1).padStart(2, '0')}-01`;
  db.rotations.push({ departement_id: depId('Tribus'), equipes: ['Ruben', 'Siméon', 'Lévi', 'Juda', 'Dan', 'Nephtali', 'Gad', 'Aser', 'Issacar', 'Zabulon', 'Joseph', 'Benjamin'], par_mois: 2, mois_depart: moisDep, actif: true, choix: { [moisDep.slice(0, 7)]: ['Ruben', 'Siméon'] } });
  const tribus = { Ruben: ['Abel Kra', 'Bintou Koné', 'Cédric Aké'], 'Siméon': ['Diane Yapi', 'Éric Gnahoré', 'Fanta Soro'], 'Lévi': ['Gilles Tapé', 'Hélène Dje'], Juda: ['Irène Boni', 'Kevin Amani'] };
  Object.entries(tribus).forEach(([eq, noms]) => noms.forEach(nom => db.serviteurs.push({ id: uuid(), departement_id: depId('Tribus'), nom, telephone: null, actif: true, equipe: eq, code: code12(), cree_le: new Date().toISOString() })));
  db.cultes.forEach(c => rotationInterne(db, c.id));
  a('Retraite des jeunes', 'La retraite Eden aura lieu du 27 au 29 décembre. Inscriptions auprès des responsables Eden jusqu’au 20 décembre.', 'Eden 1', 'Marie K.', 'attendu');
  a('Classe de baptême', 'Prochaine session de la classe de baptême le samedi 9 janvier à 10h, salle 2.', 'Classe de Baptême', 'Paul A.', 'aucun', 'validee');
  a('Lancement des cultes Bloom', 'Les cultes Bloom commencent en janvier.', 'BLOOM', 'Ministère de la famille', 'aucun', 'validee', 'pasteur');
  a('Collecte de manteaux', 'Le ministère de l’assistance recueille des manteaux d’hiver pour les familles accompagnées.', 'Cœur d’Honneur', 'Esther B.', 'recu');
  return db;
}

// Fenêtre de pointage : 2h30 avant le début jusqu'à 1h après la fin.
// En démo, le prochain culte est toujours ouvert, pour pouvoir essayer.
function pointageOuvert(db, c) {
  if (c.statut === 'annule') return false;
  const debut = new Date(c.date_culte + 'T' + c.heure_debut);
  const fin = new Date(c.date_culte + 'T' + (c.heure_fin ?? c.heure_debut));
  if (!c.heure_fin) fin.setHours(fin.getHours() + 3);
  const now = Date.now();
  if (now >= debut - 150 * 6e4 && now <= +fin + 60 * 6e4) return true;
  const prochain = db.cultes.filter(x => x.statut !== 'annule' && new Date(x.date_culte + 'T' + x.heure_debut) >= now - 3 * 3600e3)
    .sort((a, b) => (a.date_culte + a.heure_debut).localeCompare(b.date_culte + b.heure_debut))[0];
  return prochain?.id === c.id;
}
function culteDuMoment(db) {
  return db.cultes.filter(c => pointageOuvert(db, c)).sort((a, b) => (a.date_culte + a.heure_debut).localeCompare(b.date_culte + b.heure_debut))[0] ?? null;
}

export function creerStore() {
  let db = charger();
  const role = () => sessionStorage.getItem('hesed-demo-role') ?? 'gestion';
  const moi = () => ROLES_DEMO[role()] ?? null;
  const r = () => moi()?.role;
  const equipe = () => ['admin', 'gestion'].includes(r());
  const voitAnnonces = () => ['admin', 'gestion', 'communication'].includes(r());
  const refuse = () => { throw new Error('Action refusée pour ce rôle (démo).'); };
  const exige = ok => { if (!ok) refuse(); };
  const maj = fn => { db = charger(); fn(db); sauver(db); };
  const clone = x => JSON.parse(JSON.stringify(x));

  return {
    demo: true,
    rolesDemo: Object.keys(ROLES_DEMO),
    roleDemo: role,
    choisirRole(r) { sessionStorage.setItem('hesed-demo-role', r); ecouteursRole.forEach(f => f()); },
    reinitialiserDemo() { localStorage.removeItem(CLE); db = charger(); sauver(db); },

    async session() { return moi() ? { user: { id: moi().id, email: moi().email } } : null; },
    onAuth(cb) { ecouteursRole.add(cb); },
    async connexion() { this.choisirRole('gestion'); },
    async inscription() { this.choisirRole('gestion'); },
    async deconnexion() { this.choisirRole('public'); },
    async monProfil() { return moi() ? clone(moi()) : null; },
    async profils() { exige(equipe()); return clone(charger().profils); },
    async majProfil(id, patch) { exige(r() === 'admin'); maj(d => Object.assign(d.profils.find(p => p.id === id), patch)); },
    async supprimerProfil(id) { exige(r() === 'admin'); maj(d => { d.profils = d.profils.filter(p => p.id !== id); }); },

    async types() { return clone(TYPES); },
    async departements() { return clone(DEPS); },
    async majDepartement(id, patch) {
      exige(r() === 'admin'); Object.assign(DEPS.find(d => d.id === id), patch);
      try { localStorage.setItem(CLE_VIS, JSON.stringify(Object.fromEntries(DEPS.map(d => [d.id, d.visibilite])))); } catch { /* rien */ }
    },

    async cultesOuverts() {
      const now = Date.now();
      return charger().cultes.filter(c => c.statut !== 'annule' && now <= Date.parse(c.annonces_cloture))
        .sort((a, b) => (a.date_culte + a.heure_debut).localeCompare(b.date_culte + b.heure_debut))
        .map(c => ({ id: c.id, libelle: c.titre || TYPES.find(t => t.code === c.type_code).libelle, date_culte: c.date_culte, heure_debut: c.heure_debut, annonces_cloture: c.annonces_cloture, type_code: c.type_code }));
    },
    async prochainsCultes() {
      const auj = isoDate(new Date());
      return charger().cultes.filter(c => c.statut !== 'annule' && c.date_culte >= auj)
        .sort((a, b) => (a.date_culte + a.heure_debut).localeCompare(b.date_culte + b.heure_debut)).slice(0, 6)
        .map(c => ({ id: c.id, libelle: c.titre || TYPES.find(t => t.code === c.type_code).libelle, date_culte: c.date_culte, heure_debut: c.heure_debut, annonces_cloture: c.annonces_cloture }));
    },
    async deposerAnnonces(lignes) {
      maj(d => lignes.forEach(l => {
        const c = d.cultes.find(x => x.id === l.culte_id);
        const apres = Date.now() > Date.parse(c.annonces_cloture);
        if (apres && !equipe()) refuse();
        d.annonces.push({
          id: uuid(), support_description: null, commentaire_gestion: null, ordre: null, ...l,
          statut: equipe() ? (l.statut ?? 'soumise') : 'soumise', lue_par: equipe() ? (l.lue_par ?? 'dirigeant') : 'dirigeant', hors_delai: apres, depose_le: new Date().toISOString(),
        });
      }));
    },

    async cultes(depuis) {
      exige(r()); return clone(charger().cultes.filter(c => c.date_culte >= depuis)
        .sort((a, b) => (a.date_culte + a.heure_debut).localeCompare(b.date_culte + b.heure_debut)));
    },
    async cultesPasses(avant, n = 10) {
      exige(r()); return clone(charger().cultes.filter(c => c.date_culte < avant)
        .sort((a, b) => b.date_culte.localeCompare(a.date_culte)).slice(0, n));
    },
    async culte(id) { exige(r()); return clone(charger().cultes.find(c => c.id === id) ?? null); },
    async creerCulte(c) { exige(equipe()); let out; maj(d => { out = nouveauCulte(d, c); }); return clone(out); },
    async majCulte(id, patch) {
      exige(equipe());
      maj(d => {
        const c = d.cultes.find(x => x.id === id); Object.assign(c, patch);
        if (!c.cloture_manuelle) c.annonces_cloture = clotureParDefaut(c.date_culte);
      });
    },
    async supprimerCulte(id) {
      exige(equipe());
      maj(d => { d.cultes = d.cultes.filter(c => c.id !== id); d.timing = d.timing.filter(i => i.culte_id !== id); d.annonces = d.annonces.filter(a => a.culte_id !== id); });
    },
    async copierTiming(id, type) { exige(equipe()); maj(d => { copieGabarit(d, d.cultes.find(c => c.id === id), type); invalider(d, id); }); },
    async validerConducteur(id, qui, valider = true) {
      exige(qui === 'gestion' ? equipe() : r() === 'admin');
      const nom = moi().nom; const quand = valider ? new Date().toISOString() : null;
      maj(d => Object.assign(d.cultes.find(c => c.id === id), qui === 'gestion'
        ? { valide_gestion_nom: valider ? nom : null, valide_gestion_le: quand }
        : { valide_ministre_nom: valider ? nom : null, valide_ministre_le: quand }));
    },

    async timing(culteId) { exige(r()); return clone(charger().timing.filter(i => i.culte_id === culteId).sort((a, b) => a.ordre - b.ordre)); },
    async ajouterItem(item) { exige(equipe()); const it = { id: uuid(), notes: null, intervenant: null, est_annonces: false, facultatif: false, debut_reel: null, fin_reel: null, ...item }; maj(d => { d.timing.push(it); invalider(d, it.culte_id); }); return clone(it); },
    async majItem(id, patch) { exige(equipe()); maj(d => { const i = d.timing.find(x => x.id === id); if (CHAMPS_DEROULE.some(k => k in patch && patch[k] !== i[k])) invalider(d, i.culte_id); Object.assign(i, patch); }); },
    async majItems(items) { exige(equipe()); maj(d => items.forEach(p => { const i = d.timing.find(x => x.id === p.id); if (CHAMPS_DEROULE.some(k => k in p && p[k] !== i[k])) invalider(d, i.culte_id); Object.assign(i, p); })); },
    async supprimerItem(id) { exige(equipe()); maj(d => { const i = d.timing.find(x => x.id === id); d.timing = d.timing.filter(x => x.id !== id); if (i) invalider(d, i.culte_id); }); },

    async annonces(culteId) {
      const toutes = charger().annonces.filter(a => a.culte_id === culteId);
      if (voitAnnonces()) return clone(toutes);
      return r() ? clone(toutes.filter(a => a.statut === 'validee')) : [];
    },
    async resumeAnnonces(ids) {
      if (!voitAnnonces()) return [];
      return charger().annonces.filter(a => ids.includes(a.culte_id)).map(a => ({ culte_id: a.culte_id, statut: a.statut, support: a.support }));
    },
    async ajouterAnnonce(a) { exige(equipe()); return this.deposerAnnonces([a]); },
    async majAnnonce(id, patch) {
      exige(equipe());
      maj(d => {
        const a = d.annonces.find(x => x.id === id); Object.assign(a, patch);
        // même règle que la base : la validation, le texte et le support valent pour toute la semaine
        const commun = Object.fromEntries(Object.entries(patch).filter(([k]) => ['titre', 'texte', 'statut', 'support', 'support_description', 'commentaire_gestion'].includes(k)));
        if (a.groupe && Object.keys(commun).length) d.annonces.filter(x => x.groupe === a.groupe && x.id !== id).forEach(x => Object.assign(x, commun));
      });
    },
    async changerMotDePasse() { exige(r()); },
    async adminMotDePasse() { exige(r() === 'admin'); },
    async supprimerAnnonce(id) { exige(equipe()); maj(d => { d.annonces = d.annonces.filter(a => a.id !== id); }); },

    async demarrer(itemId) {
      exige(equipe());
      maj(d => {
        const it = d.timing.find(i => i.id === itemId); const now = new Date().toISOString();
        d.timing.filter(i => i.culte_id === it.culte_id && i.debut_reel && !i.fin_reel && i.id !== itemId).forEach(i => { i.fin_reel = now; });
        it.debut_reel = now; it.fin_reel = null;
        Object.assign(d.cultes.find(c => c.id === it.culte_id), { direct_item_id: itemId, statut: 'en_cours' });
      });
    },
    async terminer(culteId) {
      exige(equipe());
      maj(d => {
        const now = new Date().toISOString();
        d.timing.filter(i => i.culte_id === culteId && i.debut_reel && !i.fin_reel).forEach(i => { i.fin_reel = now; });
        Object.assign(d.cultes.find(c => c.id === culteId), { direct_item_id: null, statut: 'termine' });
      });
    },
    async reinitialiser(culteId) {
      exige(equipe());
      maj(d => {
        d.timing.filter(i => i.culte_id === culteId).forEach(i => { i.debut_reel = null; i.fin_reel = null; });
        Object.assign(d.cultes.find(c => c.id === culteId), { direct_item_id: null, statut: 'prevu' });
      });
    },

    // --- Phase 2
    async chefs() { exige(r()); return clone(charger().chefs); },
    async definirChefs(profilId, depIds) { exige(equipe()); maj(d => { d.chefs = d.chefs.filter(x => x.profil_id !== profilId).concat(depIds.map(x => ({ profil_id: profilId, departement_id: x }))); }); },
    async departementsGeres() {
      if (equipe()) return DEPS.map(d => d.id);
      if (!r() || r() === 'public' || moi()?.role === 'en_attente') return [];
      return charger().chefs.filter(x => x.profil_id === moi().id).map(x => x.departement_id);
    },
    async serviteurs() { const g = await this.departementsGeres(); return clone(charger().serviteurs.filter(x => g.includes(x.departement_id)).sort((a, b) => a.nom.localeCompare(b.nom))); },
    async ajouterServiteurs(lignes) {
      const g = await this.departementsGeres(); exige(lignes.every(l => g.includes(l.departement_id)));
      maj(d => lignes.forEach(l => d.serviteurs.push({ id: uuid(), telephone: null, actif: true, code: code12(), cree_le: new Date().toISOString(), ...l })));
    },
    async majServiteur(id, patch) {
      const g = await this.departementsGeres();
      maj(d => { const x = d.serviteurs.find(v => v.id === id); exige(g.includes(x.departement_id)); Object.assign(x, patch); d.affectations.filter(a => a.serviteur_id === id).forEach(a => { a.nom = x.nom; }); });
    },
    async supprimerServiteur(id) {
      const g = await this.departementsGeres();
      maj(d => { const x = d.serviteurs.find(v => v.id === id); exige(g.includes(x.departement_id)); d.serviteurs = d.serviteurs.filter(v => v.id !== id); d.affectations = d.affectations.filter(a => a.serviteur_id !== id); });
    },
    async affectations(culteId) { const g = await this.departementsGeres(); return clone(charger().affectations.filter(a => a.culte_id === culteId && g.includes(a.departement_id))); },
    async ajouterAffectation(a) {
      const g = await this.departementsGeres();
      maj(d => {
        const sv = d.serviteurs.find(v => v.id === a.serviteur_id); exige(sv && g.includes(sv.departement_id));
        if (d.affectations.some(x => x.culte_id === a.culte_id && x.serviteur_id === sv.id)) throw new Error('Déjà au programme de ce culte.');
        d.affectations.push(nouvelleAffectation(a.culte_id, sv, { poste: a.poste ?? null, type: a.type ?? 'service' }));
      });
    },
    async majAffectation(id, patch) { const g = await this.departementsGeres(); maj(d => { const x = d.affectations.find(v => v.id === id); exige(g.includes(x.departement_id)); Object.assign(x, patch); }); },
    async supprimerAffectation(id) { const g = await this.departementsGeres(); maj(d => { const x = d.affectations.find(v => v.id === id); exige(g.includes(x.departement_id)); d.affectations = d.affectations.filter(v => v.id !== id); }); },
    async pointer(id, etape, present = true, mode = 'case') {
      const g = await this.departementsGeres();
      maj(d => {
        const x = d.affectations.find(v => v.id === id); exige(g.includes(x.departement_id));
        const now = new Date().toISOString();
        if (present) { x[etape + '_le'] ??= now; x[etape + '_mode'] ??= mode; x[etape + '_par'] = moi().id; x.absence = null; x.a_confirmer = false; }
        else { x[etape + '_le'] = null; x[etape + '_mode'] = null; x[etape + '_par'] = null; }
      });
    },
    async confirmerPresence(id) { const g = await this.departementsGeres(); maj(d => { const x = d.affectations.find(v => v.id === id); exige(g.includes(x.departement_id)); x.a_confirmer = false; }); },
    async cultesEntre(debut, fin) {
      exige(r()); return clone(charger().cultes.filter(c => c.date_culte >= debut && c.date_culte <= fin)
        .sort((a, b) => (a.date_culte + a.heure_debut).localeCompare(b.date_culte + b.heure_debut)));
    },
    async affectationsDe(ids) { const g = await this.departementsGeres(); return clone(charger().affectations.filter(a => ids.includes(a.culte_id) && g.includes(a.departement_id))); },
    async preparerMois(mois) {
      exige(equipe()); let n = 0;
      maj(d => {
        const [y, m] = mois.split('-').map(Number);
        for (let j = new Date(y, m - 1, 1); j.getMonth() === m - 1; j.setDate(j.getDate() + 1)) {
          const codes = j.getDay() === 0 ? ['dim1', 'dim2'] : j.getDay() === 3 ? ['mercredi'] : [];
          codes.forEach(code => {
            const iso = isoDate(j); const t = TYPES.find(x => x.code === code);
            if (d.cultes.some(c => c.date_culte === iso && c.type_code === code)) return;
            nouveauCulte(d, { type_code: code, date_culte: iso, heure_debut: t.heure_debut, heure_fin: t.heure_fin }); n++;
          });
        }
      });
      return n;
    },
    async copierPlanning(dest, source, dep = null) {
      const g = await this.departementsGeres(); let n = 0;
      maj(d => d.affectations.filter(a => a.culte_id === source && g.includes(a.departement_id) && (!dep || a.departement_id === dep)).forEach(a => {
        const sv = d.serviteurs.find(v => v.id === a.serviteur_id);
        if (!sv?.actif || d.affectations.some(x => x.culte_id === dest && x.serviteur_id === sv.id)) return;
        d.affectations.push(nouvelleAffectation(dest, sv, { poste: a.poste, type: a.type === 'renfort' ? 'service' : a.type })); n++;
      }));
      return n;
    },
    async rotations() { exige(r()); return clone(charger().rotations ?? []); },
    async enregistrerRotation(rot) {
      const g = await this.departementsGeres(); exige(g.includes(rot.departement_id));
      maj(d => { const avant = (d.rotations ?? []).find(x => x.departement_id === rot.departement_id); d.rotations = (d.rotations ?? []).filter(x => x !== avant).concat([{ choix: {}, ...avant, ...rot }]); });
    },
    async choisirEquipesMois(dep, mois, equipes) {
      exige(equipe()); const cle = mois.slice(0, 7); let n = 0;
      maj(d => {
        const rot = d.rotations.find(x => x.departement_id === dep); const avant = rot.choix?.[cle] ?? [];
        rot.choix = { ...(rot.choix ?? {}) }; if (equipes.length) rot.choix[cle] = equipes; else delete rot.choix[cle];
        const ids = d.cultes.filter(c => c.date_culte.startsWith(cle) && c.statut !== 'annule').map(c => c.id);
        d.affectations = d.affectations.filter(a => { if (a.departement_id !== dep || !ids.includes(a.culte_id) || a.type !== 'service' || a.priere_le || a.poste_le) return true;
          const sv = d.serviteurs.find(x => x.id === a.serviteur_id); return !(sv && avant.includes(sv.equipe) && !equipes.includes(sv.equipe)); });
        ids.forEach(id => { n += rotationInterne(d, id, dep); });
      });
      return n;
    },
    async prieres() { exige(r()); return clone(charger().cultes.filter(c => c.priere_departement_id).map(c => ({ id: c.id, date_culte: c.date_culte, heure_debut: c.heure_debut, priere_departement_id: c.priere_departement_id }))); },
    async appliquerRotation(culte, dep) {
      const g = await this.departementsGeres(); exige(g.includes(dep)); let n = 0;
      maj(d => { n = rotationInterne(d, culte, dep); }); return n;
    },
    async scanInfos(code) {
      const d = charger(); const sv = d.serviteurs.find(v => v.code === code);
      if (!sv) throw new Error('QR inconnu');
      const g = await this.departementsGeres(); if (!g.includes(sv.departement_id)) throw new Error('Ce serviteur n’est pas dans un département que tu gères');
      const c = culteDuMoment(d); const a = c && d.affectations.find(x => x.culte_id === c.id && x.serviteur_id === sv.id);
      return { serviteur_id: sv.id, nom: sv.nom, departement: DEPS.find(x => x.id === sv.departement_id).nom, culte_id: c?.id ?? null,
        culte_libelle: c ? (c.titre || TYPES.find(t => t.code === c.type_code).libelle) : null, affectation_id: a?.id ?? null,
        type: a?.type ?? null, poste: a?.poste ?? null, priere_le: a?.priere_le ?? null, poste_le: a?.poste_le ?? null };
    },
    async scanPointer(code, etape) {
      const info = await this.scanInfos(code);
      if (!info.culte_id) throw new Error('Aucun culte en cours : le pointage ouvre 2h30 avant le début');
      let id = info.affectation_id;
      if (!id) { maj(d => { const sv = d.serviteurs.find(v => v.code === code); const na = nouvelleAffectation(info.culte_id, sv, { type: 'renfort' }); d.affectations.push(na); id = na.id; }); }
      await this.pointer(id, etape, true, 'qr_chef');
    },
    async pointagePublicCulte(culte, jeton) {
      const c = charger().cultes.find(x => x.id === culte && x.jeton_pointage === jeton);
      return c ? { libelle: c.titre || TYPES.find(t => t.code === c.type_code).libelle, date_culte: c.date_culte, heure_debut: c.heure_debut, ouvert: pointageOuvert(charger(), c) } : null;
    },
    async pointagePublicListe(culte, jeton) {
      const d = charger(); const c = d.cultes.find(x => x.id === culte && x.jeton_pointage === jeton);
      if (!c) throw new Error('QR de pointage invalide');
      if (!pointageOuvert(d, c)) throw new Error('Le pointage est fermé pour ce culte');
      return d.affectations.filter(a => a.culte_id === culte && !a.absence).map(a => ({ affectation_id: a.id, nom: a.nom,
        departement: DEPS.find(x => x.id === a.departement_id).nom, poste: a.poste, priere: !!a.priere_le, au_poste: !!a.poste_le }))
        .sort((a, b) => (a.departement + a.nom).localeCompare(b.departement + b.nom));
    },
    async pointagePublic(culte, jeton, aff, etape) {
      await this.pointagePublicListe(culte, jeton);
      maj(d => { const a = d.affectations.find(x => x.id === aff && x.culte_id === culte); if (a && !a[etape + '_le']) { a[etape + '_le'] = new Date().toISOString(); a[etape + '_mode'] = 'qr_libre'; a.a_confirmer = true; } });
    },

    abonner(_culteId, cb) { ecouteurs.add(cb); return () => ecouteurs.delete(cb); },
  };
}
