let n = 0;
/** A new id that no other object, page or picture has. */
export const makeId = (p = 'o') => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
