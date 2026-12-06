// Petits utilitaires partagés : échappement HTML, heures, dates en français.

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// "07:30:00" → 450 (minutes depuis minuit)
export function hm(t) {
  if (!t) return null;
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
}

// 450 → "07:30:00" (pour la base)
export function versHeure(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
}

// 450 ou "07:30" → "7h30"
export function hFr(t) {
  const m = typeof t === 'number' ? t : hm(t);
  if (m == null) return '';
  const mm = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${Math.floor(mm / 60)}h${String(mm % 60).padStart(2, '0')}`;
}

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// "2026-12-13" → Date locale à minuit (sans décalage de fuseau)
export function dateLocale(d) {
  const [y, m, j] = String(d).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, j);
}

export function isoDate(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function dateFr(d, { annee = false, jour = true } = {}) {
  const dt = d instanceof Date ? d : dateLocale(d);
  return `${jour ? JOURS[dt.getDay()] + ' ' : ''}${dt.getDate()} ${MOIS[dt.getMonth()]}${annee ? ' ' + dt.getFullYear() : ''}`;
}

// Date + heure complètes, ex. « jeudi 10 décembre à 23h59 »
export function quandFr(ts) {
  const dt = new Date(ts);
  return `${dateFr(dt)} à ${dt.getHours()}h${String(dt.getMinutes()).padStart(2, '0')}`;
}

// Moment exact (Date) d'une heure prévue le jour du culte
export function instant(dateCulte, heure) {
  const dt = dateLocale(dateCulte);
  dt.setMinutes(hm(heure));
  return dt;
}

// Clôture des annonces : 3 jours avant, 23h59:59 (heure locale)
export function clotureParDefaut(dateCulte) {
  const dt = dateLocale(dateCulte);
  dt.setDate(dt.getDate() - 3);
  dt.setHours(23, 59, 59, 0);
  return dt.toISOString();
}

// Secondes → "4:05" ou "1:02:30"
export function chrono(sec) {
  const s = Math.max(0, Math.round(Math.abs(sec)));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export function ecartFr(min) {
  const m = Math.round(min);
  if (m === 0) return 'à l’heure';
  return m > 0 ? `+${m} min` : `${m} min`;
}

export function libelleCulte(c, types) {
  if (c.titre) return c.titre;
  return types?.find(t => t.code === c.type_code)?.libelle ?? c.type_code;
}

export function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now();
}

// Rotation mensuelle : équipes de service d'une rotation pour une date "AAAA-MM-JJ"
export function equipesDuMois(rot, dateIso) {
  if (!rot || !rot.actif || !rot.equipes?.length) return [];
  const n = rot.equipes.length, groupes = Math.ceil(n / rot.par_mois);
  const [y, m] = dateIso.split('-').map(Number), [y0, m0] = String(rot.mois_depart).split('-').map(Number);
  const k = ((((y * 12 + m) - (y0 * 12 + m0)) % groupes) + groupes) % groupes;
  return rot.equipes.slice(k * rot.par_mois, Math.min(k * rot.par_mois + rot.par_mois, n));
}
