// =====================================================================
//  Plateforme des cultes · Centre Hesed — application (phase 1)
//  Vues : accueil · dépôt d'annonces · connexion · culte (timing, annonces,
//  direct) · nouveau culte · équipe
// =====================================================================
import * as cfg from './config.js';
import {
  esc, hm, versHeure, hFr, dateFr, quandFr, isoDate, dateLocale, instant,
  chrono, ecartFr, libelleCulte, equipesDuMois,
} from './util.js';
import qrcode from './vendor/qrcode.js';

const store = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY
  ? (await import('./store-supabase.js')).creerStore(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : (await import('./store-demo.js')).creerStore();

const ROLES = {
  en_attente: 'En attente', admin: 'Administrateur (ministère du culte)', gestion: 'Gestion du culte',
  communication: 'Communication', chef_departement: 'Chef de département', lecteur: 'Lecteur (pasteur, dirigeant…)',
};
const SUPPORTS = { aucun: 'Aucun support', attendu: 'Support attendu', recu: 'Support reçu', valide: 'Support validé', refuse: 'Support refusé' };
const STATUTS = { soumise: 'À valider', validee: 'Validée', refusee: 'Refusée' };

const etat = { profil: null, types: [], deps: [], desabonner: null, minuterie: null, rendu: 0, depsOuverts: new Set(), depServ: null };
const vue = document.getElementById('vue');

const role = () => etat.profil?.role;
const estEquipe = () => ['admin', 'gestion'].includes(role());
const voitAnnonces = () => ['admin', 'gestion', 'communication'].includes(role());
const estMembre = () => !!role() && role() !== 'en_attente';
const estChef = () => role() === 'chef_departement';
const voitService = () => estEquipe() || estChef();
const baseUrl = () => location.href.split('#')[0];
async function deps() { if (!etat.deps.length) etat.deps = await store.departements(); return etat.deps; }
const nomDep = id => etat.deps.find(d => d.id === id)?.nom ?? '';
const visDep = d => d?.visibilite ?? 'normal';
const RANG_VIS = { vedette: 0, normal: 1, masque: 2 };
// Départements triés : en vedette d'abord, puis les autres (ordre de l'organigramme conservé)
const triDeps = l => [...l].sort((a, b) => RANG_VIS[visDep(a)] - RANG_VIS[visDep(b)]);
const etoile = d => visDep(d) === 'vedette' ? '★ ' : '';
// Options d'une liste déroulante, groupées : En vedette / Autres / Masqués
function optionsDeps(l, choisi, suffixe = () => '') {
  const g = (t, x) => x.length ? `<optgroup label="${t}">${x.map(d => `<option value="${d.id}" ${d.id === choisi ? 'selected' : ''}>${esc(d.nom)}${suffixe(d)}</option>`).join('')}</optgroup>` : '';
  return g('En vedette', l.filter(d => visDep(d) === 'vedette')) + g('Autres départements', l.filter(d => visDep(d) === 'normal')) + g('Masqués', l.filter(d => visDep(d) === 'masque'));
}
function qrSvg(texte) { const q = qrcode(0, 'M'); q.addData(texte); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
const heureCourte = ts => { const d = new Date(ts); return `${d.getHours()}h${String(d.getMinutes()).padStart(2, '0')}`; };

// ---------------------------------------------------------------- outils d'affichage
function toast(msg, type = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast ' + type; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('vu'), 10);
  setTimeout(() => { t.classList.remove('vu'); setTimeout(() => t.remove(), 300); }, 3200);
}
async function action(fn, ok) {
  try { await fn(); if (ok) toast(ok); return true; } catch (e) { toast(e.message || String(e), 'err'); return false; }
}

// Boîtes de dialogue intégrées (remplacent confirm/prompt du navigateur)
function dialogue(message, { champ = false, defaut = '', ok = 'Confirmer', danger = false } = {}) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'boite';
    d.innerHTML = `<form method="dialog"><p>${esc(message)}</p>
      ${champ ? `<textarea rows="3" maxlength="500">${esc(defaut)}</textarea>` : ''}
      <div class="actions-form"><button value="ok" class="btn ${danger ? 'danger' : ''}">${esc(ok)}</button>
      <button value="non" class="btn secondaire">Annuler</button></div></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => {
      const v = d.returnValue === 'ok' ? (champ ? d.querySelector('textarea').value : true) : (champ ? null : false);
      d.remove(); resolve(v);
    });
    d.showModal();
    (d.querySelector('textarea') || d.querySelector('button')).focus();
  });
}
const confirmer = (m, o = {}) => dialogue(m, o);
// Boîte libre : contenu HTML déjà échappé ; lire(d) donne la valeur renvoyée quand on valide
function boite(html, { ok = 'Fermer', annuler = true, lire = () => true, large = false } = {}) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'boite' + (large ? ' large' : '');
    d.innerHTML = `<form method="dialog">${html}<div class="actions-form"><button value="ok" class="btn">${esc(ok)}</button>
      ${annuler ? '<button value="non" class="btn secondaire">Annuler</button>' : ''}</div></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => { const v = d.returnValue === 'ok' ? lire(d) : null; d.remove(); resolve(v); });
    d.showModal();
  });
}
const saisir = (m, defaut) => dialogue(m, { champ: true, defaut, ok: 'Enregistrer' });

function entete(tag, titre, droite = '') {
  return `<div class="page-head"><div><span class="tag">${esc(tag)}</span><h1>${titre}</h1></div><div class="actions">${droite}</div></div>`;
}
function prochainDimanche() {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
  return isoDate(d);
}
function nettoyer() {
  etat.desabonner?.(); etat.desabonner = null;
  clearInterval(etat.minuterie); etat.minuterie = null;
}

// ---------------------------------------------------------------- barre du haut
function barre() {
  const nav = document.getElementById('nav');
  const liens = [];
  if (estMembre()) liens.push(['#/', 'Cultes']);
  liens.push(['#/deposer', 'Déposer une annonce']);
  if (voitService()) liens.push(['#/programme', 'Programme'], ['#/serviteurs', 'Serviteurs']);
  if (estEquipe()) liens.push(['#/equipe', 'Équipe']);
  const ici = location.hash || '#/';
  nav.innerHTML = liens.map(([h, l]) => `<a href="${h}" class="${ici === h || (h === '#/' && ici.startsWith('#/culte')) || (h === '#/programme' && ici.startsWith('#/programme')) ? 'actif' : ''}">${l}</a>`).join('')
    + (etat.profil
      ? `<span class="moi" title="${esc(etat.profil.email)}">${esc(etat.profil.nom || etat.profil.email)}</span><button class="lien" data-act="deconnexion">Déconnexion</button>`
      : `<a href="#/connexion" class="${ici === '#/connexion' ? 'actif' : ''}">Connexion</a>`);

  const demo = document.getElementById('demo');
  if (store.demo) {
    demo.hidden = false;
    demo.innerHTML = `<b>Mode démo</b> — données d’essai dans ce navigateur. Voir comme :
      <select id="demo-role">${store.rolesDemo.map(r => `<option value="${r}" ${store.roleDemo() === r ? 'selected' : ''}>${r === 'public' ? 'Public (sans compte)' : r === 'chef' ? 'Chef de département (Portiers)' : esc(ROLES[r])}</option>`).join('')}</select>
      <button class="lien" data-act="demo-reset">Réinitialiser la démo</button>`;
  }
}

// ---------------------------------------------------------------- routeur
async function router() {
  nettoyer();
  const n = ++etat.rendu;
  etat.profil = await store.monProfil().catch(() => null);
  if (!etat.types.length) etat.types = await store.types().catch(() => []);
  if (n !== etat.rendu) return;
  barre();
  const h = (location.hash || '#/').slice(1).split('/').filter(Boolean);
  try {
    if (h[0] === 'deposer') return await vueDepot();
    if (h[0] === 'connexion') return vueConnexion();
    if (h[0] === 'pointer' && h[3]) return await vuePointer(h[1], h[2], h[3]);
    if (h[0] === 'scan' && h[1] && !etat.profil) { sessionStorage.setItem('hesed-apres-connexion', location.hash); return vueConnexion(); }
    if (!etat.profil) return vueAccueilPublic();
    if (!estMembre()) return vueAttente();
    if (h[0] === 'culte' && h[1]) return await vueCulte(h[1], h[2] || 'timing');
    if (h[0] === 'nouveau' && estEquipe()) return vueNouveau();
    if (h[0] === 'equipe' && estEquipe()) return await vueEquipe();
    if (h[0] === 'serviteurs' && voitService()) return await vueServiteurs();
    if (h[0] === 'programme' && voitService()) return await vueProgramme(h[1]);
    if (h[0] === 'scan' && h[1]) return await vueScan(h[1]);
    return await vueAccueil();
  } catch (e) {
    vue.innerHTML = `<div class="carte vide"><h2>Oups</h2><p>${esc(e.message)}</p><a class="btn" href="#/">Retour à l’accueil</a></div>`;
  }
}
window.addEventListener('hashchange', router);
store.onAuth(() => { if (!document.querySelector('#vue input:focus, #vue textarea:focus')) router(); });

// ---------------------------------------------------------------- accueil public
function vueAccueilPublic() {
  vue.innerHTML = `
  <section class="hero">
    <div class="script">Bienvenue sur la</div>
    <h1>PLATEFORME<br>DES CULTES</h1>
    <div class="ruban"><span class="script">${esc(cfg.NOM_EGLISE)}</span></div>
  </section>
  <div class="grille2">
    <a class="carte lien-carte" href="#/deposer"><span class="script or">Départements et ministères</span><h2>Déposer une annonce</h2>
      <p>Le dépôt ferme 3 jours avant chaque culte, à 23h59. Aucun compte n’est nécessaire.</p><span class="btn">Déposer une annonce</span></a>
    <a class="carte lien-carte" href="#/connexion"><span class="script or">Serviteurs</span><h2>Espace des serviteurs</h2>
      <p>Timing des cultes, validation des annonces et suivi du culte en direct.</p><span class="btn secondaire">Se connecter</span></a>
  </div>`;
}

function vueAttente() {
  vue.innerHTML = `<div class="carte vide"><span class="tag">Compte créé</span><h2>Ton compte attend sa validation</h2>
  <p>Un administrateur du ministère du culte doit t’attribuer un rôle avant que tu puisses voir les cultes.
  Préviens-le que tu as créé ton compte (${esc(etat.profil.email)}).</p>
  <p><a class="btn secondaire" href="#/deposer">Déposer une annonce en attendant</a></p></div>`;
}

// ---------------------------------------------------------------- connexion
function vueConnexion() {
  if (store.demo) {
    vue.innerHTML = `<div class="carte etroite">${entete('Mode démo', 'CONNEXION')}
      <p>En mode démo, choisis simplement un rôle dans la barre jaune en haut de la page. La vraie connexion fonctionne dès que Supabase est branché.</p>
      <button class="btn" data-act="demo-gestion">Entrer comme gestion du culte</button></div>`;
    return;
  }
  vue.innerHTML = `<div class="carte etroite">${entete('Serviteurs', 'CONNEXION')}
    <div class="onglets petit"><button class="actif" data-onglet="cx">Se connecter</button><button data-onglet="ins">Créer un compte</button></div>
    <form id="f-cx" class="formulaire">
      <label>Courriel<input name="email" type="email" required autocomplete="email"></label>
      <label>Mot de passe<input name="mdp" type="password" required autocomplete="current-password"></label>
      <button class="btn">Se connecter</button>
      <p class="aide">Mot de passe oublié ? Demande à un administrateur de le réinitialiser.</p>
    </form>
    <form id="f-ins" class="formulaire" hidden>
      <label>Nom complet<input name="nom" required minlength="2"></label>
      <label>Courriel<input name="email" type="email" required autocomplete="email"></label>
      <label>Mot de passe (6 caractères minimum)<input name="mdp" type="password" required minlength="6" autocomplete="new-password"></label>
      <button class="btn">Créer mon compte</button>
      <p class="aide">Ton compte devra ensuite être validé par un administrateur.</p>
    </form></div>`;
  vue.querySelectorAll('[data-onglet]').forEach(b => b.onclick = () => {
    vue.querySelectorAll('[data-onglet]').forEach(x => x.classList.toggle('actif', x === b));
    vue.querySelector('#f-cx').hidden = b.dataset.onglet !== 'cx';
    vue.querySelector('#f-ins').hidden = b.dataset.onglet !== 'ins';
  });
  vue.querySelector('#f-cx').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    if (await action(() => store.connexion(f.get('email'), f.get('mdp')))) { location.hash = sessionStorage.getItem('hesed-apres-connexion') || '#/'; sessionStorage.removeItem('hesed-apres-connexion'); }
  };
  vue.querySelector('#f-ins').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    if (await action(() => store.inscription(f.get('email'), f.get('mdp'), f.get('nom').trim()), 'Compte créé.')) {
      await store.connexion(f.get('email'), f.get('mdp')).catch(() => {});
      location.hash = '#/';
    }
  };
}

