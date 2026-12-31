// safety.js (shared): what every way of keeping unsaved work in this browser has in common
// (unsaved.js, keep.js, drafts.js, takes.js and the editors' own drafts).
//
//   onLeave(fn)            fn runs when the page is hidden or goes away: the last moment to store what is still waiting.
//                          Phones close hidden pages without asking, so waiting for the next change is too late.
//   stored()               after a copy was stored: asks the browser once not to clear it when space gets low
//   notKept(name, why)     says once per name that there is no copy. why: 'full' (default), 'large' or 'locked'
//   await askDiscard([names])   true when the user really wants to throw this unsaved work away
//   NOT_SAVED              “Not saved yet” in the user's language
//   await askRaw(name)     a recording that can't be put back together: 'save', 'discard' or null (ask again next time)
//   RETRY                  how long to wait after the storage was full before trying again

import { LANG } from './i18n.js';
import { el, dialog, toast } from './ui.js';

const TEXT = {
  en: { rawTitle: 'Interrupted recording', raw: '“{name}” was cut off and could not be put back together here. You can save it as it is: other players can often still open it.', rawSave: 'Save as it is', badge: 'Not saved yet', full: 'This browser has no room for a safety copy of “{name}”. Save it now and then, so nothing is lost.', large: '“{name}” is too large for a safety copy in this browser. Save it now and then, so nothing is lost.', locked: 'No safety copy is kept of “{name}”, because it is protected with a password. Save it now and then, so nothing is lost.', title: 'Discard unsaved work?', one: 'Discard the unsaved work on “{name}”? This cannot be undone.', all: 'Discard all {n} unsaved items? This cannot be undone.', cancel: 'Cancel', drop: 'Discard' },
  de: { rawTitle: 'Unterbrochene Aufnahme', raw: '„{name}“ wurde abgebrochen und ließ sich hier nicht wiederherstellen. Du kannst sie so speichern, wie sie ist: Andere Programme können sie oft noch öffnen.', rawSave: 'So speichern', badge: 'Noch nicht gespeichert', full: 'In diesem Browser ist kein Platz für eine Sicherheitskopie von „{name}“. Speichere zwischendurch, damit nichts verloren geht.', large: '„{name}“ ist zu groß für eine Sicherheitskopie in diesem Browser. Speichere zwischendurch, damit nichts verloren geht.', locked: 'Von „{name}“ gibt es keine Sicherheitskopie, weil es mit einem Passwort geschützt ist. Speichere zwischendurch, damit nichts verloren geht.', title: 'Ungespeicherte Arbeit verwerfen?', one: 'Die ungespeicherte Arbeit an „{name}“ verwerfen? Das lässt sich nicht rückgängig machen.', all: 'Alle {n} ungespeicherten Einträge verwerfen? Das lässt sich nicht rückgängig machen.', cancel: 'Abbrechen', drop: 'Verwerfen' },
  fr: { rawTitle: 'Enregistrement interrompu', raw: '« {name} » a été coupé et n’a pas pu être reconstitué ici. Vous pouvez l’enregistrer tel quel : d’autres lecteurs arrivent souvent à l’ouvrir.', rawSave: 'Enregistrer tel quel', badge: 'Pas encore enregistré', full: 'Ce navigateur n’a plus de place pour une copie de sécurité de « {name} ». Enregistrez de temps en temps pour ne rien perdre.', large: '« {name} » est trop volumineux pour une copie de sécurité dans ce navigateur. Enregistrez de temps en temps pour ne rien perdre.', locked: 'Aucune copie de sécurité de « {name} » n’est gardée, car il est protégé par un mot de passe. Enregistrez de temps en temps pour ne rien perdre.', title: 'Abandonner le travail non enregistré ?', one: 'Abandonner le travail non enregistré sur « {name} » ? Cette action est définitive.', all: 'Abandonner les {n} éléments non enregistrés ? Cette action est définitive.', cancel: 'Annuler', drop: 'Abandonner' },
  es: { rawTitle: 'Grabación interrumpida', raw: '«{name}» se cortó y no se pudo recomponer aquí. Puedes guardarla tal cual: otros reproductores a menudo pueden abrirla.', rawSave: 'Guardar tal cual', badge: 'Aún sin guardar', full: 'Este navegador no tiene espacio para una copia de seguridad de «{name}». Guarda de vez en cuando para no perder nada.', large: '«{name}» es demasiado grande para una copia de seguridad en este navegador. Guarda de vez en cuando para no perder nada.', locked: 'No se guarda ninguna copia de seguridad de «{name}» porque está protegido con contraseña. Guarda de vez en cuando para no perder nada.', title: '¿Descartar el trabajo sin guardar?', one: '¿Descartar el trabajo sin guardar en «{name}»? No se puede deshacer.', all: '¿Descartar los {n} elementos sin guardar? No se puede deshacer.', cancel: 'Cancelar', drop: 'Descartar' },
  cs: { rawTitle: 'Přerušená nahrávka', raw: 'Nahrávka „{name}“ byla přerušena a nepodařilo se ji tu obnovit. Můžete ji uložit tak, jak je: jiné přehrávače ji často otevřou.', rawSave: 'Uložit tak, jak je', badge: 'Zatím neuloženo', full: 'V tomto prohlížeči není místo na záložní kopii „{name}“. Občas práci uložte, ať o nic nepřijdete.', large: '„{name}“ je na záložní kopii v tomto prohlížeči příliš velké. Občas práci uložte, ať o nic nepřijdete.', locked: 'Záložní kopie „{name}“ se neuchovává, protože je chráněno heslem. Občas práci uložte, ať o nic nepřijdete.', title: 'Zahodit neuloženou práci?', one: 'Zahodit neuloženou práci na „{name}“? Tuto akci nelze vrátit zpět.', all: 'Zahodit všechny neuložené položky ({n})? Tuto akci nelze vrátit zpět.', cancel: 'Zrušit', drop: 'Zahodit' },
  pl: { rawTitle: 'Przerwane nagranie', raw: 'Nagranie „{name}” zostało przerwane i nie udało się go tu odtworzyć. Możesz zapisać je tak, jak jest: inne odtwarzacze często potrafią je otworzyć.', rawSave: 'Zapisz tak, jak jest', badge: 'Jeszcze niezapisane', full: 'W tej przeglądarce brakuje miejsca na kopię zapasową „{name}”. Zapisuj co jakiś czas, aby nic nie przepadło.', large: '„{name}” jest za duże na kopię zapasową w tej przeglądarce. Zapisuj co jakiś czas, aby nic nie przepadło.', locked: 'Kopia zapasowa „{name}” nie jest przechowywana, bo plik jest chroniony hasłem. Zapisuj co jakiś czas, aby nic nie przepadło.', title: 'Odrzucić niezapisaną pracę?', one: 'Odrzucić niezapisaną pracę nad „{name}”? Tej operacji nie można cofnąć.', all: 'Odrzucić wszystkie niezapisane elementy ({n})? Tej operacji nie można cofnąć.', cancel: 'Anuluj', drop: 'Odrzuć' },
};
const T = TEXT[LANG] || TEXT.en;

