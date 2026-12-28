// Pose bench: `?lab=1`. A row of riders in the poses that matter.
import { loadWorld } from '../world/load.ts';
import { Engine, QUALITY } from '../render/engine.ts';
import { RiderMesh, loadBodies } from '../render/riderMesh.ts';
import { newPose, type PoseIn } from '../render/rig.ts';
import { SnowState } from '../world/snow.ts';
import { THREE } from '../render/tsl.ts';

const P = (o: Partial<PoseIn>): PoseIn => ({ ...newPose(), time: 1, ...o });
const SETS: Record<string, PoseIn[]> = {
  ride: [P({ idle: 1 }), P({ speed: 8, leg: 0.92, crouch: 0.1 }), P({ speed: 20, leg: 0.6, crouch: 0.9 }), P({ speed: 14, roll: 0.95, incl: 0.8, leg: 0.8, crouch: 0.3 }), P({ speed: 14, roll: -0.95, incl: -0.8, leg: 0.8, crouch: 0.3 }), P({ speed: 9, brake: 1, weight: -0.8, roll: -0.45, incl: -0.4, leg: 0.75 })],
  air: [P({ air: 1, leg: 0.72, crouch: 0.4 }), P({ air: 1, leg: 0.65, grab: 1, grabBlend: 1, crouch: 0.9 }), P({ air: 1, leg: 0.65, grab: 1, grabBlend: 1, tweak: 1, crouch: 0.9 }), P({ air: 1, leg: 0.65, grab: 3, grabBlend: 1, crouch: 0.9 }), P({ air: 1, leg: 0.65, grab: 4, grabBlend: 1, tweak: 1, crouch: 0.9 }), P({ air: 1, leg: 0.65, grab: 2, grabBlend: 1, tweak: 1, crouch: 0.9 })],
  misc: [P({ seat: 1 }), P({ ski: true, leg: 0.85, speed: 8 }), P({ ski: true, leg: 0.8, incl: 0.45, roll: 0.6, crouch: 0.2 }), P({ air: 1, spin: 7, leg: 0.7 }), P({ rail: 1, leg: 0.8, crouch: 0.3 }), P({ ns: -1, speed: 12, roll: 0.8, incl: 0.65, leg: 0.8, crouch: 0.3 })],
};
export async function lab(canvas: HTMLCanvasElement, q: URLSearchParams) {
  const { world, worker, rider } = await loadWorld(() => {});
  loadBodies(rider);
  const eng = new Engine(canvas, world, worker, QUALITY.high);
  await eng.init(q.has('gl'));
  const x0 = 2170, z0 = 3890, snow = new SnowState();
  eng.syncTracked(snow, true);
  const set = SETS[q.get('set') || 'ride'];
  const y = world.heightAt(x0, z0) + 0.6;
  const yaw = Number(q.get('yaw') || 0);
  const rs = set.map((p, i) => {
    const r = new RiderMesh({ hero: !q.has('lod'), ski: p.ski, outfit: i % 2 ? { head: 'beanie', jacket: 0x2f6f73, accent: 0xe6d9bd, pattern: 5, pants: 0x6b5a3c } : {} });
    r.pose = p;
    for (let k = 0; k < 160; k++) r.rig.solve(p, 1 / 60);
    r.root.makeRotationY(yaw).setPosition(x0 + (i - 2.5) * 1.75, y + (p.air ? 0.3 : p.seat ? 0.6 : 0), z0);
    r.commit();
    eng.scene.add(r.group);
    return r;
  });
  eng.camera.fov = 32;
  eng.camera.position.set(x0, y + 1.3, z0 + 8.6);
  eng.camera.lookAt(x0, y + 0.75, z0);
  eng.camera.updateProjectionMatrix();
  eng.focus.set(x0, y, z0);
  eng.setDay(Number(q.get('hour') || 12.5), { cloud: 0.1, snow: 0, wind: 2, windDir: 1, fog: 0, mist: 0 } as any, 40);
  const t0 = performance.now();
  while ((!eng.terrain.ready || eng.terrain.pending > 0 || !eng.normalReady || !eng.forest.ready) && performance.now() - t0 < 20000) { eng.stream(x0, y, z0); await new Promise((r) => setTimeout(r, 20)); }
  eng.render(0.016);
  await new Promise((r) => setTimeout(r, 200));
  eng.render(0.016);
  void THREE;
  (window as any).lab = { eng, rs, url: () => { eng.render(0.001); eng.render(0.001); return canvas.toDataURL('image/png'); } };
}