// ---------------------------------------------------------------- dépôt d'annonce (public)
async function vueDepot() {
  const [ouverts, deps] = await Promise.all([store.cultesOuverts(), store.departements()]);
  if (!ouverts.length) {
    const proch = await store.prochainsCultes();
    vue.innerHTML = `<div class="carte etroite">${entete('Annonces', 'DÉPÔT FERMÉ')}
      <p>Aucun culte n’accepte d’annonce pour le moment : le dépôt ferme <b>3 jours avant chaque culte, à 23h59</b>.</p>
      ${proch.length ? `<p>Prochains cultes :</p><ul class="liste">${proch.map(c => `<li><b>${esc(c.libelle)}</b> — ${dateFr(c.date_culte)} à ${hFr(c.heure_debut)} <span class="muet">(dépôt fermé le ${quandFr(c.annonces_cloture)})</span></li>`).join('')}</ul>` : ''}
      <p>Pour une annonce urgente, contacte directement ${esc(cfg.CONTACT_GESTION)}.</p></div>`;
    return;
  }
  const parMin = {};
  deps.forEach(d => { (parMin[d.ministere] ??= []).push(d); });
  vue.innerHTML = `<div class="carte etroite">${entete('Annonces', 'DÉPOSER UNE ANNONCE')}
  <p class="intro">Seules les annonces inscrites au timing passent au culte. Rédige ton annonce telle qu’elle sera lue.</p>
  <form id="f-depot" class="formulaire">
    <fieldset><legend>Pour quel(s) culte(s) ?</legend>
      ${ouverts.map(c => `<label class="choix"><input type="checkbox" name="culte" value="${esc(c.id)}">
        <span><b>${esc(c.libelle)}</b> — ${dateFr(c.date_culte)} à ${hFr(c.heure_debut)}<br><small>Dépôt possible jusqu’au ${quandFr(c.annonces_cloture)}</small></span></label>`).join('')}
    </fieldset>
    <label>Département ou ministère
      <select name="dep" required><option value="">— Choisir —</option>
        ${Object.entries(parMin).map(([m, l]) => `<optgroup label="${esc(m)}">${l.map(d => `<option>${esc(d.nom)}</option>`).join('')}</optgroup>`).join('')}
        <option value="__autre">Autre (préciser)</option></select></label>
    <label id="l-autre" hidden>Précise le département<input name="autre" maxlength="150"></label>
    <label>Titre de l’annonce<input name="titre" required minlength="2" maxlength="150" placeholder="Ex. Retraite des jeunes"></label>
    <label>Texte de l’annonce <small class="compteur" id="cpt">0 / 3000</small>
      <textarea name="texte" required minlength="2" maxlength="3000" rows="6" placeholder="Quoi, quand, où, pour qui, comment s’inscrire…"></textarea></label>
    <div class="deux"><label>Ton nom<input name="nom" required minlength="2" maxlength="120" autocomplete="name"></label>
      <label>Téléphone ou courriel<input name="contact" required minlength="3" maxlength="150"></label></div>
    <fieldset><legend>Support à diffuser ?</legend>
      <label class="choix"><input type="radio" name="support" value="aucun" checked><span>Non, l’annonce sera seulement lue</span></label>
      <label class="choix"><input type="radio" name="support" value="attendu"><span>Oui : affiche, vidéo, visuel…</span></label>
      <label id="l-sup" hidden>Décris le support<input name="sup_desc" maxlength="300" placeholder="Ex. vidéo de 30 s + affiche"></label>
    </fieldset>
    <button class="btn">Envoyer l’annonce</button>
  </form></div>`;
  const f = vue.querySelector('#f-depot');
  f.dep.onchange = () => { vue.querySelector('#l-autre').hidden = f.dep.value !== '__autre'; };
  f.querySelectorAll('[name=support]').forEach(r => r.onchange = () => { vue.querySelector('#l-sup').hidden = f.support.value !== 'attendu'; });
  f.texte.oninput = () => { vue.querySelector('#cpt').textContent = `${f.texte.value.length} / 3000`; };
  f.onsubmit = async e => {
    e.preventDefault();
    const cultes = [...f.querySelectorAll('[name=culte]:checked')].map(x => x.value);
    if (!cultes.length) return toast('Choisis au moins un culte.', 'err');
    const departement = f.dep.value === '__autre' ? f.autre.value.trim() : f.dep.value;
    if (!departement) return toast('Précise le département.', 'err');
    const base = {
      titre: f.titre.value.trim(), texte: f.texte.value.trim(), departement,
      demandeur_nom: f.nom.value.trim(), demandeur_contact: f.contact.value.trim(),
      support: f.support.value, support_description: f.support.value === 'attendu' ? (f.sup_desc.value.trim() || null) : null,
    };
    const bouton = f.querySelector('button'); bouton.disabled = true;
    const ok = await action(() => store.deposerAnnonces(cultes.map(culte_id => ({ ...base, culte_id }))));
    bouton.disabled = false;
    if (!ok) return;
    const choisis = ouverts.filter(c => cultes.includes(c.id));
    vue.innerHTML = `<div class="carte etroite">${entete('Merci', 'ANNONCE REÇUE')}
      <p>Ton annonce <b>« ${esc(base.titre)} »</b> a bien été déposée pour :</p>
      <ul class="liste">${choisis.map(c => `<li>${esc(c.libelle)} — ${dateFr(c.date_culte)}</li>`).join('')}</ul>
      <p>La gestion du culte va l’examiner. Seules les annonces validées sont inscrites au timing.</p>
      <div class="encadre ${base.support === 'attendu' ? 'fort' : ''}">
        <span class="script">Supports</span>
        ${base.support === 'attendu'
          ? `<p><b>Envoie maintenant ton support</b> (${esc(base.support_description || 'affiche, vidéo, visuel')}) à ${esc(cfg.CONTACT_GESTION)}. Il doit être validé par la gestion du culte <b>avant toute diffusion</b>.</p>`
          : `<p>Si tu as un support (affiche, vidéo, visuel), envoie-le à ${esc(cfg.CONTACT_GESTION)} : il doit être validé avant toute diffusion.</p>`}
      </div>
      <p><a class="btn secondaire" href="#/deposer" data-act="recharger">Déposer une autre annonce</a></p></div>`;
  };
}

// ---------------------------------------------------------------- accueil membre : liste des cultes
async function vueAccueil() {
  const auj = isoDate(new Date());
  const [cultes, passes] = await Promise.all([store.cultes(auj), store.cultesPasses(auj, 8)]);
  const resume = await store.resumeAnnonces(cultes.map(c => c.id));
  const now = Date.now();
  const parDate = {};
  cultes.forEach(c => { (parDate[c.date_culte] ??= []).push(c); });
  const carte = c => {
    const a = resume.filter(x => x.culte_id === c.id);
    const aValider = a.filter(x => x.statut === 'soumise').length;
    const supports = a.filter(x => x.support === 'attendu' || x.support === 'recu').length;
    const ouvert = now <= Date.parse(c.annonces_cloture) && c.statut !== 'annule';
    return `<div class="culte ${c.statut}">
      <div class="culte-h"><div><h3>${esc(libelleCulte(c, etat.types))}</h3>
        <div class="heures">${hFr(c.heure_debut)}${c.heure_fin ? ' – ' + hFr(c.heure_fin) : ''}${c.theme ? ' · ' + esc(c.theme) : ''}</div></div>
        ${c.statut === 'en_cours' ? '<span class="pastille rouge pulse">En direct</span>' : c.statut === 'annule' ? '<span class="pastille">Annulé</span>' : c.statut === 'termine' ? '<span class="pastille vert">Terminé</span>' : ''}</div>
      <div class="puces">
        <span class="puce ${ouvert ? 'ok' : ''}">Annonces ${ouvert ? 'ouvertes jusqu’au ' + quandFr(c.annonces_cloture) : 'fermées'}</span>
        ${voitAnnonces() ? `<span class="puce">${a.length} annonce${a.length > 1 ? 's' : ''}</span>` : ''}
        ${voitAnnonces() && aValider ? `<span class="puce alerte">${aValider} à valider</span>` : ''}
        ${c.valide_gestion_le && c.valide_ministre_le ? '<span class="puce ok">Conducteur validé</span>' : `<span class="puce">Conducteur : ${c.valide_gestion_le ? 'validé gestion, attend le ministre' : 'à valider'}</span>`}
        ${voitAnnonces() && supports ? `<span class="puce or">${supports} support${supports > 1 ? 's' : ''} à traiter</span>` : ''}
      </div>
      <div class="culte-b"><a class="btn petit" href="#/culte/${c.id}">Conducteur</a>
        <a class="btn petit secondaire" href="#/culte/${c.id}/annonces">Annonces</a>
        <a class="btn petit ${c.statut === 'en_cours' ? 'rouge' : 'secondaire'}" href="#/culte/${c.id}/direct">Direct</a></div></div>`;
  };
  vue.innerHTML = entete('Cultes', 'PROCHAINS CULTES', estEquipe()
    ? `<button class="btn" data-act="preparer-mois">Préparer le mois</button><button class="btn secondaire" data-act="ajout-dimanche">+ Cultes du dimanche</button><a class="btn secondaire" href="#/nouveau">+ Culte spécial</a>` : '')
    + `<form id="f-dim" class="carte ligne" hidden>
        <label>Dimanche du<input type="date" name="d" value="${prochainDimanche()}" required></label>
        <label class="check"><input type="checkbox" name="mer" checked> avec le mercredi précédent</label>
        <button class="btn">Créer les cultes</button></form>`
    + (cultes.length ? Object.entries(parDate).map(([d, l]) => `<h2 class="jour">${dateFr(d)}</h2><div class="grille-cultes">${l.map(carte).join('')}</div>`).join('')
      : `<div class="carte vide"><p>Aucun culte à venir.</p>${estEquipe() ? '<p>Commence par « + Cultes du dimanche ».</p>' : ''}</div>`)
    + (passes.length ? `<details class="passes"><summary>Cultes passés</summary><ul class="liste">${passes.map(c => `<li><a href="#/culte/${c.id}/direct">${dateFr(c.date_culte)} — ${esc(libelleCulte(c, etat.types))}</a> <span class="muet">${c.statut === 'termine' ? 'terminé' : ''}</span></li>`).join('')}</ul></details>` : '');
  const f = vue.querySelector('#f-dim');
  if (f) f.onsubmit = async e => {
    e.preventDefault();
    const d = f.d.value; const t = code => etat.types.find(x => x.code === code);
    const liste = [['dim1', d], ['dim2', d]];
    if (f.mer.checked) { const m = dateLocale(d); m.setDate(m.getDate() - 4); liste.unshift(['mercredi', isoDate(m)]); }
    const ok = await action(async () => {
      for (const [code, date] of liste) {
        await store.creerCulte({ type_code: code, date_culte: date, heure_debut: t(code).heure_debut, heure_fin: t(code).heure_fin });
      }
    }, `${liste.length} cultes créés.`);
    if (ok) router();
  };
}

// ---------------------------------------------------------------- nouveau culte
function vueNouveau() {
  const types = etat.types;
  vue.innerHTML = `<div class="carte etroite">${entete('Calendrier', 'NOUVEAU CULTE')}
  <form id="f-nv" class="formulaire">
    <label>Type de culte<select name="type">${types.map(t => `<option value="${t.code}">${esc(t.libelle)}</option>`).join('')}</select></label>
    <label id="l-titre" hidden>Nom du culte spécial<input name="titre" maxlength="120" placeholder="Ex. Culte de Noël, Pâques, Traversée…"></label>
    <div class="deux"><label>Date<input type="date" name="date" required value="${prochainDimanche()}"></label>
      <label id="l-base" hidden>Partir du timing de<select name="base"><option value="">— Timing vide —</option>${types.filter(t => t.code !== 'special').map(t => `<option value="${t.code}">${esc(t.libelle)}</option>`).join('')}</select></label></div>
    <div class="deux"><label>Début<input type="time" name="debut" required></label><label>Fin prévue<input type="time" name="fin"></label></div>
    <div class="deux"><label>Dirigeant du culte<input name="dirigeant" maxlength="120"></label><label>Prédicateur<input name="orateur" maxlength="120"></label></div>
    <div class="deux"><label>Thème<input name="theme" maxlength="200"></label><label>Référence biblique<input name="reference" maxlength="120" placeholder="Ex. 2 Timothée 2 : 20-21"></label></div>
    <p class="aide">Le dépôt des annonces fermera automatiquement 3 jours avant, à 23h59.</p>
    <button class="btn">Créer le culte</button>
  </form></div>`;
  const f = vue.querySelector('#f-nv');
  const majType = () => {
    const t = types.find(x => x.code === f.type.value); const sp = t.code === 'special';
    vue.querySelector('#l-titre').hidden = !sp; vue.querySelector('#l-base').hidden = !sp;
    f.titre.required = sp;
    if (t.heure_debut) f.debut.value = t.heure_debut.slice(0, 5);
    if (t.heure_fin) f.fin.value = t.heure_fin.slice(0, 5);
  };
  f.type.onchange = majType; majType();
  f.onsubmit = async e => {
    e.preventDefault();
    let cree;
    const ok = await action(async () => {
      cree = await store.creerCulte({
        type_code: f.type.value, titre: f.titre.value.trim() || null, date_culte: f.date.value,
        heure_debut: f.debut.value + ':00', heure_fin: f.fin.value ? f.fin.value + ':00' : null,
        theme: f.theme.value.trim() || null, orateur: f.orateur.value.trim() || null,
        dirigeant: f.dirigeant.value.trim() || null, reference_biblique: f.reference.value.trim() || null,
      });
      if (f.type.value === 'special' && f.base.value) await store.copierTiming(cree.id, f.base.value);
    }, 'Culte créé.');
    if (ok) location.hash = `#/culte/${cree.id}`;
  };
}

