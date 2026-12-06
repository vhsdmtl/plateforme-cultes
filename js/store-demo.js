// Mode démo : mêmes fonctions que store-supabase.js, données dans le navigateur.
// Sert à essayer la plateforme avant de brancher Supabase. Les règles d'accès
// principales sont reproduites pour que la démo se comporte comme la vraie.
import { TYPES, GABARITS, DEPARTEMENTS } from './donnees-demo.js';
import { clotureParDefaut, isoDate, versHeure, hm, uuid } from './util.js';

const CLE = 'hesed-demo-v2';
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

function nouveauCulte(db, c) {
  const culte = {
    id: uuid(), titre: null, heure_fin: null, theme: null, orateur: null, dirigeant: null, reference_biblique: null, statut: 'prevu',
    valide_gestion_nom: null, valide_gestion_le: null, valide_ministre_nom: null, valide_ministre_le: null,
    direct_item_id: null, cloture_manuelle: false, cree_le: new Date().toISOString(), ...c,
  };
  if (!culte.cloture_manuelle || !culte.annonces_cloture) culte.annonces_cloture = clotureParDefaut(culte.date_culte);
  db.cultes.push(culte);
  copieGabarit(db, culte, culte.type_code);
  return culte;
}

function graines() {
  const db = { cultes: [], timing: [], annonces: [], profils: Object.values(ROLES_DEMO).filter(Boolean) };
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
  a('Retraite des jeunes', 'La retraite Eden aura lieu du 27 au 29 décembre. Inscriptions auprès des responsables Eden jusqu’au 20 décembre.', 'Eden 1', 'Marie K.', 'attendu');
  a('Classe de baptême', 'Prochaine session de la classe de baptême le samedi 9 janvier à 10h, salle 2.', 'Classe de Baptême', 'Paul A.', 'aucun', 'validee');
  a('Lancement des cultes Bloom', 'Les cultes Bloom commencent en janvier.', 'BLOOM', 'Ministère de la famille', 'aucun', 'validee', 'pasteur');
  a('Collecte de manteaux', 'Le ministère de l’assistance recueille des manteaux d’hiver pour les familles accompagnées.', 'Cœur d’Honneur', 'Esther B.', 'recu');
  return db;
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
    async departements() { return clone(DEPARTEMENTS); },

    async cultesOuverts() {
      const now = Date.now();
      return charger().cultes.filter(c => c.statut !== 'annule' && now <= Date.parse(c.annonces_cloture))
        .sort((a, b) => (a.date_culte + a.heure_debut).localeCompare(b.date_culte + b.heure_debut))
        .map(c => ({ id: c.id, libelle: c.titre || TYPES.find(t => t.code === c.type_code).libelle, date_culte: c.date_culte, heure_debut: c.heure_debut, annonces_cloture: c.annonces_cloture }));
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
    async majAnnonce(id, patch) { exige(equipe()); maj(d => Object.assign(d.annonces.find(a => a.id === id), patch)); },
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

    abonner(_culteId, cb) { ecouteurs.add(cb); return () => ecouteurs.delete(cb); },
  };
}
