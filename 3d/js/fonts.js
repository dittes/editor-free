// fonts.js
// Fonts for raised and cut letters. All SIL Open Font License, and all cover Czech, Polish and German.
export const FONTS = [
  ['poppins', 'Poppins', 'Poppins-Bold.ttf'], ['archivo', 'Archivo Black', 'ArchivoBlack-Regular.ttf'], ['righteous', 'Righteous', 'Righteous-Regular.ttf'], ['bebas', 'Bebas Neue', 'BebasNeue-Regular.ttf'],
  ['alfa', 'Alfa Slab One', 'AlfaSlabOne-Regular.ttf'], ['dmserif', 'DM Serif Display', 'DMSerifDisplay-Regular.ttf'], ['pacifico', 'Pacifico', 'Pacifico-Regular.ttf'], ['lobster', 'Lobster', 'Lobster-Regular.ttf'],
  ['blackops', 'Black Ops One', 'BlackOpsOne-Regular.ttf'], ['spacemono', 'Space Mono', 'SpaceMono-Bold.ttf'],
];
export const fontFile = id => (FONTS.find(f => f[0] === id) || FONTS[0])[2];
