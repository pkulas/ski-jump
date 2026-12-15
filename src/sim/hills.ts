// The hills available in the game.
import { HillSpec, PARK_CITY, specFromNorm } from './hill';

export interface HillDef {
  id: string;
  spec: HillSpec;
  /** where the profile comes from */
  source: string;
  /** look of the venue (render only) */
  venue?: 'classic' | 'arena';
}

export const HILLS: HillDef[] = [
  { id: 'park-city', spec: PARK_CITY, source: 'prawdziwy profil (W. Müller, Park City, Utah)' },
  { id: 'jodlowa', spec: specFromNorm('Jodłowa K90', 90), source: 'fikcyjna, wg normy FIS 2018' },
  { id: 'granitowa', spec: specFromNorm('Granitowa K125', 125, { hn: 125 / 800 + 0.4 }), source: 'fikcyjna arena, wg normy FIS 2018', venue: 'arena' },
];

export function hillById(id: string): HillDef {
  return HILLS.find((h) => h.id === id) ?? HILLS[0];
}
