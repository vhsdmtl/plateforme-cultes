// Accès aux données via Supabase. Même interface que store-demo.js.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

function verifier({ data, error }) {
  if (error) throw new Error(traduire(error.message));
  return data;
}

function traduire(m) {
  if (/Invalid login credentials/i.test(m)) return 'Courriel ou mot de passe incorrect.';
  if (/already registered/i.test(m)) return 'Un compte existe déjà avec ce courriel.';
  if (/Password should be/i.test(m)) return 'Le mot de passe doit contenir au moins 6 caractères.';
  if (/row-level security/i.test(m)) return 'Action refusée : le dépôt est peut-être fermé, ou ton rôle ne le permet pas.';
  return m;
}

export function creerStore(url, cle) {
  const sb = createClient(url, cle, { auth: { persistSession: true, autoRefreshToken: true } });

  return {
    demo: false,

    // --- Comptes
    async session() { return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { sb.auth.onAuthStateChange(() => cb()); },
    async connexion(email, mdp) { verifier(await sb.auth.signInWithPassword({ email, password: mdp })); },
    async inscription(email, mdp, nom) {
      verifier(await sb.auth.signUp({ email, password: mdp, options: { data: { nom } } }));
    },
    async deconnexion() { await sb.auth.signOut(); },
    async monProfil() {
      const s = await this.session();
      if (!s) return null;
      return verifier(await sb.from('profils').select('*').eq('id', s.user.id).maybeSingle());
    },
    async profils() { return verifier(await sb.from('profils').select('*').order('cree_le')); },
    async majProfil(id, patch) { verifier(await sb.from('profils').update(patch).eq('id', id)); },
    async supprimerProfil(id) { verifier(await sb.from('profils').delete().eq('id', id)); },
    async changerMotDePasse(mdp) { verifier(await sb.auth.updateUser({ password: mdp })); },
    async adminMotDePasse(profilId, mdp) { verifier(await sb.rpc('admin_mot_de_passe', { p_profil: profilId, p_mdp: mdp })); },

    // --- Référentiels
    async types() { return verifier(await sb.from('types_culte').select('*').order('ordre')); },
    async majDepartement(id, patch) { verifier(await sb.from('departements').update(patch).eq('id', id)); },
    async departements() { return verifier(await sb.from('departements').select('*').order('ministere').order('ordre')); },

    // --- Public
    async cultesOuverts() { return verifier(await sb.rpc('cultes_ouverts')); },
    async prochainsCultes() { return verifier(await sb.rpc('prochains_cultes')); },
    async deposerAnnonces(lignes) { verifier(await sb.from('annonces').insert(lignes)); },

    // --- Cultes
    async cultes(depuis) {
      return verifier(await sb.from('cultes').select('*').gte('date_culte', depuis)
        .order('date_culte').order('heure_debut'));
    },
    async cultesPasses(avant, n = 10) {
      return verifier(await sb.from('cultes').select('*').lt('date_culte', avant)
        .order('date_culte', { ascending: false }).limit(n));
    },
    async culte(id) { return verifier(await sb.from('cultes').select('*').eq('id', id).maybeSingle()); },
    async creerCulte(c) { return verifier(await sb.from('cultes').insert(c).select().single()); },
    async majCulte(id, patch) { verifier(await sb.from('cultes').update(patch).eq('id', id)); },
    async supprimerCulte(id) { verifier(await sb.from('cultes').delete().eq('id', id)); },
    async copierTiming(id, type) { verifier(await sb.rpc('copier_timing', { p_culte: id, p_type: type })); },
    async validerConducteur(id, qui, valider = true) {
      verifier(await sb.rpc('valider_conducteur', { p_culte: id, p_qui: qui, p_valider: valider }));
    },

    // --- Timing
    async timing(culteId) {
      return verifier(await sb.from('timing_items').select('*').eq('culte_id', culteId).order('ordre'));
    },
    async ajouterItem(item) { return verifier(await sb.from('timing_items').insert(item).select().single()); },
    async majItem(id, patch) { verifier(await sb.from('timing_items').update(patch).eq('id', id)); },
    async majItems(items) {
      // mise à jour groupée (ordre, heures recalées)
      verifier(await sb.from('timing_items').upsert(items));
    },
    async supprimerItem(id) { verifier(await sb.from('timing_items').delete().eq('id', id)); },

    // --- Annonces
    async annonces(culteId) {
      return verifier(await sb.from('annonces').select('*').eq('culte_id', culteId).order('depose_le'));
    },
    async resumeAnnonces(ids) {
      if (!ids.length) return [];
      return verifier(await sb.from('annonces').select('culte_id,statut,support').in('culte_id', ids));
    },
    async ajouterAnnonce(a) { verifier(await sb.from('annonces').insert(a)); },
    async majAnnonce(id, patch) { verifier(await sb.from('annonces').update(patch).eq('id', id)); },
    async supprimerAnnonce(id) { verifier(await sb.from('annonces').delete().eq('id', id)); },

    // --- Direct
    async demarrer(itemId) { verifier(await sb.rpc('direct_demarrer', { p_item: itemId })); },
    async terminer(culteId) { verifier(await sb.rpc('direct_terminer', { p_culte: culteId })); },
    async reinitialiser(culteId) { verifier(await sb.rpc('direct_reinitialiser', { p_culte: culteId })); },


    // --- Phase 2 : serviteurs, programme de service, présences
    async chefs() { return verifier(await sb.from('chefs_departement').select('*')); },
    async definirChefs(profilId, depIds) {
      verifier(await sb.from('chefs_departement').delete().eq('profil_id', profilId));
      if (depIds.length) verifier(await sb.from('chefs_departement').insert(depIds.map(d => ({ profil_id: profilId, departement_id: d }))));
    },
    async departementsGeres() {
      const p = await this.monProfil();
      if (!p) return [];
      if (['admin', 'gestion'].includes(p.role)) return (await this.departements()).map(d => d.id);
      if (p.role === 'en_attente') return [];  // chef = a des départements, quel que soit son rôle
      return verifier(await sb.from('chefs_departement').select('departement_id').eq('profil_id', p.id)).map(x => x.departement_id);
    },
    async serviteurs() { return verifier(await sb.from('serviteurs').select('*').order('nom')); },
    async ajouterServiteurs(lignes) { verifier(await sb.from('serviteurs').insert(lignes)); },
    async majServiteur(id, patch) { verifier(await sb.from('serviteurs').update(patch).eq('id', id)); },
    async supprimerServiteur(id) { verifier(await sb.from('serviteurs').delete().eq('id', id)); },
    async affectations(culteId) {
      return verifier(await sb.from('affectations').select('*, serviteurs(nom)').eq('culte_id', culteId))
        .map(a => ({ ...a, nom: a.serviteurs?.nom ?? '' }));
    },
    async ajouterAffectation(a) { verifier(await sb.from('affectations').insert(a)); },
    async majAffectation(id, patch) { verifier(await sb.from('affectations').update(patch).eq('id', id)); },
    async supprimerAffectation(id) { verifier(await sb.from('affectations').delete().eq('id', id)); },
    async pointer(id, etape, present = true) { verifier(await sb.rpc('pointer', { p_affectation: id, p_etape: etape, p_present: present, p_mode: 'case' })); },
    async confirmerPresence(id) { verifier(await sb.rpc('confirmer_presence', { p_affectation: id })); },
    async copierPlanning(dest, source, dep = null) { return verifier(await sb.rpc('copier_planning', { p_dest: dest, p_source: source, p_dep: dep })); },
    async cultesEntre(debut, fin) {
      return verifier(await sb.from('cultes').select('*').gte('date_culte', debut).lte('date_culte', fin)
        .order('date_culte').order('heure_debut'));
    },
    async affectationsDe(ids) {
      if (!ids.length) return [];
      return verifier(await sb.from('affectations').select('*').in('culte_id', ids));
    },
    async preparerMois(mois) { return verifier(await sb.rpc('preparer_mois', { p_mois: mois })); },
    async rotations() { return verifier(await sb.from('rotations').select('*')); },
    async enregistrerRotation(r) { verifier(await sb.from('rotations').upsert(r)); },
    async choisirEquipesMois(dep, mois, equipes) { return verifier(await sb.rpc('choisir_equipes_mois', { p_dep: dep, p_mois: mois, p_equipes: equipes })); },
    async prieres() { return verifier(await sb.from('cultes').select('id,date_culte,heure_debut,priere_departement_id').not('priere_departement_id', 'is', null)); },
    async appliquerRotation(culte, dep) { return verifier(await sb.rpc('appliquer_rotation', { p_culte: culte, p_dep: dep })); },
    async scanInfos(code) { return verifier(await sb.rpc('scan_infos', { p_code: code }))[0] ?? null; },
    async scanPointer(code, etape) { verifier(await sb.rpc('scan_pointer', { p_code: code, p_etape: etape })); },
    async pointagePublicCulte(culte, jeton) { return verifier(await sb.rpc('pointage_public_culte', { p_culte: culte, p_jeton: jeton }))[0] ?? null; },
    async pointagePublicListe(culte, jeton) { return verifier(await sb.rpc('pointage_public_liste', { p_culte: culte, p_jeton: jeton })); },
    async pointagePublic(culte, jeton, aff, etape) { verifier(await sb.rpc('pointage_public', { p_culte: culte, p_jeton: jeton, p_affectation: aff, p_etape: etape })); },

    // Temps réel : rappelle cb() à chaque changement du culte, de son timing ou de ses annonces
    abonner(culteId, cb) {
      const ch = sb.channel('culte-' + culteId)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'timing_items', filter: `culte_id=eq.${culteId}` }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'cultes', filter: `id=eq.${culteId}` }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'annonces', filter: `culte_id=eq.${culteId}` }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'affectations', filter: `culte_id=eq.${culteId}` }, cb)
        .subscribe();
      return () => sb.removeChannel(ch);
    },
  };
}
