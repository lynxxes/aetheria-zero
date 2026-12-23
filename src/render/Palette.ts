/**
 * Cohesive 8-bit fantasy + liminal .hack// palette.
 * Single-character keys map directly into pixel-art matrices.
 */
export const PALETTE: Record<string, string> = {
  '.': 'transparent',

  // Outlines & Neutrals
  'k': '#141524', // deep ink outline
  'K': '#23263d', // dark slate shadow
  'd': '#3c425e', // dark stone / steel shadow
  'g': '#636c8a', // mid stone / steel
  's': '#9ba6c2', // light steel / stone highlight
  'w': '#eaf0fa', // crisp off-white
  'W': '#ffffff', // pure sparkle white

  // Grass & Foliage (Ragnarok lush meadow)
  '0': '#1b4735', // deepest forest shadow
  '1': '#266343', // deep leaf green
  '2': '#38854e', // meadow mid green
  '3': '#52a858', // bright grass green
  '4': '#7cc968', // sunlit leaf highlight

  // Earth, Wood & Sandstone
  'u': '#45291f', // dark bark / timber shadow
  'U': '#6b402c', // bark / warm wood
  'b': '#945d3b', // mid timber / leather
  'B': '#bd8355', // warm wood highlight / dirt
  't': '#cfa472', // light dirt / warm sand
  'T': '#e8cca0', // pale sandstone / parchment

  // Cobble & Plaza Marble
  'p': '#7c8499', // cobble shadow
  'P': '#a7b0c4', // plaza mid stone
  'q': '#ccd4e3', // sunlit plaza marble
  'Q': '#e3e9f5', // marble trim

  // Water & Liminal .hack// Cyan / Indigo
  'n': '#17254d', // deep water / portal void
  'N': '#1f4482', // mid water
  'c': '#2b7cc4', // bright water / mana blue
  'C': '#38d9f5', // Chaos Gate neon cyan
  'a': '#a6f6ff', // pale data-stream cyan
  'v': '#5639a6', // arcane indigo
  'V': '#9869ff', // portal violet glow

  // Warm Accents: Roofs, Armor, Capes, Flowers, Gold
  'r': '#8f2436', // crimson shadow
  'R': '#d93b4f', // bright red / cape / heart
  'o': '#e87a35', // warm orange / forge glow
  'y': '#f5c242', // gold / coin / trim
  'Y': '#fff08a', // bright gold highlight
  'm': '#e882b8', // slime pink / blossom
  'M': '#ffb8de', // soft pink highlight

  // Skin & Character Tones
  'f': '#f5c7a3', // warm skin
  'F': '#d99e77', // shaded skin
  'h': '#593327', // default hair (swappable via tint)
  'H': '#87523b', // default hair highlight (swappable via tint)
  'e': '#3c80d6', // default tunic/accent (swappable via tint)
  'E': '#6eb3ff', // default tunic highlight (swappable via tint)
};

export interface AgentTint {
  hairDark: string;
  hairLight: string;
  accentDark: string;
  accentLight: string;
}

/** Cosmetic hair/trim variations so 100+ agents have lively MMO individuality */
export const AGENT_TINTS: readonly AgentTint[] = [
  { hairDark: '#4f2f24', hairLight: '#85503a', accentDark: '#3069b8', accentLight: '#66a8f5' },
  { hairDark: '#b87628', hairLight: '#ebbd59', accentDark: '#a62c42', accentLight: '#e3566b' },
  { hairDark: '#23283d', hairLight: '#495275', accentDark: '#2c8a66', accentLight: '#56c792' },
  { hairDark: '#8c2d3c', hairLight: '#cc5260', accentDark: '#5b40a6', accentLight: '#9775e6' },
  { hairDark: '#7a879e', hairLight: '#c4d0e3', accentDark: '#ba6325', accentLight: '#f09948' },
  { hairDark: '#2c5c63', hairLight: '#4da0a6', accentDark: '#9e3b7a', accentLight: '#db74b4' },
];
