/** Aussehen der Plüsch-Figur. Die Werte gehören zu LOOK_OPTS in server/store.ts; der erste Wert jeder Liste ist der Standard. */
export const LOOK_OPTS = {
  eyes: ['oval', 'button', 'big', 'happy', 'sleepy'],
  mouth: ['none', 'smile', 'cat', 'o'],
  extra: ['none', 'bow', 'beanie', 'crown', 'flower', 'glasses', 'phones'],
  fur: ['fluffy', 'smooth', 'shaggy'],
} as const;
export type LookKey = keyof typeof LOOK_OPTS;
export type Look = { [K in LookKey]?: (typeof LOOK_OPTS)[K][number] } & { cheeks?: boolean };

export const LOOK_NAMES: Record<LookKey, { title: string; names: Record<string, string> }> = {
  eyes: { title: 'Augen', names: { oval: 'Oval', button: 'Knopf', big: 'Kulleraugen', happy: 'Fröhlich', sleepy: 'Verschlafen' } },
  mouth: { title: 'Mund', names: { none: 'Keiner', smile: 'Lächeln', cat: 'Katzenmund', o: 'Staunen' } },
  extra: { title: 'Dazu', names: { none: 'Nichts', bow: 'Schleife', beanie: 'Mütze', crown: 'Krone', flower: 'Blume', glasses: 'Brille', phones: 'Kopfhörer' } },
  fur: { title: 'Fell', names: { fluffy: 'Flauschig', smooth: 'Kurz', shaggy: 'Zottelig' } },
};

/** Fehlende Teile mit Standard auffüllen. */
export const fullLook = (l?: Look) => ({
  eyes: l?.eyes ?? 'oval', mouth: l?.mouth ?? 'none', extra: l?.extra ?? 'none', fur: l?.fur ?? 'fluffy', cheeks: !!l?.cheeks,
});

const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
/** Zufällig, aber eher süß als wild: Accessoire und Mund nicht immer, Bäckchen oft. */
export function randomLook(): Look {
  return {
    eyes: pick(LOOK_OPTS.eyes),
    mouth: Math.random() < 0.6 ? pick(LOOK_OPTS.mouth.slice(1)) : 'none',
    extra: Math.random() < 0.55 ? pick(LOOK_OPTS.extra.slice(1)) : 'none',
    fur: pick(LOOK_OPTS.fur), cheeks: Math.random() < 0.65,
  };
}
