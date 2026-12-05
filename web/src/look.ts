/** The agent's silhouette. The list matches LOOK_OPTS.shape in server/store.ts. */
import { t } from './i18n';
import { SHAPES, type Shape } from './ui';

export const LOOK_OPTS = { shape: SHAPES } as const;
export type LookKey = keyof typeof LOOK_OPTS;
export type Look = { shape?: Shape };

export const SHAPE_NAMES: Record<Shape, string> = {
  circle: t('Kreis'), blob: t('Wolke'), square: t('Viereck'), flower5: t('Blüte'),
  heart: t('Herz'), scallop: t('Zacke'), drop: t('Tropfen'), pill: t('Kapsel'),
  triangle: t('Dreieck'), pentagon: t('Fünfeck'), flower6: t('Blume'), hex: t('Sechseck'), star: t('Stern'),
};

const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
/** A random silhouette. Colour is chosen by the caller. */
export function randomLook(): Look {
  return { shape: pick(SHAPES) };
}
