/** A text's letters alone, to find the same words written in two ways: without case, accents, dashes, spaces or punctuation. */
export const lettersOf = (text: string) =>
  text
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^\p{L}]/gu, "");
