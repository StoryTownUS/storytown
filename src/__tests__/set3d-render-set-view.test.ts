// t_2e5e889a — the set-view camera clips splats nearer than SET_VIEW_NEAR_M (a pillar next to the lens
// smeared 1A/1C). Spark 2.1 culls a splat whose centre is outside the camera's projection
// (abs(clipCenter.z) >= clipCenter.w), so camera.near IS the splat near clip. The scene is in metres
// (mesh scaled by metricScaleFactor; setCameraFor's position is metres), so near is NOT divided.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { SET_VIEW_NEAR_M, SET_VIEW_FAR_M, applySetViewCamera } from '@/lib/set3d/render-set-view';
import type { SetViewRequest } from '@/lib/coverage/set-view';

function req(metricScaleFactor: number): SetViewRequest {
    return {
        worldRef: 'media:world:x',
        set: { metricScaleFactor, groundPlaneOffset: 0.4 },
        camera: { position: [1, 1.6, 2], look: [1, 1.6, -3], vFovDeg: 30 },
        width: 1600, height: 900,
    } as unknown as SetViewRequest;
}

describe('render-set-view near clip', () => {
    it('SET_VIEW_NEAR_M is 0.6 m', () => {
        expect(SET_VIEW_NEAR_M).toBe(0.6);
    });

    it('the camera handed to the renderer has near = 0.6 m, whatever the metricScaleFactor', () => {
        for (const msf of [1, 0.37, 2.5]) {
            const cam = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
            applySetViewCamera(cam, req(msf));
            expect(cam.near).toBe(SET_VIEW_NEAR_M);
            expect(cam.far).toBe(SET_VIEW_FAR_M);
            expect(cam.fov).toBe(30);
            expect(cam.aspect).toBeCloseTo(16 / 9, 9);
            expect(cam.position.toArray()).toEqual([1, 1.6, 2]);
        }
    });

    it('the projection matrix carries the near plane (what Spark clips splats with)', () => {
        const cam = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
        applySetViewCamera(cam, req(1));
        // a point 0.5 m in front of the lens is outside the clip volume; 0.7 m is inside
        const clipZ = (d: number) => {
            const v = new THREE.Vector4(0, 0, -d, 1).applyMatrix4(cam.projectionMatrix);
            return Math.abs(v.z) < v.w;
        };
        expect(clipZ(0.5)).toBe(false);
        expect(clipZ(0.7)).toBe(true);
    });
});