// ---------------------------------------------------------------- page d'un culte
async function vueCulte(id, onglet) {
  const c = await store.culte(id);
  if (!c) throw new Error('Ce culte est introuvable.');
  const tete = `<a class="retour" href="#/">← Tous les cultes</a>
    ${entete(dateFr(c.date_culte, { annee: true }), esc(libelleCulte(c, etat.types)).toUpperCase(),
      estEquipe() && onglet !== 'direct' ? `<button class="btn secondaire petit" data-act="edit-culte">Modifier le culte</button>` : '')}
    <div class="infos">${hFr(c.heure_debut)}${c.heure_fin ? ' – ' + hFr(c.heure_fin) : ''}
      ${c.dirigeant ? `<span>Dirigeant : <b>${esc(c.dirigeant)}</b></span>` : ''}${c.orateur ? `<span>Prédicateur : <b>${esc(c.orateur)}</b></span>` : ''}
      ${c.theme ? `<span>Thème : <b>${esc(c.theme)}</b></span>` : ''}${c.reference_biblique ? `<span>Référence : <b>${esc(c.reference_biblique)}</b></span>` : ''}
      <span>Annonces : ${Date.now() <= Date.parse(c.annonces_cloture) ? 'ouvertes jusqu’au ' : 'fermées depuis le '}${quandFr(c.annonces_cloture)}</span>
      ${c.statut === 'annule' ? '<span class="pastille">Culte annulé</span>' : ''}</div>
    ${estEquipe() ? formCulte(c) : ''}
    <nav class="onglets">${[['timing', 'Conducteur'], ['annonces', 'Annonces'], ['direct', 'Direct'], ...(voitService() ? [['service', 'Service']] : [])].map(([k, l]) =>
      `<a href="#/culte/${id}${k === 'timing' ? '' : '/' + k}" class="${onglet === k ? 'actif' : ''}">${l}</a>`).join('')}</nav>
    <div id="contenu"></div>`;
  vue.innerHTML = tete;
  lierFormCulte(c);
  const zone = vue.querySelector('#contenu');
  if (onglet === 'annonces') await ongletAnnonces(c, zone);
  else if (onglet === 'direct') await ongletDirect(c, zone);
  else if (onglet === 'service' && voitService()) await ongletService(c, zone);
  else await ongletTiming(c, zone);
}