/** “Not saved yet”, in the user's language. */
export const NOT_SAVED = T.badge;
export const RETRY = 60000;

export function onLeave(fn) {
  document.addEventListener('visibilitychange', () => { if (document.hidden) fn(); });
  addEventListener('pagehide', fn);
}

let asked = false;
export function stored() {
  if (asked) return;
  asked = true;
  // Firefox would interrupt with a question; the others decide on their own
  if (!/firefox/i.test(navigator.userAgent)) navigator.storage?.persist?.().catch(() => {});
}

const told = new Set();
export function notKept(name, why = 'full') {
  if (told.has(name + why)) return;
  told.add(name + why);
  toast(T[why].replace('{name}', name), { kind: 'warn', timeout: 9000 });
}
export const isFull = err => err?.name === 'QuotaExceededError' || err?.inner?.name === 'QuotaExceededError';

export const askDiscard = async names => !!(await dialog({
  title: T.title, width: 420,
  body: el('p.dlg-text', names.length === 1 ? T.one.replace('{name}', names[0]) : T.all.replace('{n}', names.length)),
  buttons: [{ label: T.cancel, value: null }, { label: T.drop, value: true, danger: true }],
}));

export const askRaw = name => dialog({
  title: T.rawTitle, width: 440, body: el('p.dlg-text', T.raw.replace('{name}', name)),
  buttons: [{ label: T.drop, value: 'discard', danger: true }, { spacer: true }, { label: T.cancel, value: null }, { label: T.rawSave, value: 'save', primary: true }],
});
