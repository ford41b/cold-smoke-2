// What the rider and the board bring to the physics.
export type Assist = 'off' | 'light' | 'full';

export interface RiderParams {
  /** effective sidecut radius, m */
  sidecut: number;
  /** edge-to-edge quickness, Hz */
  edgeRate: number;
  /** max usable edge angle, rad */
  maxEdge: number;
  grip: number;
  /** wax: friction multiplier */
  glide: number;
  /** pop velocity multiplier */
  pop: number;
  spin: number;
  flip: number;
  float: number;
  /** resistance to chatter 0..1 */
  damp: number;
  /** how easily the board presses and butters 0..1 */
  butter: number;
  cda: number;
  tuckCda: number;
  /** landing tolerance multiplier */
  land: number;
  cliff: number;
  stamina: number;
  mass: number;
}

export const BASE_PARAMS: RiderParams = {
  sidecut: 7.8, edgeRate: 2.7, maxEdge: 1.12, grip: 1, glide: 1, pop: 1, spin: 1, flip: 1, float: 1,
  damp: 0.5, butter: 0.5, cda: 0.5, tuckCda: 0.26, land: 1, cliff: 1, stamina: 1, mass: 76,
};

export interface RiderInput {
  /** -1 left .. 1 right */
  lean: number;
  /** -1 tail .. 1 nose */
  weight: number;
  crouch: number;
  /** set for one step when the player flicks up to ollie */
  pop: boolean;
  /** flick direction for this step, or 0,0 */
  flickX: number;
  flickY: number;
  /** 0 none, 1 TL, 2 BL, 3 TR, 4 BR */
  grab: number;
}
export const noInput = (): RiderInput => ({ lean: 0, weight: 0, crouch: 0, pop: false, flickX: 0, flickY: 0, grab: 0 });