function formCulte(c) {
  const cl = new Date(c.annonces_cloture);
  const local = new Date(cl.getTime() - cl.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  return `<form id="f-culte" class="carte formulaire" hidden>
    <div class="deux"><label>Nom (culte spécial)<input name="titre" value="${esc(c.titre ?? '')}" maxlength="120"></label>
      <label>Date<input type="date" name="date" value="${c.date_culte}" required></label></div>
    <div class="deux"><label>Début<input type="time" name="debut" value="${c.heure_debut.slice(0, 5)}" required></label>
      <label>Fin prévue<input type="time" name="fin" value="${(c.heure_fin ?? '').slice(0, 5)}"></label></div>
    <div class="deux"><label>Dirigeant du culte<input name="dirigeant" value="${esc(c.dirigeant ?? '')}"></label><label>Prédicateur<input name="orateur" value="${esc(c.orateur ?? '')}"></label></div>
    <div class="deux"><label>Thème<input name="theme" value="${esc(c.theme ?? '')}"></label><label>Référence biblique<input name="reference" value="${esc(c.reference_biblique ?? '')}"></label></div>
    <label class="check"><input type="checkbox" name="manuelle" ${c.cloture_manuelle ? 'checked' : ''}> Fixer moi-même la clôture des annonces</label>
    <label id="l-cl" ${c.cloture_manuelle ? '' : 'hidden'}>Clôture des annonces<input type="datetime-local" name="cloture" value="${local}"></label>
    <div class="actions-form"><button class="btn">Enregistrer</button>
      <button type="button" class="btn secondaire" data-act="annuler-culte">${c.statut === 'annule' ? 'Rétablir le culte' : 'Annuler ce culte'}</button>
      <button type="button" class="btn danger" data-act="supprimer-culte">Supprimer</button></div>
  </form>`;
}
function lierFormCulte(c) {
  const f = vue.querySelector('#f-culte'); if (!f) return;
  f.manuelle.onchange = () => { vue.querySelector('#l-cl').hidden = !f.manuelle.checked; };
  f.onsubmit = async e => {
    e.preventDefault();
    const patch = {
      titre: f.titre.value.trim() || null, date_culte: f.date.value, heure_debut: f.debut.value + ':00',
      heure_fin: f.fin.value ? f.fin.value + ':00' : null, theme: f.theme.value.trim() || null,
      orateur: f.orateur.value.trim() || null, cloture_manuelle: f.manuelle.checked,
      dirigeant: f.dirigeant.value.trim() || null, reference_biblique: f.reference.value.trim() || null,
    };
    if (f.manuelle.checked) patch.annonces_cloture = new Date(f.cloture.value).toISOString();
    if (await action(() => store.majCulte(c.id, patch), 'Culte mis à jour.')) router();
  };
  vue.querySelector('[data-act=annuler-culte]').onclick = async () => {
    const st = c.statut === 'annule' ? 'prevu' : 'annule';
    if (st === 'annule' && !await confirmer('Annuler ce culte ? Le dépôt d’annonces sera fermé.')) return;
    if (await action(() => store.majCulte(c.id, { statut: st }))) router();
  };
  vue.querySelector('[data-act=supprimer-culte]').onclick = async () => {
    if (!await confirmer('Supprimer définitivement ce culte, son timing et ses annonces ?')) return;
    if (await action(() => store.supprimerCulte(c.id), 'Culte supprimé.')) location.hash = '#/';
  };
}

// ---------------------------------------------------------------- onglet timing (conducteur)
function finItem(i) { return hm(i.heure_prevue) + i.duree_min; }
const hLong = t => { const m = typeof t === 'number' ? t : hm(t); return `${String(Math.floor(m / 60)).padStart(2, '0')} h ${String(m % 60).padStart(2, '0')}`; };
const signature = (nom, le) => nom ? `${esc(nom)} — ${quandFr(le)}` : '';

function blocAnnoncesDuJour(validees) {
  const col = (qui, titre) => {
    const l = validees.filter(a => (a.lue_par ?? 'dirigeant') === qui);
    return `<div class="col-annonces"><h4>${titre}</h4>${l.length ? `<ul>${l.map(a => `<li>${esc(a.titre)}</li>`).join('')}</ul>` : '<p class="muet">Aucune annonce validée.</p>'}</div>`;
  };
  return `<section class="annonces-jour"><h3>Annonces du jour</h3><div class="deux">${col('pasteur', 'Annonces du pasteur')}${col('dirigeant', 'Annonces du dirigeant')}</div></section>`;
}

async function ongletTiming(c, zone) {
  const [items, annonces] = await Promise.all([store.timing(c.id), store.annonces(c.id)]);
  const validees = annonces.filter(a => a.statut === 'validee');
  const edit = estEquipe();
  const debut = items.length ? Math.min(...items.map(i => hm(i.heure_prevue))) : null;
  const fin = items.length ? Math.max(...items.map(finItem)) : null;
  const finPrevue = hm(c.heure_fin);
  const ecart = fin != null && finPrevue != null ? fin - finPrevue : null;
  const total = items.reduce((s, i) => s + i.duree_min, 0);
  const facultatifs = items.filter(i => i.facultatif);
  const etatFin = ecart == null ? '' : ecart > 0
    ? `<span class="pastille rouge">Dépasse de ${ecart} min</span>` : ecart < 0 ? `<span class="pastille or">Finit ${-ecart} min plus tôt</span>` : `<span class="pastille vert">Finit à l’heure</span>`;
  const badgeFac = i => i.facultatif ? ' <span class="puce or">Facultatif</span>' : '';

  const ligne = (i, k) => {
    if (!edit) return `<tr class="${i.facultatif ? 'fac' : ''}"><td class="h">${hFr(i.heure_prevue)}</td><td><b>${esc(i.moment)}</b>${badgeFac(i)}${i.notes ? `<div class="muet">${esc(i.notes)}</div>` : ''}</td><td>${i.duree_min} min</td><td>${esc(i.intervenant ?? '')}</td></tr>`;
    return `<tr data-id="${i.id}" class="${i.facultatif ? 'fac' : ''}">
      <td class="h"><input type="time" data-champ="heure_prevue" value="${i.heure_prevue.slice(0, 5)}"></td>
      <td><input data-champ="moment" value="${esc(i.moment)}" class="gras"><input data-champ="notes" value="${esc(i.notes ?? '')}" placeholder="Notes" class="note">
        ${i.facultatif ? `<div class="fac-outils"><span class="puce or">Créneau facultatif</span> <button class="lien" data-act="retirer-fac" data-k="${k}">Retirer et avancer la suite</button></div>` : ''}</td>
      <td class="d"><input type="number" min="0" max="300" data-champ="duree_min" value="${i.duree_min}"> min</td>
      <td><input data-champ="intervenant" value="${esc(i.intervenant ?? '')}"></td>
      <td class="outils"><button data-act="monter" data-k="${k}" title="Monter" ${k === 0 ? 'disabled' : ''}>↑</button><button data-act="descendre" data-k="${k}" title="Descendre" ${k === items.length - 1 ? 'disabled' : ''}>↓</button><button data-act="inserer" data-k="${k}" title="Ajouter un moment après">+</button><button data-act="suppr-item" data-id="${i.id}" title="Supprimer" class="x">✕</button></td></tr>`;
  };

  const carteValidation = (qui, titre, nom, le, peut) => `<div class="validation ${nom ? 'ok' : ''}">
      <small>${titre}</small>
      <b>${nom ? 'Validé' : 'À valider'}</b>
      <span class="muet">${nom ? signature(nom, le) : 'En attente de signature'}</span>
      ${peut ? (nom ? `<button class="lien" data-act="devalider" data-qui="${qui}">Retirer la validation</button>`
                    : `<button class="btn petit" data-act="valider-cond" data-qui="${qui}">Valider le conducteur</button>`) : ''}
    </div>`;

  const lib = libelleCulte(c, etat.types);
  const impression = `<div class="impression">
    <div class="imp-tete"><b>CENTRE HESED MONTRÉAL · ÉGLISES VASES D’HONNEUR</b><h2>CONDUCTEUR DE CULTE</h2><div>${esc(lib.toUpperCase())}</div></div>
    <table class="imp-infos"><tr><td><small>Date</small>${dateFr(c.date_culte, { annee: true })}</td><td><small>Type de culte</small>${esc(lib)}</td></tr>
      <tr><td><small>Dirigeant du culte</small>${esc(c.dirigeant ?? '')}</td><td><small>Prédicateur</small>${esc(c.orateur ?? '')}</td></tr>
      <tr><td><small>Thème</small>${esc(c.theme ?? '')}</td><td><small>Référence biblique</small>${esc(c.reference_biblique ?? '')}</td></tr></table>
    <div class="imp-bande"><b>${esc(lib.toUpperCase())}</b><b>${debut != null ? `${hLong(debut)} – ${hLong(fin)} · ${Math.floor(total / 60)} h ${String(total % 60).padStart(2, '0')}` : ''}</b></div>
    <table class="imp-table"><thead><tr><th>Heure</th><th>Moment du culte</th><th>Durée</th><th>Responsable</th></tr></thead>
      <tbody>${items.map(i => `<tr><td><b>${hLong(i.heure_prevue)}</b></td><td>${i.facultatif ? `<b>${esc(i.moment)} — facultative</b>` : esc(i.moment)}</td><td>${i.duree_min} min</td><td>${esc(i.intervenant ?? '')}</td></tr>`).join('')}</tbody></table>
    <div class="imp-note">${facultatifs.length
      ? `<b>SANS ${esc(facultatifs.map(f => f.moment.toUpperCase()).join(', '))} : supprimer le créneau facultatif et avancer les séquences suivantes. Fin prévue : ${hLong(fin - facultatifs.reduce((s, f) => s + f.duree_min, 0))}.</b>`
      : `<b>FIN PRÉVUE : ${fin != null ? hLong(fin) : '—'} · Vérifier les responsables et les annonces avant validation du conducteur.</b>`}</div>
    ${blocAnnoncesDuJour(validees)}
    <div class="imp-valid"><div><small>Gestion de culte</small>${signature(c.valide_gestion_nom, c.valide_gestion_le) || '&nbsp;'}</div>
      <div><small>Ministre des cultes</small>${signature(c.valide_ministre_nom, c.valide_ministre_le) || '&nbsp;'}</div></div>
  </div>`;

  zone.innerHTML = `
    <div class="resume">
      <div><small>Début</small><b>${debut != null ? hFr(debut) : '—'}</b></div>
      <div><small>Fin d’après le conducteur</small><b>${fin != null ? hFr(fin) : '—'}</b></div>
      <div><small>Fin prévue du culte</small><b>${finPrevue != null ? hFr(finPrevue) : '—'}</b></div>
      <div><small>Durée totale</small><b>${Math.floor(total / 60)}h${String(total % 60).padStart(2, '0')}</b></div>
      <div class="etat-fin">${etatFin}</div>
    </div>
    ${facultatifs.length ? `<p class="aide">Sans ${esc(facultatifs.map(f => f.moment.toLowerCase()).join(', '))} : fin à ${hFr(fin - facultatifs.reduce((s, f) => s + f.duree_min, 0))}.</p>` : ''}
    ${edit ? `<div class="barre-outils">
      <button class="btn petit" data-act="recaler">Recaler les heures</button>
      <button class="btn petit secondaire" data-act="inserer" data-k="${items.length - 1}">+ Ajouter un moment</button>
      <span class="sep"></span>
      <select id="sel-gab"><option value="">Remplacer par un timing type…</option>${etat.types.filter(t => t.code !== 'special').map(t => `<option value="${t.code}">${esc(t.libelle)}</option>`).join('')}</select>
      <button class="btn petit secondaire" data-act="imprimer">Imprimer le conducteur</button></div>
      <p class="aide">Les modifications sont enregistrées dès que tu quittes un champ. « Recaler les heures » enchaîne les moments à partir du premier, selon leurs durées. Toute modification du déroulé annule les validations.</p>`
      : `<div class="barre-outils"><button class="btn petit secondaire" data-act="imprimer">Imprimer le conducteur</button></div>`}
    ${items.length ? `<table class="timing ${edit ? 'edit' : ''}"><thead><tr><th>Heure</th><th>Moment</th><th>Durée</th><th>Responsable</th>${edit ? '<th></th>' : ''}</tr></thead>
      <tbody>${items.map(ligne).join('')}</tbody>
      <tfoot><tr><td class="h">${fin != null ? hFr(fin) : ''}</td><td colspan="${edit ? 4 : 3}"><b>Fin du culte</b></td></tr></tfoot></table>`
      : `<div class="carte vide"><p>Ce culte n’a pas encore de conducteur.</p>${edit ? '<p>Choisis un timing type ci-dessus ou ajoute un moment.</p>' : ''}</div>`}
    ${blocAnnoncesDuJour(validees)}
    <section class="validations"><h3>Validation du conducteur</h3>
      <p class="aide">Vérifier les responsables et les annonces avant validation du conducteur.</p>
      <div class="deux">${carteValidation('gestion', 'Gestion de culte', c.valide_gestion_nom, c.valide_gestion_le, edit)}
        ${carteValidation('ministre', 'Ministre des cultes', c.valide_ministre_nom, c.valide_ministre_le, role() === 'admin')}</div></section>
    ${impression}`;

  zone.querySelectorAll('[data-act=imprimer]').forEach(b => b.onclick = () => { document.body.classList.add('impr-conducteur'); try { window.print(); } catch { toast('Impression indisponible ici.', 'err'); } setTimeout(() => document.body.classList.remove('impr-conducteur'), 500); });
  zone.querySelectorAll('[data-act=valider-cond],[data-act=devalider]').forEach(b => b.onclick = async () => {
    const valider = b.dataset.act === 'valider-cond';
    if (await action(() => store.validerConducteur(c.id, b.dataset.qui, valider), valider ? 'Conducteur validé.' : 'Validation retirée.')) router();
  });
  if (!edit) return;
  zone.querySelectorAll('[data-champ]').forEach(inp => inp.onchange = async () => {
    const id = inp.closest('tr').dataset.id; const ch = inp.dataset.champ;
    let v = inp.value;
    if (ch === 'heure_prevue') v = v + ':00';
    if (ch === 'duree_min') v = Math.max(0, parseInt(v || '0', 10));
    if (ch === 'notes' || ch === 'intervenant') v = v.trim() || null;
    if (ch === 'moment' && !v.trim()) return toast('Le moment doit avoir un nom.', 'err');
    await action(() => store.majItem(id, { [ch]: v }));
    if (ch !== 'notes') router();
  });
  const sauverOrdre = async liste => {
    await action(() => store.majItems(liste.map((i, k) => ({ ...i, ordre: k + 1 }))));
    router();
  };
  zone.querySelectorAll('[data-act=monter],[data-act=descendre]').forEach(b => b.onclick = () => {
    const k = +b.dataset.k; const j = b.dataset.act === 'monter' ? k - 1 : k + 1;
    const l = [...items];[l[k], l[j]] = [l[j], l[k]];
    // l'heure suit la position : on échange aussi les heures prévues
    const hk = l[k].heure_prevue; l[k] = { ...l[k], heure_prevue: l[j].heure_prevue }; l[j] = { ...l[j], heure_prevue: hk };
    sauverOrdre(l);
  });
  zone.querySelectorAll('[data-act=inserer]').forEach(b => b.onclick = async () => {
    const k = +b.dataset.k; const prec = items[k];
    const heure = prec ? versHeure(finItem(prec)) : c.heure_debut;
    const nv = { culte_id: c.id, ordre: (prec?.ordre ?? 0) + 1, heure_prevue: heure, duree_min: 5, moment: 'Nouveau moment' };
    const apres = items.slice(k + 1).map(i => ({ ...i, ordre: i.ordre + 1 }));
    await action(async () => { if (apres.length) await store.majItems(apres); await store.ajouterItem(nv); });
    router();
  });
  zone.querySelectorAll('[data-act=retirer-fac]').forEach(b => b.onclick = async () => {
    const k = +b.dataset.k; const it = items[k];
    if (!await confirmer(`Retirer « ${it.moment} » et avancer la suite de ${it.duree_min} min ?`)) return;
    const apres = items.slice(k + 1).map(i => ({ ...i, ordre: i.ordre - 1, heure_prevue: versHeure(hm(i.heure_prevue) - it.duree_min) }));
    await action(async () => { await store.supprimerItem(it.id); if (apres.length) await store.majItems(apres); }, 'Créneau retiré, la suite est avancée.');
    router();
  });
  zone.querySelectorAll('[data-act=suppr-item]').forEach(b => b.onclick = async () => {
    if (!await confirmer('Supprimer ce moment du conducteur ?')) return;
    await action(() => store.supprimerItem(b.dataset.id)); router();
  });
  zone.querySelector('[data-act=recaler]').onclick = async () => {
    if (!items.length) return;
    let t = hm(items[0].heure_prevue);
    const l = items.map((i, k) => { const r = { ...i, ordre: k + 1, heure_prevue: versHeure(t) }; t += i.duree_min; return r; });
    await action(() => store.majItems(l), 'Heures recalées.'); router();
  };
  zone.querySelector('#sel-gab').onchange = async e => {
    const code = e.target.value; if (!code) return;
    const libT = etat.types.find(t => t.code === code).libelle;
    if (!await confirmer(`Remplacer tout le conducteur par celui de « ${libT} », recalé sur ${hFr(c.heure_debut)} ?`)) { e.target.value = ''; return; }
    await action(() => store.copierTiming(c.id, code), 'Conducteur remplacé.'); router();
  };
}

// ---------------------------------------------------------------- onglet annonces
async function ongletAnnonces(c, zone) {
  const liste = await store.annonces(c.id);
  const deps = estEquipe() ? await store.departements() : [];
  const ouvert = Date.now() <= Date.parse(c.annonces_cloture);
  const lienDepot = location.href.split('#')[0] + '#/deposer';
  const ordre = { soumise: 0, validee: 1, refusee: 2 };
  liste.sort((a, b) => ordre[a.statut] - ordre[b.statut] || a.depose_le.localeCompare(b.depose_le));
  const nb = s => liste.filter(a => a.statut === s).length;
  const supportsATraiter = liste.filter(a => a.statut !== 'refusee' && (a.support === 'attendu' || a.support === 'recu')).length;

  const carte = a => `<article class="annonce ${a.statut}" data-id="${a.id}">
    <header><h3>${esc(a.titre)}</h3><div class="puces">
      <span class="puce ${a.statut === 'validee' ? 'ok' : a.statut === 'refusee' ? 'rouge' : 'alerte'}">${STATUTS[a.statut]}</span>
      ${a.support !== 'aucun' ? `<span class="puce ${a.support === 'valide' ? 'ok' : a.support === 'refuse' ? 'rouge' : 'or'}">${SUPPORTS[a.support]}</span>` : ''}
      ${a.statut === 'validee' ? `<span class="puce">${a.lue_par === 'pasteur' ? 'Annonce du pasteur' : 'Annonce du dirigeant'}</span>` : ''}
      ${a.hors_delai ? '<span class="puce">Ajoutée après la clôture</span>' : ''}</div></header>
    <p class="texte">${esc(a.texte)}</p>
    ${a.support_description ? `<p class="muet">Support : ${esc(a.support_description)}</p>` : ''}
    ${voitAnnonces() ? `<p class="meta">${esc(a.departement)} · ${esc(a.demandeur_nom)} (${esc(a.demandeur_contact)}) · déposée le ${quandFr(a.depose_le)}</p>` : `<p class="meta">${esc(a.departement)}</p>`}
    ${a.commentaire_gestion ? `<p class="commentaire"><b>Gestion :</b> ${esc(a.commentaire_gestion)}</p>` : ''}
    ${estEquipe() ? `<div class="actions-annonce">
      ${a.statut !== 'validee' ? '<button class="btn petit" data-act="valider">Valider</button>' : ''}
      ${a.statut !== 'refusee' ? '<button class="btn petit secondaire" data-act="refuser">Refuser</button>' : ''}
      ${a.statut !== 'soumise' ? '<button class="btn petit secondaire" data-act="attente">Remettre à valider</button>' : ''}
      <select data-act="lue-par" title="Qui lit cette annonce ?"><option value="dirigeant" ${a.lue_par !== 'pasteur' ? 'selected' : ''}>Lue par le dirigeant</option><option value="pasteur" ${a.lue_par === 'pasteur' ? 'selected' : ''}>Lue par le pasteur</option></select>
      <select data-act="support">${Object.entries(SUPPORTS).map(([k, l]) => `<option value="${k}" ${a.support === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="lien" data-act="commenter">Commenter</button><button class="lien" data-act="modifier">Modifier</button><button class="lien danger" data-act="supprimer">Supprimer</button>
    </div>` : ''}</article>`;

  zone.innerHTML = `
    ${voitAnnonces() ? `<div class="resume">
      <div><small>À valider</small><b>${nb('soumise')}</b></div><div><small>Validées</small><b>${nb('validee')}</b></div>
      <div><small>Refusées</small><b>${nb('refusee')}</b></div><div><small>Supports à traiter</small><b>${supportsATraiter}</b></div>
      <div class="etat-fin">${ouvert ? `<span class="pastille vert">Dépôt ouvert</span>` : '<span class="pastille">Dépôt fermé</span>'}</div></div>` : ''}
    <div class="barre-outils">
      ${estEquipe() ? '<button class="btn petit" data-act="ajouter">+ Ajouter une annonce</button>' : ''}
      ${nb('validee') ? '<button class="btn petit secondaire" data-act="copier">Copier les annonces validées</button>' : ''}
      ${voitAnnonces() ? `<button class="btn petit secondaire" data-act="lien">Copier le lien de dépôt</button>` : ''}
    </div>
    ${estEquipe() ? `<form id="f-aj" class="carte formulaire" hidden><h3>Ajouter une annonce ${ouvert ? '' : '(après la clôture)'}</h3>
      <label>Titre<input name="titre" required minlength="2" maxlength="150"></label>
      <label>Texte<textarea name="texte" required minlength="2" maxlength="3000" rows="4"></textarea></label>
      <div class="deux"><label>Département<input name="dep" required list="deps" maxlength="150"></label>
        <label>Demandeur<input name="nom" required minlength="2" maxlength="120" value="${esc(etat.profil?.nom || 'Ministère du culte')}"></label></div>
      <datalist id="deps">${deps.map(d => `<option value="${esc(d.nom)}">`).join('')}</datalist>
      <div class="deux"><label>Contact<input name="contact" required minlength="3" maxlength="150" value="${esc(etat.profil?.email ?? '')}"></label>
        <label>Support<select name="support">${Object.entries(SUPPORTS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label></div>
      <div class="deux"><label>Lue par<select name="lue"><option value="dirigeant">Le dirigeant</option><option value="pasteur">Le pasteur</option></select></label>
        <label class="check"><input type="checkbox" name="valider" checked> Valider directement</label></div>
      <button class="btn">Ajouter</button></form>` : ''}
    ${liste.length ? `<div class="annonces">${liste.map(carte).join('')}</div>`
      : `<div class="carte vide"><p>${voitAnnonces() ? 'Aucune annonce déposée pour ce culte.' : 'Aucune annonce validée pour ce culte.'}</p></div>`}`;

  const btn = s => zone.querySelector(`[data-act=${s}]`);
  btn('lien') && (btn('lien').onclick = () => navigator.clipboard.writeText(lienDepot).then(() => toast('Lien copié : ' + lienDepot)));
  btn('copier') && (btn('copier').onclick = () => {
    const ligneA = (a, k) => `${k + 1}. ${a.titre} (${a.departement})\n${a.texte}${a.support !== 'aucun' ? `\n[${SUPPORTS[a.support]}${a.support_description ? ' : ' + a.support_description : ''}]` : ''}`;
    const val = liste.filter(a => a.statut === 'validee');
    const groupe = (qui, t) => { const l = val.filter(a => (a.lue_par ?? 'dirigeant') === qui); return l.length ? `${t}\n\n${l.map(ligneA).join('\n\n')}` : ''; };
    const txt = `ANNONCES DU JOUR — ${libelleCulte(c, etat.types)}, ${dateFr(c.date_culte)}\n\n` + [groupe('pasteur', 'ANNONCES DU PASTEUR'), groupe('dirigeant', 'ANNONCES DU DIRIGEANT')].filter(Boolean).join('\n\n');
    navigator.clipboard.writeText(txt).then(() => toast('Annonces validées copiées.'), () => toast('Copie impossible.', 'err'));
  });
  if (!estEquipe()) return;
  btn('ajouter').onclick = () => { const f = zone.querySelector('#f-aj'); f.hidden = !f.hidden; };
  zone.querySelector('#f-aj').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    const ok = await action(() => store.ajouterAnnonce({
      culte_id: c.id, titre: f.titre.value.trim(), texte: f.texte.value.trim(), departement: f.dep.value.trim(),
      demandeur_nom: f.nom.value.trim(), demandeur_contact: f.contact.value.trim(), support: f.support.value,
      statut: f.valider.checked ? 'validee' : 'soumise', lue_par: f.lue.value,
    }), 'Annonce ajoutée.');
    if (ok) router();
  };
  zone.querySelectorAll('.annonce').forEach(art => {
    const id = art.dataset.id; const a = liste.find(x => x.id === id);
    const maj = async (patch, msg) => { if (await action(() => store.majAnnonce(id, patch), msg)) router(); };
    const q = s => art.querySelector(`[data-act=${s}]`);
    q('valider') && (q('valider').onclick = () => maj({ statut: 'validee' }, 'Annonce validée.'));
    q('refuser') && (q('refuser').onclick = async () => {
      const m = await saisir('Motif du refus (visible par la gestion et la communication) :', a.commentaire_gestion ?? '');
      if (m !== null) maj({ statut: 'refusee', commentaire_gestion: m.trim() || null }, 'Annonce refusée.');
    });
    q('attente') && (q('attente').onclick = () => maj({ statut: 'soumise' }));
    q('support').onchange = e => maj({ support: e.target.value }, 'Support mis à jour.');
    q('lue-par').onchange = e => maj({ lue_par: e.target.value }, e.target.value === 'pasteur' ? 'Classée dans les annonces du pasteur.' : 'Classée dans les annonces du dirigeant.');
    q('commenter').onclick = async () => {
      const m = await saisir('Commentaire de la gestion :', a.commentaire_gestion ?? '');
      if (m !== null) maj({ commentaire_gestion: m.trim() || null });
    };
    q('modifier').onclick = () => {
      art.querySelector('.texte').outerHTML = `<form class="formulaire edit-annonce"><input name="titre" value="${esc(a.titre)}" maxlength="150" required>
        <textarea name="texte" rows="5" maxlength="3000" required>${esc(a.texte)}</textarea>
        <div class="actions-form"><button class="btn petit">Enregistrer</button><button type="button" class="btn petit secondaire" data-act="annuler-edit">Annuler</button></div></form>`;
      const f = art.querySelector('.edit-annonce');
      f.onsubmit = e => { e.preventDefault(); maj({ titre: f.titre.value.trim(), texte: f.texte.value.trim() }, 'Annonce modifiée.'); };
      f.querySelector('[data-act=annuler-edit]').onclick = () => router();
    };
    q('supprimer').onclick = async () => { if (await confirmer('Supprimer cette annonce ?')) action(() => store.supprimerAnnonce(id), 'Annonce supprimée.').then(router); };
  });
}

// ---------------------------------------------------------------- onglet direct
async function ongletDirect(c0, zone) {
  let c = c0, items = [];
  const charger = async () => { [c, items] = await Promise.all([store.culte(c0.id), store.timing(c0.id)]); dessiner(); };
  const pilote = estEquipe();

  function dessiner() {
    const cur = items.find(i => i.id === c.direct_item_id);
    const k = cur ? items.indexOf(cur) : -1;
    const suivant = k >= 0 ? items[k + 1] : items[0];
    const finPrevue = c.heure_fin ? hm(c.heure_fin) : (items.length ? Math.max(...items.map(finItem)) : null);

    let centre;
    if (c.statut === 'termine') {
      const debut = items.find(i => i.debut_reel); const finR = [...items].reverse().find(i => i.fin_reel);
      const lignes = items.map(i => {
        const prevu = instant(c.date_culte, i.heure_prevue);
        const ecartDebut = i.debut_reel ? (Date.parse(i.debut_reel) - prevu) / 6e4 : null;
        const dureeReelle = i.debut_reel && i.fin_reel ? (Date.parse(i.fin_reel) - Date.parse(i.debut_reel)) / 6e4 : null;
        return `<tr><td>${esc(i.moment)}</td><td class="h">${hFr(i.heure_prevue)}</td><td class="h">${i.debut_reel ? hFr(new Date(i.debut_reel).getHours() * 60 + new Date(i.debut_reel).getMinutes()) : '—'}</td>
          <td class="${ecartDebut > 2 ? 'rouge' : ''}">${ecartDebut == null ? 'non fait' : Math.abs(ecartDebut) > 240 ? 'hors du jour' : ecartFr(ecartDebut)}</td>
          <td>${i.duree_min} min</td><td class="${dureeReelle != null && dureeReelle - i.duree_min > 2 ? 'rouge' : ''}">${dureeReelle != null ? Math.round(dureeReelle) + ' min' : '—'}</td></tr>`;
      }).join('');
      const finReelle = finR ? new Date(finR.fin_reel) : null;
      const ecartFin = finReelle && finPrevue != null ? (finReelle.getHours() * 60 + finReelle.getMinutes()) - finPrevue : null;
      centre = `<div class="direct-fin"><span class="tag">Culte terminé</span>
        <div class="resume"><div><small>Début réel</small><b>${debut ? hFr(new Date(debut.debut_reel).getHours() * 60 + new Date(debut.debut_reel).getMinutes()) : '—'}</b></div>
        <div><small>Fin réelle</small><b>${finReelle ? hFr(finReelle.getHours() * 60 + finReelle.getMinutes()) : '—'}</b></div>
        <div><small>Fin prévue</small><b>${finPrevue != null ? hFr(finPrevue) : '—'}</b></div>
        <div class="etat-fin">${ecartFin == null ? '' : ecartFin > 0 ? `<span class="pastille rouge">Dépassement : ${ecartFin} min</span>` : '<span class="pastille vert">Fin à l’heure</span>'}</div></div>
        <p class="aide">Jalon 6 : ces écarts sont à reporter dans le rapport du culte.</p>
        <table class="timing"><thead><tr><th>Moment</th><th>Prévu</th><th>Réel</th><th>Écart au début</th><th>Durée prévue</th><th>Durée réelle</th></tr></thead><tbody>${lignes}</tbody></table>
        ${pilote ? '<p><button class="btn secondaire petit" data-act="reinit">Réinitialiser le direct</button></p>' : ''}</div>`;
    } else if (!cur) {
      centre = `<div class="ecran attente"><div class="script">Le culte n’a pas commencé</div>
        <div class="grand">${items[0] ? esc(items[0].moment) : 'Aucun timing'}</div>
        <div class="sous-titre">${items[0] ? 'prévu à ' + hFr(items[0].heure_prevue) : ''}</div>
        <div class="horloge" id="horloge"></div>
        ${pilote && items[0] ? `<button class="btn gros" data-act="go" data-id="${items[0].id}">▶ Donner le top : ${esc(items[0].moment)}</button>` : ''}</div>`;
    } else {
      centre = `<div class="ecran" id="ecran">
        <div class="ligne-haut"><span class="pastille rouge pulse">En direct</span><span id="horloge" class="horloge petite"></span>
          <button class="lien clair" data-act="plein">Plein écran</button></div>
        <div class="script">Moment ${k + 1} sur ${items.length}</div>
        <div class="grand">${esc(cur.moment)}</div>
        <div class="sous-titre">${esc(cur.intervenant ?? '')} · ${cur.duree_min} min prévues</div>
        <div class="chrono" id="chrono">—</div>
        <div class="barre"><div id="progres"></div></div>
        <div class="infos-direct"><div><small>Début de ce moment</small><b id="ecart-debut"></b></div>
          <div><small>Fin projetée du culte</small><b id="fin-proj"></b></div>
          <div><small>Ensuite</small><b>${suivant ? esc(suivant.moment) + ' · ' + suivant.duree_min + ' min' : 'Fin du culte'}</b></div></div>
        ${pilote ? `<div class="pilotage">${suivant ? `<button class="btn gros" data-act="go" data-id="${suivant.id}">Moment suivant ▶</button>` : ''}
          <button class="btn gros secondaire" data-act="fin">■ Terminer le culte</button></div>` : ''}
      </div>`;
    }

    const liste = items.length && c.statut !== 'termine' ? `<ol class="deroule">${items.map(i => {
      const fait = i.fin_reel && i.id !== c.direct_item_id; const actif = i.id === c.direct_item_id;
      return `<li class="${fait ? 'fait' : ''} ${actif ? 'actif' : ''}"><span class="h">${hFr(i.heure_prevue)}</span>
        <span class="m">${esc(i.moment)} <small>${i.duree_min} min · ${esc(i.intervenant ?? '')}</small></span>
        ${pilote && !actif ? `<button class="lien" data-act="go" data-id="${i.id}">Démarrer</button>` : ''}</li>`;
    }).join('')}</ol>` : '';
    zone.innerHTML = centre + liste;

    zone.querySelectorAll('[data-act=go]').forEach(b => b.onclick = () => action(() => store.demarrer(b.dataset.id)).then(charger));
    zone.querySelector('[data-act=fin]')?.addEventListener('click', async () => { if (await confirmer('Terminer le culte maintenant ?')) action(() => store.terminer(c.id)).then(charger); });
    zone.querySelector('[data-act=reinit]')?.addEventListener('click', async () => { if (await confirmer('Effacer les heures réelles et recommencer ?')) action(() => store.reinitialiser(c.id)).then(charger); });
    zone.querySelector('[data-act=plein]')?.addEventListener('click', () => { const e = zone.querySelector('#ecran'); document.fullscreenElement ? document.exitFullscreen() : e.requestFullscreen?.(); });
    tic();
  }

  function tic() {
    const now = Date.now();
    const h = zone.querySelector('#horloge');
    if (h) h.textContent = (d => [d.getHours(), d.getMinutes(), d.getSeconds()].map(x => String(x).padStart(2, '0')).join(':'))(new Date(now));
    const cur = items.find(i => i.id === c.direct_item_id);
    if (!cur || !cur.debut_reel) return;
    const ecoule = (now - Date.parse(cur.debut_reel)) / 1000;
    const reste = cur.duree_min * 60 - ecoule;
    const el = zone.querySelector('#chrono');
    if (el) { el.textContent = reste >= 0 ? chrono(reste) : '+' + chrono(-reste); el.className = 'chrono ' + (reste < 0 ? 'depasse' : reste < 60 ? 'bientot' : ''); }
    const p = zone.querySelector('#progres');
    if (p) { p.style.width = Math.min(100, (ecoule / Math.max(1, cur.duree_min * 60)) * 100) + '%'; p.className = reste < 0 ? 'depasse' : ''; }
    const ed = zone.querySelector('#ecart-debut');
    if (ed) {
      const e = (Date.parse(cur.debut_reel) - instant(c.date_culte, cur.heure_prevue)) / 6e4;
      ed.textContent = Math.abs(e) > 240 ? 'hors du jour du culte' : ecartFr(e);
    }
    const fp = zone.querySelector('#fin-proj');
    if (fp) {
      const k = items.indexOf(cur);
      const resteMin = Math.max(0, reste) / 60 + items.slice(k + 1).reduce((s, i) => s + i.duree_min, 0);
      const fin = new Date(now + resteMin * 6e4);
      const finMin = fin.getHours() * 60 + fin.getMinutes();
      const prevue = c.heure_fin ? hm(c.heure_fin) : Math.max(...items.map(finItem));
      fp.textContent = `${hFr(finMin)} (${ecartFr(finMin - prevue)})`;
      fp.className = finMin - prevue > 0 ? 'rouge' : '';
    }
  }

  await charger();
  etat.minuterie = setInterval(tic, 1000);
  etat.desabonner = store.abonner(c0.id, () => charger());
}

// ---------------------------------------------------------------- équipe (comptes et rôles)
async function vueEquipe() {
  const [profils, chefs] = await Promise.all([store.profils(), store.chefs()]);
  await deps();
  const admin = role() === 'admin';
  const depsDe = id => chefs.filter(x => x.profil_id === id).map(x => nomDep(x.departement_id));
  const attente = profils.filter(p => p.role === 'en_attente').length;
  vue.innerHTML = entete('Équipe', 'COMPTES ET RÔLES')
    + (attente ? `<div class="encadre fort"><p><b>${attente} compte${attente > 1 ? 's' : ''} en attente</b> de validation.</p></div>` : '')
    + `<div class="carte"><table class="timing"><thead><tr><th>Nom</th><th>Courriel</th><th>Rôle</th>${admin ? '<th></th>' : ''}</tr></thead><tbody>
      ${profils.map(p => `<tr data-id="${p.id}"><td><b>${esc(p.nom || '—')}</b></td><td>${esc(p.email ?? '')}</td>
        <td>${admin && p.id !== etat.profil.id ? `<select data-act="role">${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${p.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : esc(ROLES[p.role])}
          ${p.role === 'chef_departement' ? `<div class="chef-deps">${depsDe(p.id).length ? esc(depsDe(p.id).join(', ')) : '<span class="rouge">Aucun département</span>'} <button class="lien" data-act="chef-deps">Choisir ses départements</button></div>` : ''}</td>
        ${admin ? `<td>${p.id !== etat.profil.id ? '<button class="lien danger" data-act="suppr">Retirer</button>' : '<span class="muet">toi</span>'}</td>` : ''}</tr>`).join('')}
    </tbody></table></div>
    ${admin ? `<details class="carte deps-service"><summary><b>Départements de service</b> <span class="muet">— ${etat.deps.filter(d => visDep(d) === 'vedette').length} en vedette, ${etat.deps.filter(d => visDep(d) === 'masque').length} masqués</span></summary>
      <p class="aide">En vedette : en tête des listes et toujours suivis dans le Programme du mois. Masqué : absent des pages Service, Programme et Serviteurs (le formulaire d’annonces garde tous les départements).</p>
      <table class="timing"><thead><tr><th>Ministère</th><th>Département</th><th>Classement</th></tr></thead><tbody>
      ${etat.deps.map(d => `<tr data-dep="${d.id}" class="vis-${visDep(d)}"><td class="muet">${esc(d.ministere)}</td><td><b>${etoile(d)}${esc(d.nom)}</b></td>
        <td><select data-act="vis">${[['vedette', '★ En vedette'], ['normal', 'Normal'], ['masque', 'Masqué']].map(([k, l]) => `<option value="${k}" ${visDep(d) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></details>` : ''}
    <div class="encadre"><span class="script">Les rôles</span><ul class="liste">
      <li><b>Administrateur</b> : tout, y compris les rôles (ministère du culte).</li>
      <li><b>Gestion du culte</b> : cultes, timing, validation des annonces, pilotage du direct.</li>
      <li><b>Communication</b> : lit toutes les annonces et leurs supports, et le timing.</li>
      <li><b>Chef de département</b> : gère la liste des serviteurs et le programme de service de ses départements, pointe les présences.</li>
      <li><b>Lecteur</b> : lit le conducteur, les annonces validées et suit le direct.</li></ul>
      <p>Pour ajouter quelqu’un : il crée son compte sur la page Connexion, puis tu lui donnes un rôle ici.</p></div>`;
  vue.querySelectorAll('[data-act=role]').forEach(s => s.onchange = async () => {
    await action(() => store.majProfil(s.closest('tr').dataset.id, { role: s.value }), 'Rôle mis à jour.'); router();
  });
  vue.querySelectorAll('[data-act=vis]').forEach(sel => sel.onchange = async () => {
    const id = sel.closest('tr').dataset.dep;
    if (await action(() => store.majDepartement(id, { visibilite: sel.value }), 'Classement enregistré.')) {
      etat.deps.find(d => d.id === id).visibilite = sel.value;
      const tr = sel.closest('tr'); tr.className = 'vis-' + sel.value; tr.querySelector('b').textContent = etoile(etat.deps.find(d => d.id === id)) + nomDep(id);
    }
  });
  vue.querySelectorAll('[data-act=chef-deps]').forEach(b => b.onclick = async () => {
    const id = b.closest('tr').dataset.id; const actuels = chefs.filter(x => x.profil_id === id).map(x => x.departement_id);
    const caseDep = d => `<label class="check"><input type="checkbox" value="${d.id}" ${actuels.includes(d.id) ? 'checked' : ''}> ${esc(d.nom)}</label>`;
    const parMin = {}; etat.deps.filter(d => visDep(d) === 'normal').forEach(d => { (parMin[d.ministere] ??= []).push(d); });
    const masques = etat.deps.filter(d => visDep(d) === 'masque');
    const choix = await boite(`<p>Départements gérés par <b>${esc(profils.find(x => x.id === id)?.nom || '')}</b></p>
      <div class="choix-deps"><fieldset class="vedette"><legend>★ Départements de service en vedette</legend>${etat.deps.filter(d => visDep(d) === 'vedette').map(caseDep).join('')}</fieldset>
        ${Object.entries(parMin).map(([m, l]) => `<fieldset><legend>${esc(m)}</legend>${l.map(caseDep).join('')}</fieldset>`).join('')}
        ${masques.length ? `<details ${masques.some(d => actuels.includes(d.id)) ? 'open' : ''}><summary>Départements masqués (${masques.length})</summary><fieldset>${masques.map(caseDep).join('')}</fieldset></details>` : ''}</div>`,
      { ok: 'Enregistrer', lire: d => [...d.querySelectorAll('input:checked')].map(x => x.value) });
    if (choix) { await action(() => store.definirChefs(id, choix), 'Départements enregistrés.'); router(); }
  });
  vue.querySelectorAll('[data-act=suppr]').forEach(b => b.onclick = async () => {
    if (!await confirmer('Retirer ce compte de la plateforme ?')) return;
    await action(() => store.supprimerProfil(b.closest('tr').dataset.id), 'Compte retiré.'); router();
  });
}

// ---------------------------------------------------------------- phase 2 : programme de service et présences
const TYPES_SERVICE = { service: 'En service', reserve: 'Réserve', renfort: 'Renfort' };
const MODES = { case: 'coché', qr_chef: 'QR scanné', qr_libre: 'auto-pointé' };

function urlPointage(c, etape) { return `${baseUrl()}#/pointer/${c.id}/${etape}/${c.jeton_pointage}`; }
function urlScan(code) { return `${baseUrl()}#/scan/${code}`; }

async function ongletService(c, zone) {
  const [aff, servs, geres, rots] = await Promise.all([store.affectations(c.id), store.serviteurs(), store.departementsGeres(), store.rotations(), deps()]);
  const eqDe = id => servs.find(s => s.id === id)?.equipe;
  const equipe = estEquipe();
  const depsAff = new Set(aff.map(a => a.departement_id));
  const visibles = triDeps(etat.deps.filter(d => equipe ? (depsAff.has(d.id) || etat.depsOuverts.has(d.id) || rots.some(r => r.actif && r.departement_id === d.id)) : geres.includes(d.id)));
  const actifs = aff.filter(a => a.type !== 'reserve');
  const n = f => aff.filter(f).length;
  const resume = `<div class="resume">
      <div><small>Au programme</small><b>${actifs.length}</b></div>
      <div><small>En réserve</small><b>${n(a => a.type === 'reserve')}</b></div>
      <div><small>À la prière</small><b>${n(a => a.priere_le)}</b></div>
      <div><small>Au poste</small><b>${n(a => a.poste_le)}</b></div>
      <div><small>Absents</small><b>${n(a => a.absence)}</b></div>
      <div class="etat-fin">${n(a => a.a_confirmer) ? `<span class="pastille or">${n(a => a.a_confirmer)} à confirmer</span>` : ''}</div></div>`;

  const bouton = (a, etape) => {
    const t = a[etape + '_le'];
    return `<button class="pointe ${t ? 'fait' : ''} ${t && a[etape + '_mode'] === 'qr_libre' ? 'auto' : ''}" data-act="pointe" data-etape="${etape}" data-id="${a.id}" title="${t ? 'Pointé (' + MODES[a[etape + '_mode']] + ') — cliquer pour annuler' : 'Cliquer pour pointer'}">
      ${t ? `✓ ${heureCourte(t)}` : (etape === 'priere' ? 'Prière' : 'Poste')}</button>`;
  };
  const ligne = a => `<tr data-id="${a.id}" class="${a.absence ? 'abs' : ''}">
      <td class="nom"><b>${esc(a.nom)}</b> ${eqDe(a.serviteur_id) ? `<span class="puce">${esc(eqDe(a.serviteur_id))}</span>` : ''} ${a.type !== 'service' ? `<span class="puce ${a.type === 'renfort' ? 'or' : ''}">${TYPES_SERVICE[a.type]}</span>` : ''}
        ${a.a_confirmer ? `<span class="puce alerte">À confirmer</span> <button class="lien" data-act="confirmer-pres">Confirmer</button>` : ''}</td>
      <td><input data-champ-aff="poste" value="${esc(a.poste ?? '')}" placeholder="Poste" maxlength="80"></td>
      <td class="p">${bouton(a, 'priere')}</td><td class="p">${bouton(a, 'poste')}</td>
      <td><select data-champ-aff="type">${Object.entries(TYPES_SERVICE).map(([k, l]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><select data-champ-aff="absence"><option value="">Présent·e / prévu·e</option><option value="absent" ${a.absence === 'absent' ? 'selected' : ''}>Absent·e</option><option value="excuse" ${a.absence === 'excuse' ? 'selected' : ''}>Excusé·e</option></select></td>
      <td class="outils"><button class="x" data-act="retirer-aff" title="Retirer du programme">✕</button></td></tr>`;
  const section = d => {
    const l = aff.filter(a => a.departement_id === d.id).sort((a, b) => (a.type === 'reserve') - (b.type === 'reserve') || a.nom.localeCompare(b.nom));
    const libres = servs.filter(s => s.departement_id === d.id && s.actif && !l.some(a => a.serviteur_id === s.id));
    const rot = rots.find(r => r.departement_id === d.id && r.actif);
    const eqs = rot ? equipesDuMois(rot, c.date_culte) : [];
    return `<section class="dep-service" data-dep="${d.id}">
      ${rot ? `<div class="rotation-bande"><span>Équipes du mois : <b>${esc(eqs.join(' et '))}</b></span><button class="btn petit secondaire" data-act="appliquer-rot" data-dep="${d.id}">Appliquer la rotation</button></div>` : ''}
      <header><h3>${etoile(d)}${esc(d.nom)}</h3><span class="muet">${l.filter(a => a.type !== 'reserve').length} au programme · ${l.filter(a => a.priere_le).length} à la prière · ${l.filter(a => a.poste_le).length} au poste</span></header>
      ${l.length ? `<table class="timing service"><thead><tr><th>Serviteur</th><th>Poste</th><th>Prière</th><th>Au poste</th><th>Type</th><th>Présence</th><th></th></tr></thead><tbody>${l.map(ligne).join('')}</tbody></table>`
        : '<p class="muet">Personne au programme pour ce culte.</p>'}
      <form class="ajout-aff ligne-form">${libres.length
        ? `<select name="sv" required><option value="">+ Ajouter un serviteur…</option>${libres.map(s => `<option value="${s.id}">${esc(s.nom)}</option>`).join('')}</select>
           <input name="poste" placeholder="Poste (facultatif)" maxlength="80"><select name="type">${Object.entries(TYPES_SERVICE).map(([k, l2]) => `<option value="${k}">${l2}</option>`).join('')}</select><button class="btn petit">Ajouter</button>`
        : `<span class="muet">Tous les serviteurs actifs sont au programme.</span>`}
        <a class="lien" href="#/serviteurs" data-dep-lien="${d.id}">Gérer la liste des serviteurs</a></form></section>`;
  };
  const precedents = (await store.cultesPasses(c.date_culte, 12)).filter(x => x.id !== c.id);
  precedents.sort((a, b) => (b.type_code === c.type_code) - (a.type_code === c.type_code));
  zone.innerHTML = resume + `<div class="barre-outils">
      <button class="btn petit" data-act="qr-pointage">QR de pointage à afficher</button>
      ${precedents.length ? `<select id="sel-copie"><option value="">Copier le planning d’un culte précédent…</option>${precedents.map(p => `<option value="${p.id}">${dateFr(p.date_culte)} — ${esc(libelleCulte(p, etat.types))}</option>`).join('')}</select>` : ''}
      ${equipe ? `<select id="sel-dep"><option value="">+ Ajouter un département au programme…</option>${optionsDeps(etat.deps.filter(d => !visibles.includes(d) && visDep(d) !== 'masque'))}</select>` : ''}
      <button class="btn petit secondaire" data-act="imprimer-service">Imprimer</button></div>
    <p class="aide">Cliquer « Prière » ou « Poste » pour pointer (cliquer à nouveau pour annuler). Le QR personnel d’un serviteur, scanné avec l’appareil photo du téléphone, pointe aussi. Un pointage fait par le serviteur lui-même sur le QR affiché reste « à confirmer ».</p>
    ${visibles.length ? visibles.map(section).join('') : `<div class="carte vide"><p>${equipe ? 'Aucun département au programme : utilise « + Ajouter un département » ou « Copier le planning ».' : 'Aucun département ne t’est attribué. Demande au ministère des cultes de te l’attribuer.'}</p></div>`}`;

  zone.querySelectorAll('[data-act=pointe]').forEach(b => b.onclick = async () => {
    const a = aff.find(x => x.id === b.dataset.id); const fait = !!a[b.dataset.etape + '_le'];
    if (await action(() => store.pointer(a.id, b.dataset.etape, !fait))) router();
  });
  zone.querySelectorAll('[data-act=confirmer-pres]').forEach(b => b.onclick = async () => {
    if (await action(() => store.confirmerPresence(b.closest('tr').dataset.id), 'Présence confirmée.')) router();
  });
  zone.querySelectorAll('[data-champ-aff]').forEach(el => el.onchange = async () => {
    const v = el.value.trim() || null;
    if (await action(() => store.majAffectation(el.closest('tr').dataset.id, { [el.dataset.champAff]: v }))) { if (el.dataset.champAff !== 'poste') router(); }
  });
  zone.querySelectorAll('[data-act=retirer-aff]').forEach(b => b.onclick = async () => {
    if (await confirmer('Retirer ce serviteur du programme de ce culte ?')) { await action(() => store.supprimerAffectation(b.closest('tr').dataset.id)); router(); }
  });
  zone.querySelectorAll('.ajout-aff').forEach(f => f.onsubmit = async e => {
    e.preventDefault(); if (!f.sv?.value) return;
    if (await action(() => store.ajouterAffectation({ culte_id: c.id, serviteur_id: f.sv.value, poste: f.poste.value.trim() || null, type: f.type.value }), 'Ajouté au programme.')) router();
  });
  zone.querySelectorAll('[data-dep-lien]').forEach(a => a.onclick = () => { etat.depServ = a.dataset.depLien; });
  zone.querySelectorAll('[data-act=appliquer-rot]').forEach(b => b.onclick = async () => {
    let nb; if (await action(async () => { nb = await store.appliquerRotation(c.id, b.dataset.dep); })) { toast(nb ? `${nb} membre${nb > 1 ? 's' : ''} ajouté${nb > 1 ? 's' : ''} au programme.` : 'Le programme est déjà à jour.'); router(); }
  });
  zone.querySelector('#sel-dep')?.addEventListener('change', e => { if (e.target.value) { etat.depsOuverts.add(e.target.value); router(); } });
  zone.querySelector('#sel-copie')?.addEventListener('change', async e => {
    const src = e.target.value; if (!src) return;
    if (!await confirmer('Copier le programme de ce culte (tes départements, serviteurs actifs) ? Les personnes déjà prévues ne sont pas dupliquées.')) { e.target.value = ''; return; }
    let nb; if (await action(async () => { nb = await store.copierPlanning(c.id, src); })) { toast(`${nb} serviteur${nb > 1 ? 's' : ''} ajouté${nb > 1 ? 's' : ''}.`); router(); }
  });
  zone.querySelector('[data-act=imprimer-service]').onclick = () => { try { window.print(); } catch { toast('Impression indisponible ici.', 'err'); } };
  zone.querySelector('[data-act=qr-pointage]').onclick = () => boite(`<div class="qr-affiche">
      ${[['priere', 'Prière des serviteurs'], ['poste', 'Arrivée au poste']].map(([e, t]) => `<div class="qr-carte"><span class="script">${esc(libelleCulte(c, etat.types))}</span><h3>${t}</h3>
        <div class="qr">${qrSvg(urlPointage(c, e))}</div><p>Scanne avec l’appareil photo de ton téléphone, puis touche ton nom.</p></div>`).join('')}</div>
      <p class="aide">À imprimer et afficher : à la salle de prière (prière) et près des postes (arrivée). Valables uniquement pour ce culte, de 2h30 avant à 1h après. Les pointages faits ainsi restent « à confirmer » par le chef.</p>`,
    { ok: 'Fermer', annuler: false, large: true }).then(() => {});
  if (!etat.desabonner) etat.desabonner = store.abonner(c.id, () => { if (!document.querySelector('dialog[open], #contenu input:focus')) router(); });
}

async function vueServiteurs() {
  const [geres, servs, rots] = await Promise.all([store.departementsGeres(), store.serviteurs(), store.rotations(), deps()]);
  const mesDeps = triDeps(etat.deps.filter(d => geres.includes(d.id) && (!estEquipe() || visDep(d) !== 'masque' || servs.some(s => s.departement_id === d.id))));
  if (!mesDeps.length) { vue.innerHTML = entete('Serviteurs', 'MES SERVITEURS') + '<div class="carte vide"><p>Aucun département ne t’est attribué. Demande au ministère des cultes de te l’attribuer.</p></div>'; return; }
  const avecServ = mesDeps.filter(d => servs.some(s => s.departement_id === d.id));
  if (!etat.depServ || !geres.includes(etat.depServ)) etat.depServ = (avecServ[0] ?? mesDeps[0]).id;
  const dep = etat.deps.find(d => d.id === etat.depServ);
  const rot = rots.find(r => r.departement_id === dep.id);
  const ordreEq = e => rot?.equipes.indexOf(e) ?? -1;
  const liste = servs.filter(s => s.departement_id === dep.id).sort((a, b) => rot ? (ordreEq(a.equipe) + 1 || 99) - (ordreEq(b.equipe) + 1 || 99) || a.nom.localeCompare(b.nom) : 0);
  const champEq = s => rot
    ? `<select data-champ-sv="equipe"><option value="">— Aucune —</option>${rot.equipes.map(e => `<option ${s.equipe === e ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select>`
    : `<input data-champ-sv="equipe" value="${esc(s.equipe ?? '')}" maxlength="60" placeholder="Équipe">`;
  const auj = isoDate(new Date());
  const apercu = rot ? Array.from({ length: 6 }, (_, k) => { const d = dateLocale(auj); d.setDate(1); d.setMonth(d.getMonth() + k); return d; })
    .map(d => `<tr><td>${['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'][d.getMonth()]} ${d.getFullYear()}</td>
      <td><b>${esc(equipesDuMois(rot, isoDate(d)).join(' et '))}</b></td>
      <td class="muet">${equipesDuMois(rot, isoDate(d)).map(e => `${liste.filter(s => s.equipe === e && s.actif).length} ${esc(e)}`).join(' · ')}</td></tr>`).join('') : '';
  const moisDep = rot ? String(rot.mois_depart).slice(0, 7) : auj.slice(0, 7);
  const carteRotation = `<details class="carte rotation" ${rot ? 'open' : ''}><summary><b>${rot ? `Rotation mensuelle : ${rot.par_mois} équipe${rot.par_mois > 1 ? 's' : ''} par mois` : 'Activer une rotation mensuelle des équipes'}</b>${rot && !rot.actif ? ' <span class="puce">en pause</span>' : ''}</summary>
    ${rot ? `<table class="timing apercu"><thead><tr><th>Mois</th><th>Équipes de service</th><th>Membres actifs</th></tr></thead><tbody>${apercu}</tbody></table>
      <p class="aide">Les équipes du mois sont ajoutées automatiquement au programme de chaque culte créé (dimanche et mercredi). Pour un culte déjà créé : bouton « Appliquer la rotation » dans son onglet Service.</p>` : ''}
    <form id="f-rot" class="formulaire">
      <label>Équipes, dans l’ordre de passage (une par ligne)<textarea name="eqs" rows="6" required>${esc(rot?.equipes.join('\n') ?? '')}</textarea></label>
      <div class="deux"><label>Équipes de service par mois<input type="number" name="par" min="1" max="20" value="${rot?.par_mois ?? 2}" required></label>
        <label>Mois où servent les premières de la liste<input type="month" name="mois" value="${moisDep}" required></label></div>
      <label class="check"><input type="checkbox" name="actif" ${!rot || rot.actif ? 'checked' : ''}> Rotation active</label>
      <button class="btn">Enregistrer la rotation</button></form></details>`;
  vue.innerHTML = entete('Serviteurs', esc(dep.nom).toUpperCase(), `<button class="btn secondaire" data-act="badges">Imprimer les badges QR</button>`)
    + (mesDeps.length > 1 ? `<label class="choix-dep">Département <select id="sel-dep-serv">${optionsDeps(mesDeps, dep.id, d => { const n = servs.filter(s => s.departement_id === d.id).length; return n ? ` (${n} serviteur${n > 1 ? 's' : ''})` : ''; })}</select></label>` : '')
    + `<div class="carte">${liste.length ? `<table class="timing serv"><thead><tr><th>Nom</th><th>${rot ? 'Équipe' : 'Équipe (facultatif)'}</th><th>Téléphone</th><th>Actif</th><th>QR personnel</th><th></th></tr></thead><tbody>
      ${liste.map(s => `<tr data-id="${s.id}" class="${s.actif ? '' : 'abs'}"><td><input data-champ-sv="nom" value="${esc(s.nom)}" maxlength="120" class="gras"></td><td>${champEq(s)}</td>
        <td><input data-champ-sv="telephone" value="${esc(s.telephone ?? '')}" maxlength="40" placeholder="Téléphone"></td>
        <td><label class="check"><input type="checkbox" data-champ-sv="actif" ${s.actif ? 'checked' : ''}> ${s.actif ? 'Actif' : 'Inactif'}</label></td>
        <td><button class="lien" data-act="voir-qr">Voir le QR</button></td>
        <td class="outils"><button class="x" data-act="suppr-sv" title="Supprimer">✕</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="muet">Aucun serviteur dans ce département pour l’instant.</p>'}</div>
    <form id="f-sv" class="carte formulaire"><h3>Ajouter des serviteurs</h3>
      <label>Un nom par ligne (tu peux coller une liste)<textarea name="noms" rows="5" required placeholder="Jean Tanoh&#10;Paul Kouamé&#10;Ruth Aka"></textarea></label>
      ${rot ? `<label>Équipe de ces serviteurs<select name="eq"><option value="">— Aucune —</option>${rot.equipes.map(e => `<option>${esc(e)}</option>`).join('')}</select></label>` : ''}
      <button class="btn">Ajouter à ${esc(dep.nom)}</button>
      <p class="aide">Les serviteurs n’ont pas de compte. Chacun reçoit un QR personnel : imprime les badges ou envoie-lui son QR (bouton « Voir le QR »). Un serviteur qui ne sert plus : décoche « Actif » plutôt que de le supprimer, pour garder l’historique.</p></form>
    ${carteRotation}
    <div id="badges" class="badges">${liste.filter(s => s.actif).map(s => `<div class="badge"><div class="qr">${qrSvg(urlScan(s.code))}</div><b>${esc(s.nom)}</b><span>${esc(dep.nom)}${s.equipe ? ' · ' + esc(s.equipe) : ''}</span><small>Centre Hesed · Vases d’Honneur</small></div>`).join('')}</div>`;
  vue.querySelector('#sel-dep-serv')?.addEventListener('change', e => { etat.depServ = e.target.value; router(); });
  vue.querySelector('#f-rot').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    const equipes = [...new Set(f.eqs.value.split('\n').map(x => x.trim()).filter(Boolean))].map(x => x.slice(0, 60));
    if (!equipes.length) return toast('Indique au moins une équipe.', 'err');
    if (await action(() => store.enregistrerRotation({ departement_id: dep.id, equipes, par_mois: Math.max(1, +f.par.value || 1), mois_depart: f.mois.value + '-01', actif: f.actif.checked }), 'Rotation enregistrée.')) router();
  };
  vue.querySelectorAll('[data-champ-sv]').forEach(el => el.onchange = async () => {
    const id = el.closest('tr').dataset.id; const ch = el.dataset.champSv;
    const v = ch === 'actif' ? el.checked : (el.value.trim() || null);
    if (ch === 'nom' && (!v || v.length < 2)) return toast('Le nom doit avoir au moins 2 lettres.', 'err');
    if (await action(() => store.majServiteur(id, { [ch]: v })) && ch === 'actif') router();
  });
  vue.querySelectorAll('[data-act=suppr-sv]').forEach(b => b.onclick = async () => {
    if (await confirmer('Supprimer ce serviteur et tout son historique de service ? (Pour une pause, décoche plutôt « Actif ».)', { danger: true, ok: 'Supprimer' })) { await action(() => store.supprimerServiteur(b.closest('tr').dataset.id), 'Serviteur supprimé.'); router(); }
  });
  vue.querySelectorAll('[data-act=voir-qr]').forEach(b => b.onclick = () => {
    const s = liste.find(x => x.id === b.closest('tr').dataset.id);
    boite(`<div class="badge seul"><div class="qr">${qrSvg(urlScan(s.code))}</div><b>${esc(s.nom)}</b><span>${esc(dep.nom)}</span></div>
      <p class="aide">Le serviteur garde ce QR sur son téléphone (capture d’écran) ou sur son badge. Le chef ou la gestion le scanne à la prière, puis au poste.</p>`, { ok: 'Fermer', annuler: false });
  });
  vue.querySelector('[data-act=badges]').onclick = () => {
    if (!liste.some(s => s.actif)) return toast('Aucun serviteur actif à imprimer.', 'err');
    document.body.classList.add('impr-badges');
    try { window.print(); } catch { toast('Impression indisponible ici.', 'err'); }
    setTimeout(() => document.body.classList.remove('impr-badges'), 500);
  };
  vue.querySelector('#f-sv').onsubmit = async e => {
    e.preventDefault();
    const noms = [...new Set(e.target.noms.value.split('\n').map(x => x.trim()).filter(x => x.length >= 2))].filter(n => !liste.some(s => s.nom.toLowerCase() === n.toLowerCase()));
    if (!noms.length) return toast('Aucun nouveau nom à ajouter.', 'err');
    const equipeLot = e.target.eq?.value || null;
    if (await action(() => store.ajouterServiteurs(noms.map(nom => ({ departement_id: dep.id, nom: nom.slice(0, 120), equipe: equipeLot }))), `${noms.length} serviteur${noms.length > 1 ? 's' : ''} ajouté${noms.length > 1 ? 's' : ''}.`)) router();
  };
}

async function vueScan(code) {
  if (!voitService()) { vue.innerHTML = `<div class="carte vide"><h2>QR personnel</h2><p>Seuls la gestion du culte et les chefs de département peuvent pointer un serviteur.</p></div>`; return; }
  let info;
  try { info = await store.scanInfos(code); } catch (e) {
    vue.innerHTML = `<div class="carte etroite vide"><span class="tag">Scan</span><h2>Pointage impossible</h2><p>${esc(e.message)}</p><a class="btn secondaire" href="#/">Retour</a></div>`; return;
  }
  const etape = (cle, titre) => {
    const t = info[cle + '_le'];
    return t ? `<div class="scan-fait">✓ ${titre} · ${heureCourte(t)}</div>` : `<button class="btn gros" data-act="scan" data-etape="${cle}" ${info.culte_id ? '' : 'disabled'}>${titre}</button>`;
  };
  vue.innerHTML = `<div class="carte etroite scan">
    <span class="tag">${esc(info.departement)}</span>
    <h1>${esc(info.nom)}</h1>
    ${info.culte_id ? `<p class="lead">${esc(info.culte_libelle)} — ${info.affectation_id
      ? `au programme${info.poste ? ` · <b>${esc(info.poste)}</b>` : ''}${info.type !== 'service' ? ` (${TYPES_SERVICE[info.type].toLowerCase()})` : ''}`
      : '<b>pas prévu</b> : il sera ajouté en renfort'}</p>`
      : '<p class="lead">Aucun culte en cours. Le pointage ouvre 2h30 avant le début du culte.</p>'}
    <div class="scan-boutons">${etape('priere', 'Présent à la prière')}${etape('poste', 'Arrivé au poste')}</div>
    <p class="aide">Pour le serviteur suivant, scanne son QR avec l’appareil photo du téléphone.</p></div>`;
  vue.querySelectorAll('[data-act=scan]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    if (await action(() => store.scanPointer(code, b.dataset.etape), `${info.nom} : c’est noté.`)) router(); else b.disabled = false;
  });
}

async function vuePointer(culteId, etape, jeton) {
  const titre = etape === 'poste' ? 'ARRIVÉE AU POSTE' : 'PRIÈRE DES SERVITEURS';
  const info = await store.pointagePublicCulte(culteId, jeton).catch(() => null);
  if (!info || !['priere', 'poste'].includes(etape)) { vue.innerHTML = `<div class="carte etroite vide"><h2>QR de pointage invalide</h2><p>Demande à ton chef de département de te pointer.</p></div>`; return; }
  const tete = entete(`${info.libelle} · ${dateFr(info.date_culte)}`, titre);
  if (!info.ouvert) { vue.innerHTML = `<div class="carte etroite">${tete}<p>Le pointage de ce culte est fermé. Il ouvre 2h30 avant le début du culte (${hFr(info.heure_debut)}) et ferme 1h après la fin.</p></div>`; return; }
  let liste;
  try { liste = await store.pointagePublicListe(culteId, jeton); } catch (e) { vue.innerHTML = `<div class="carte etroite">${tete}<p>${esc(e.message)}</p></div>`; return; }
  const cle = etape === 'poste' ? 'au_poste' : 'priere';
  const groupes = {}; liste.forEach(x => { (groupes[x.departement] ??= []).push(x); });
  vue.innerHTML = `<div class="carte etroite pointer">${tete}
    <p class="intro">Touche ton nom pour signaler ${etape === 'poste' ? 'ton arrivée à ton poste' : 'ta présence à la prière'}. Ton chef confirmera.</p>
    <input id="cherche" type="search" placeholder="Rechercher mon nom…" autocomplete="off">
    ${Object.entries(groupes).map(([d, l]) => `<div class="groupe" data-groupe><h3>${esc(d)}</h3>${l.map(x => `<button class="nom-pointe ${x[cle] ? 'fait' : ''}" data-id="${x.affectation_id}" data-nom="${esc(x.nom)}" ${x[cle] ? 'disabled' : ''}>
      <span>${esc(x.nom)}${x.poste ? ` <small>· ${esc(x.poste)}</small>` : ''}</span><b>${x[cle] ? '✓' : ''}</b></button>`).join('')}</div>`).join('')
      || '<p class="muet">Personne n’est au programme de ce culte.</p>'}
    <p class="aide">Ton nom n’y est pas ? Va voir ton chef de département.</p></div>`;
  const ch = vue.querySelector('#cherche');
  ch.oninput = () => {
    const q = ch.value.trim().toLowerCase();
    vue.querySelectorAll('.nom-pointe').forEach(b => { b.hidden = q && !b.dataset.nom.toLowerCase().includes(q); });
    vue.querySelectorAll('[data-groupe]').forEach(g => { g.hidden = ![...g.querySelectorAll('.nom-pointe')].some(b => !b.hidden); });
  };
  vue.querySelectorAll('.nom-pointe').forEach(b => b.onclick = async () => {
    if (!await confirmer(`Je suis ${b.dataset.nom} ?`, { ok: 'Oui, c’est moi' })) return;
    if (await action(() => store.pointagePublic(culteId, jeton, b.dataset.id, etape), `Merci ${b.dataset.nom.split(' ')[0]}, c’est noté.`)) router();
  });
}

// ---------------------------------------------------------------- programme du mois (grille serviteurs × cultes)
const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
function moisParDefaut() { const d = new Date(); if (d.getDate() >= 15) d.setMonth(d.getMonth() + 1, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function decalerMois(m, k) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function libMois(m) { const [y, mo] = m.split('-').map(Number); return `${MOIS_FR[mo - 1]} ${y}`; }
const courtCulte = c => c.type_code === 'dim1' ? '1er culte' : c.type_code === 'dim2' ? '2e culte' : c.type_code === 'mercredi' ? 'Mercredi' : (c.titre || 'Spécial');

async function preparerMoisDialogue(defaut = moisParDefaut()) {
  const m = await boite(`<p>Créer d’un coup les cultes ordinaires du mois : les 2 cultes de chaque dimanche et le culte de chaque mercredi.
      Les cultes déjà créés ne sont pas dupliqués ; les cultes spéciaux restent à créer à la main.</p>
    <label class="champ-mois">Mois<input type="month" name="mois" value="${defaut}" required></label>`,
    { ok: 'Préparer le mois', lire: d => d.querySelector('[name=mois]').value });
  if (!m) return;
  let n; if (await action(async () => { n = await store.preparerMois(m + '-01'); })) {
    toast(n ? `${n} culte${n > 1 ? 's' : ''} créé${n > 1 ? 's' : ''} pour ${libMois(m)}.` : `Les cultes de ${libMois(m)} existent déjà.`);
    location.hash = `#/programme/${m}`; router();
  }
}

async function vueProgramme(moisParam) {
  const mois = /^\d{4}-\d{2}$/.test(moisParam ?? '') ? moisParam : moisParDefaut();
  const [y, mo] = mois.split('-').map(Number);
  const debut = `${mois}-01`, fin = isoDate(new Date(y, mo, 0));
  const [cultesTous, geres, servs, rots] = await Promise.all([store.cultesEntre(debut, fin), store.departementsGeres(), store.serviteurs(), store.rotations(), deps()]);
  const cultes = cultesTous.filter(c => c.statut !== 'annule');
  let aff = await store.affectationsDe(cultes.map(c => c.id));
  const equipe = estEquipe();
  const mesDeps = triDeps(etat.deps.filter(d => geres.includes(d.id) && (!equipe || visDep(d) !== 'masque' || servs.some(s => s.departement_id === d.id))));
  const depsAvecServ = mesDeps.filter(d => servs.some(s => s.departement_id === d.id && s.actif));
  if (!etat.depServ || !geres.includes(etat.depServ)) etat.depServ = (depsAvecServ[0] ?? mesDeps[0])?.id;
  const dep = etat.deps.find(d => d.id === etat.depServ);
  const nav = `<div class="mois-nav"><a class="btn petit secondaire" href="#/programme/${decalerMois(mois, -1)}">← ${esc(libMois(decalerMois(mois, -1)))}</a>
    <a class="btn petit secondaire" href="#/programme/${decalerMois(mois, 1)}">${esc(libMois(decalerMois(mois, 1)))} →</a></div>`;
  const tete = entete('Programme du mois', esc(libMois(mois)).toUpperCase(), equipe ? `<button class="btn" data-act="preparer-mois">Préparer le mois</button>` : '') + nav;
  if (!cultes.length) {
    vue.innerHTML = tete + `<div class="carte vide"><p>Aucun culte n’est encore créé pour ${esc(libMois(mois))}.</p>
      ${equipe ? '<p><button class="btn" data-act="preparer-mois">Préparer le mois</button></p>' : '<p>La gestion du culte doit d’abord « Préparer le mois ».</p>'}</div>`;
    vue.querySelectorAll('[data-act=preparer-mois]').forEach(b => b.onclick = () => preparerMoisDialogue(mois));
    return;
  }
  // Suivi (gestion) : départements qui ont des serviteurs actifs
  const suivi = equipe ? (() => {
    const lignes = triDeps(etat.deps.filter(d => visDep(d) === 'vedette' || (visDep(d) !== 'masque' && servs.some(s => s.departement_id === d.id && s.actif)))).map(d => {
      const couverts = cultes.filter(c => aff.some(a => a.culte_id === c.id && a.departement_id === d.id)).length;
      const sansServ = !servs.some(s => s.departement_id === d.id && s.actif);
      const etatTxt = sansServ ? ['', 'Aucun serviteur saisi'] : couverts === cultes.length ? ['ok', 'Complet'] : couverts ? ['or', 'Partiel'] : ['alerte', 'À faire'];
      return `<tr data-dep="${d.id}" class="${d.id === dep?.id ? 'choisi' : ''}"><td><b>${etoile(d)}${esc(d.nom)}</b></td><td>${couverts} / ${cultes.length} cultes</td>
        <td><span class="puce ${etatTxt[0]}">${etatTxt[1]}</span></td><td><button class="lien" data-act="voir-dep">Ouvrir</button></td></tr>`;
    }).join('');
    return lignes ? `<details class="carte suivi" open><summary><b>Suivi des départements</b> <span class="muet">— programme rempli pour combien de cultes du mois</span></summary>
      <table class="timing"><thead><tr><th>Département</th><th>Cultes couverts</th><th>État</th><th></th></tr></thead><tbody>${lignes}</tbody></table></details>` : '';
  })() : '';
  if (!dep) { vue.innerHTML = tete + suivi + `<div class="carte vide"><p>Aucun département ne t’est attribué.</p></div>`; return; }
  const rot = rots.find(r => r.departement_id === dep.id && r.actif);
  const ordreEq = e => rot?.equipes.indexOf(e) ?? -1;
  const membres = servs.filter(s => s.departement_id === dep.id && s.actif)
    .sort((a, b) => (ordreEq(a.equipe) + 1 || 99) - (ordreEq(b.equipe) + 1 || 99) || a.nom.localeCompare(b.nom));
  const a_ = (cid, sid) => aff.find(a => a.culte_id === cid && a.serviteur_id === sid);
  const nbCol = cid => aff.filter(a => a.culte_id === cid && a.departement_id === dep.id && a.type !== 'reserve').length;
  const enTete = cultes.map(c => { const d = dateLocale(c.date_culte);
    return `<th class="col-culte ${c.type_code === 'special' ? 'special' : ''}"><a href="#/culte/${c.id}/service">${JOURS_COURTS[d.getDay()]} ${d.getDate()}<small>${esc(courtCulte(c))}</small></a></th>`; }).join('');
  vue.innerHTML = tete + suivi + `
    <div class="barre-outils">
      ${mesDeps.length > 1 ? `<label class="choix-dep">Département <select id="sel-dep-prog">${optionsDeps(mesDeps, dep.id)}</select></label>` : `<b class="dep-titre">${esc(dep.nom)}</b>`}
      <span class="sep"></span>
      <button class="btn petit secondaire" data-act="repliquer">Même programme que le 1er culte de chaque type</button>
    </div>
    ${rot ? `<p class="aide">Rotation : ${esc(rot.equipes.length)} équipes, ${rot.par_mois} par mois. Ce mois-ci : <b>${esc(equipesDuMois(rot, debut).join(' et '))}</b> (déjà placées automatiquement).</p>` : ''}
    <p class="aide">Coche qui sert à quel culte. Les postes, la réserve et le pointage se règlent dans l’onglet Service de chaque culte (clic sur la date).</p>
    ${membres.length ? `<div class="scroll grille-mois"><table class="timing mois"><thead><tr><th class="col-nom">Serviteur</th>${enTete}<th>Total</th></tr></thead><tbody>
      ${membres.map(s => `<tr data-sv="${s.id}"><td class="col-nom"><b>${esc(s.nom)}</b>${s.equipe ? ` <span class="puce">${esc(s.equipe)}</span>` : ''}</td>
        ${cultes.map(c => { const x = a_(c.id, s.id); return `<td class="case"><input type="checkbox" data-c="${c.id}" ${x ? 'checked' : ''} ${x && (x.priere_le || x.poste_le) ? 'disabled title="Déjà pointé"' : ''} aria-label="${esc(s.nom)} — ${esc(courtCulte(c))} ${c.date_culte}"></td>`; }).join('')}
        <td class="tot" data-tot="${s.id}">${cultes.filter(c => a_(c.id, s.id)).length}</td></tr>`).join('')}
      </tbody><tfoot><tr><td class="col-nom">Au programme</td>${cultes.map(c => `<td class="tot" data-col="${c.id}">${nbCol(c.id)}</td>`).join('')}<td></td></tr></tfoot></table></div>`
      : `<div class="carte vide"><p>Aucun serviteur actif dans ${esc(dep.nom)}. <a href="#/serviteurs">Ajouter des serviteurs</a></p></div>`}`;

  vue.querySelectorAll('[data-act=preparer-mois]').forEach(b => b.onclick = () => preparerMoisDialogue(mois));
  vue.querySelector('#sel-dep-prog')?.addEventListener('change', e => { etat.depServ = e.target.value; router(); });
  vue.querySelectorAll('[data-act=voir-dep]').forEach(b => b.onclick = () => { etat.depServ = b.closest('tr').dataset.dep; router(); });
  vue.querySelectorAll('.case input').forEach(cb => cb.onchange = async () => {
    const sid = cb.closest('tr').dataset.sv, cid = cb.dataset.c; cb.disabled = true;
    const ok = cb.checked
      ? await action(() => store.ajouterAffectation({ culte_id: cid, serviteur_id: sid, type: 'service' }))
      : await action(() => store.supprimerAffectation(a_(cid, sid).id));
    if (!ok) { cb.checked = !cb.checked; cb.disabled = false; return; }
    aff = await store.affectationsDe(cultes.map(c => c.id));
    cb.disabled = false;
    vue.querySelector(`[data-tot="${sid}"]`).textContent = cultes.filter(c => a_(c.id, sid)).length;
    vue.querySelector(`[data-col="${cid}"]`).textContent = nbCol(cid);
  });
  vue.querySelector('[data-act=repliquer]')?.addEventListener('click', async () => {
    const parType = {}; cultes.forEach(c => { if (c.type_code !== 'special') (parType[c.type_code] ??= []).push(c); });
    const paires = Object.values(parType).flatMap(l => l.slice(1).map(c => [c.id, l[0].id]));
    if (!paires.length) return toast('Un seul culte de chaque type ce mois-ci : rien à recopier.', 'err');
    if (!await confirmer(`Recopier le programme de ${dep.nom} du premier 1er culte, du premier 2e culte et du premier mercredi sur les autres cultes du même type ? Personne n’est retiré.`)) return;
    let total = 0;
    if (await action(async () => { for (const [dest, src] of paires) total += await store.copierPlanning(dest, src, dep.id); })) { toast(`${total} ajout${total > 1 ? 's' : ''} au programme.`); router(); }
  });
}

// ---------------------------------------------------------------- actions globales
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'deconnexion') { await store.deconnexion(); location.hash = '#/'; router(); }
  if (a === 'demo-reset') { store.reinitialiserDemo(); toast('Démo réinitialisée.'); router(); }
  if (a === 'demo-gestion') { store.choisirRole('gestion'); location.hash = '#/'; }
  if (a === 'edit-culte') { const f = document.getElementById('f-culte'); f.hidden = !f.hidden; }
  if (a === 'preparer-mois' && !b.closest('#vue .mois-nav, #vue .vide') && location.hash.indexOf('#/programme') !== 0) preparerMoisDialogue();
  if (a === 'ajout-dimanche') { const f = document.getElementById('f-dim'); f.hidden = !f.hidden; }
  if (a === 'recharger') { e.preventDefault(); router(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'demo-role') { store.choisirRole(e.target.value); router(); }
});

router();
