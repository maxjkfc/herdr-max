// spaces-plus: the letter (or whole emoji) on a space's avatar. Pure, so `bun test` runs it. Same rule as
// Herdr's own spaces and picker mods: keep the whole leading emoji, not half of it.
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing selector, modifier or joiner
// can signal that we matched only part of a glyph.
export const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

export function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

/** The name without its leading emoji, lower-cased: what a branch or repo name is compared against. */
export function plainName(name) {
  const emoji = EMOJI.exec(name)?.[0];
  return (emoji ? name.slice(emoji.length).trim() : name).toLowerCase();
}
