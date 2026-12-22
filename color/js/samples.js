// samples.js
// Ready-made palettes and the drawn example pictures.

export const CATEGORIES = [['nature', 'Nature'], ['warm', 'Warm'], ['cool', 'Cool'], ['pastel', 'Pastel'], ['bold', 'Bold'], ['retro', 'Retro'], ['dark', 'Dark'], ['interface', 'Interface']];

const L = `nature|Forest floor|2F3E2B 5B7042 A3B36B D9C89A 7A5034
nature|Tide pool|0E3B43 2A7F86 7CC2B8 E4DCC5 D98E6B
nature|Lavender field|4C3F72 8A74B8 C3B2DE 8FA36F EFE9D8
nature|Desert morning|6E3B2C C46F45 E9A96B F4D9AE 6F8A8C
nature|Mountain lake|1D3448 3F6B87 8FB5C4 DCE6E4 5F7356
nature|Mushroom|4A3A33 8C6F60 BDA28E E3D3C1 A4452F
warm|Campfire|3A1412 9C2A1B E0561F F6A12B FBDD8B
warm|Apricot jam|8F3B1F D96C35 F39C5C FBC991 FDEBD3
warm|Spice market|5A1F1A A63D24 D88A1C E9BF5A 6D7034
warm|Rose garden|5E1530 A8324F DB6B78 F2ABA4 FAE0D6
warm|Autumn walk|4B2A1B 8D3F1F C96F2B E3B04B 7A7B3B
warm|Peach sorbet|D8574A F2856D F9B08F FCD5B5 FFF1E0
cool|Fjord|10263A 27506B 5488A0 9FC3CE E6F0F0
cool|Mint tea|12463F 2C7F6B 6DB898 B5DDC4 EFF7EC
cool|Winter sky|2B3A67 5670A8 93ADD6 C9D9EE F5F7FB
cool|Glacier|084C61 177E98 56B4C6 AEDDE3 F0FAFA
cool|Blue hour|1B1F4B 3B3F8C 6E6FC4 A9A6E3 E5E2F7
cool|Eucalyptus|2E4A48 56797A 8FAFA7 C4D6CB F1F4EE
pastel|Macarons|F6C6CF FBE3C2 F9F2C9 CBE8D2 C9D8F4
pastel|Cotton candy|F9CFE3 E7C9F1 CBCDF6 C5E6F7 E2F7EE
pastel|Spring chick|FFF1B8 FFDDB0 F9C8C0 D6E6B9 BFE3DA
pastel|Baby room|E9DDF2 D5E5F5 DDF1E4 FBF1D7 F8DCD6
pastel|Sea glass|CDEBE3 B7DDE1 D2E3F2 EAE6F3 F6EFE3
pastel|Ice cream van|F7B8B0 FAD8A8 FDF3CF BCE3D0 A9CFE6
bold|Pop art|E4002B FFC600 0057B8 111111 FFFFFF
bold|Street party|FF3D68 FF9F1C FFE14D 1CC8A0 3D3BF3
bold|Tropical fruit|E6275C FF7A2F FFD23F 3FB45C 0B6E6E
bold|Arcade|6A00F4 D100D1 F20089 FFB600 00C2D1
bold|Sports day|D7263D F46036 2E294E 1B998B C5D86D
bold|Primary school|DB3A34 F7B32B 2D7DD2 3A9D5D 2B2D42
retro|Diner|C8322B F2E3C6 2A9D8F E9B44C 33312E
retro|Vinyl|2B2118 7B3E19 D9822B EBC57C 3F7C7A
retro|Travel poster|1F4E5F E07A3F F2C14E F7EBD3 9C2F2F
retro|Bathroom tiles|EFA7A7 F6E1D3 8FC1B5 4E7D7A 3B3B3B
retro|Seventies living room|6B3E1E B5651D DFA32A 7F8B3A F1E3C3
retro|Typewriter|2E2C2A 6E6A62 A9A08F E6DDCB B3392F
dark|Night train|0D0F1C 1D2340 3B4575 F2B84B EDEFF7
dark|Neon alley|0B0B14 1E1B3A FF2E88 21E6C1 F5F3FF
dark|Espresso bar|16110E 33261F 6B4F3F C79A6B F3E9DC
dark|Deep sea|04151F 0A3142 126070 3FC1B0 E0FBF4
dark|Velvet curtain|17070F 47102B 8B1E44 D9A441 F7EAD8
dark|Graphite|111315 24282C 4A5157 9BA4AB F2F4F5
interface|Clear blue|1D4ED8 60A5FA F59E0B F8FAFC 0F172A
interface|Fresh green|15803D 86EFAC F97316 FAFAF7 1C2A21
interface|Friendly violet|6D28D9 C4B5FD F472B6 FBFAFF 1E1B2E
interface|Warm shop|B45309 FCD9A5 0F766E FFFBF5 292018
interface|Calm clinic|0E7490 A5E3EB F2A7A0 F6FBFC 16303A
interface|Newsroom|B91C1C 1F2937 9CA3AF F9FAFB E5B53B`;

export const SAMPLES = L.split('\n').map((row, i) => {
  const [cat, name, hexes] = row.split('|');
  return { id: `s${i}`, cat, name, colors: hexes.split(' ').map(h => `#${h}`) };
});

export const PICTURES = [['sunset', 'Desert sunset'], ['harbour', 'Harbour'], ['meadow', 'Flower meadow'], ['fruit', 'Fruit bowl']];
