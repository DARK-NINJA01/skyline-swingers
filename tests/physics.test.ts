import { describe, it, expect } from 'vitest';
import { InputController } from '../src/game/InputController';
import {
  CORRIDOR_HALF_WIDTH,
  createInitialPlayerState,
  selectBestAnchor,
  stepPhysics,
  triggerRevive,
} from '../src/game/SwingPhysics';
import type { AnchorPoint, BuildingBox, HazardBox, InputFrame } from '../src/game/types';

function emptyInput(overrides: Partial<InputFrame> = {}): InputFrame {
  return {
    holdAttach: false,
    attachJustPressed: false,
    attachJustReleased: false,
    snapSwingRequested: false,
    airZipRequested: false,
    steerX: 0,
    ...overrides,
  };
}

describe('InputController state machine', () => {
  it('suppresses attachJustPressed and snapSwingRequested on airborne horizontal swipe (>18px) while producing steerX', () => {
    const input = new InputController();
    input.onPointerDown(1, 200, 300, 0);
    input.onPointerMove(1, 245, 300, 40); // +45px right drag (> 18px)

    const duringSwipe = input.consumeFrame(40);
    expect(duringSwipe.steerX).toBeGreaterThan(0);
    expect(duringSwipe.attachJustPressed).toBe(false);
    expect(duringSwipe.snapSwingRequested).toBe(false);
    expect(duringSwipe.holdAttach).toBe(false);

    input.onPointerUp(1, 255, 300, 90);
    const afterSwipe = input.consumeFrame(90);
    expect(afterSwipe.snapSwingRequested).toBe(false);
    expect(afterSwipe.attachJustPressed).toBe(false);
  });

  it('allows horizontal drag carving while holding an active swing without detaching', () => {
    const input = new InputController();
    // Frame 1: press down and start holding
    input.onPointerDown(1, 200, 300, 0);
    const f1 = input.consumeFrame(16);
    expect(f1.holdAttach).toBe(true);
    expect(f1.attachJustPressed).toBe(true);

    // Frame 2: drag horizontally while still holding the swing
    input.onPointerMove(1, 155, 300, 80); // -45px left drag
    const f2 = input.consumeFrame(80);
    expect(f2.holdAttach).toBe(true);
    expect(f2.attachJustReleased).toBe(false);
    expect(f2.steerX).toBeLessThan(0);
  });

  it('triggers snapSwingRequested on quick tap (<180ms, minimal drag) and airZipRequested on double tap (<260ms)', () => {
    const input = new InputController();

    // First quick tap
    input.onPointerDown(1, 150, 300, 100);
    const tapDown = input.consumeFrame(116);
    expect(tapDown.attachJustPressed).toBe(true);

    input.onPointerUp(1, 154, 302, 200); // 100ms < 180ms, 4px drag
    const tapUp = input.consumeFrame(200);
    expect(tapUp.snapSwingRequested).toBe(true);

    // Second tap within 260ms
    input.onPointerDown(1, 152, 300, 350); // 150ms after first tap up
    const doubleTap = input.consumeFrame(350);
    expect(doubleTap.airZipRequested).toBe(true);
    expect(doubleTap.attachJustPressed).toBe(false);

    input.onPointerUp(1, 152, 300, 410);
    const afterZipUp = input.consumeFrame(410);
    expect(afterZipUp.snapSwingRequested).toBe(false);
  });

  it('supports desktop keyboard parity for Space, A/D, Arrows, and W/Shift Air Zip', () => {
    const input = new InputController();
    input.onKeyDown('Space', 10);
    input.onKeyDown('KeyD', 10);
    const f1 = input.consumeFrame(16);
    expect(f1.holdAttach).toBe(true);
    expect(f1.attachJustPressed).toBe(true);
    expect(f1.steerX).toBe(1);

    input.onKeyUp('Space');
    input.onKeyUp('KeyD');
    input.onKeyDown('KeyW', 50);
    const f2 = input.consumeFrame(50);
    expect(f2.holdAttach).toBe(false);
    expect(f2.attachJustReleased).toBe(true);
    expect(f2.airZipRequested).toBe(true);
  });
});

describe('selectBestAnchor', () => {
  it('picks forward-upward anchors (+6..38m ahead along -Z, 15..65 deg elevation) and ignores invalid ones', () => {
    const pos = { x: 0, y: 20, z: 0 };
    const vel = { x: 0, y: 0, z: -24 };
    const anchors: AnchorPoint[] = [
      { id: 'behind', x: 0, y: 35, z: 10, kind: 'building' },
      { id: 'too-close', x: 0, y: 30, z: -3, kind: 'building' },
      { id: 'too-far', x: 0, y: 40, z: -45, kind: 'building' },
      { id: 'too-low', x: 0, y: 21, z: -20, kind: 'building' }, // ~2.8 deg < 15 deg
      { id: 'too-steep', x: 0, y: 50, z: -8, kind: 'crane' }, // ~75 deg > 65 deg
      { id: 'valid', x: 2, y: 34, z: -20, kind: 'building' }, // +20m ahead, ~35 deg
    ];

    const best = selectBestAnchor(pos, vel, 0, anchors);
    expect(best?.id).toBe('valid');
  });

  it('biases anchor selection toward steerDir when symmetric anchors exist', () => {
    const pos = { x: 0, y: 20, z: 0 };
    const vel = { x: 0, y: 0, z: -24 };
    const anchors: AnchorPoint[] = [
      { id: 'left', x: -10, y: 34, z: -20, kind: 'building' },
      { id: 'right', x: 10, y: 34, z: -20, kind: 'building' },
    ];

    expect(selectBestAnchor(pos, vel, 1, anchors)?.id).toBe('right');
    expect(selectBestAnchor(pos, vel, -1, anchors)?.id).toBe('left');
  });
});

describe('SwingPhysics simulation', () => {
  it('latches onto best anchor, executes Z-Y pendulum arc with gentle lateral pull, and builds forward speed', () => {
    const state = createInitialPlayerState();
    state.pos = { x: 0, y: 20, z: 0 };
    state.vel = { x: 0, y: -2, z: -20 };
    const anchor: AnchorPoint = { id: 'a1', x: 10, y: 35, z: -18, kind: 'building' };

    const attachEvt = stepPhysics(
      state,
      emptyInput({ holdAttach: true, attachJustPressed: true }),
      [anchor],
      [],
      [],
      0.016,
    );

    expect(attachEvt.attached).toBe(true);
    expect(state.mode).toBe('SWINGING');
    expect(state.activeAnchor?.id).toBe('a1');

    const initialForwardSpeed = -state.vel.z;
    for (let i = 0; i < 25; i++) {
      stepPhysics(state, emptyInput({ holdAttach: true }), [anchor], [], [], 0.016);
    }

    // Forward speed (-vel.z) increases during the forward pendulum arc
    expect(-state.vel.z).toBeGreaterThan(initialForwardSpeed);
    // Gentle lateral pull moves player slightly toward anchor.x (10)
    expect(state.pos.x).toBeGreaterThan(0);
    expect(state.pos.x).toBeLessThan(10);
    // Player remains in SWINGING while holding
    expect(state.mode).toBe('SWINGING');
  });

  it('keeps SWINGING and carves laterally when horizontal steer is applied while holding', () => {
    const state = createInitialPlayerState();
    state.pos = { x: 0, y: 22, z: 0 };
    state.vel = { x: 0, y: 0, z: -22 };
    const anchor: AnchorPoint = { id: 'a1', x: 10, y: 36, z: -18, kind: 'building' };

    stepPhysics(
      state,
      emptyInput({ holdAttach: true, attachJustPressed: true }),
      [anchor],
      [],
      [],
      0.016,
    );
    expect(state.mode).toBe('SWINGING');

    // Carve left against the right-side anchor
    for (let i = 0; i < 15; i++) {
      stepPhysics(state, emptyInput({ holdAttach: true, steerX: -1 }), [anchor], [], [], 0.016);
    }

    expect(state.mode).toBe('SWINGING');
    expect(state.vel.x).toBeLessThan(0);
    expect(state.pos.x).toBeLessThan(0);
  });

  it('grants sweet-spot boost, increments swingCombo, and awards bonus coins when released while rising (vel.y > 0)', () => {
    const state = createInitialPlayerState();
    state.mode = 'SWINGING';
    state.pos = { x: 0, y: 24, z: -22 };
    state.vel = { x: 0, y: 8, z: -28 }; // Rising forward phase
    state.activeAnchor = { id: 'a1', x: 0, y: 36, z: -14, kind: 'building' };
    state.ropeLength = 16;

    const prevSpeed = -state.vel.z;
    const prevVy = state.vel.y;

    const evt = stepPhysics(
      state,
      emptyInput({ holdAttach: false, attachJustReleased: true }),
      [],
      [],
      [],
      0.016,
    );

    expect(evt.released).toBe(true);
    expect(evt.sweetSpotRelease).toBe(true);
    expect(evt.sweetSpotCombo).toBe(1);
    expect(evt.bonusCoinsEarned).toBeGreaterThan(0);
    expect(state.swingCombo).toBe(1);
    expect(state.mode).toBe('AIRBORNE');
    expect(-state.vel.z).toBeGreaterThan(prevSpeed);
    expect(state.vel.y).toBeGreaterThan(prevVy - 1);
  });

  it('triggers Air Zip boost and enforces 2.5s cooldown', () => {
    const state = createInitialPlayerState();
    state.pos = { x: 0, y: 120, z: 0 };
    state.vel = { x: 0, y: -4, z: -20 };

    const evt1 = stepPhysics(
      state,
      emptyInput({ airZipRequested: true }),
      [],
      [],
      [],
      0.016,
    );
    expect(evt1.zipped).toBe(true);
    expect(state.mode).toBe('ZIPPING');
    expect(-state.vel.z).toBeGreaterThan(28);
    expect(state.vel.y).toBeGreaterThan(6);
    expect(state.zipCooldown).toBe(2.5);

    // Second request immediately while cooldown > 0 must not zip
    const evt2 = stepPhysics(
      state,
      emptyInput({ airZipRequested: true }),
      [],
      [],
      [],
      0.016,
    );
    expect(evt2.zipped).toBe(false);

    // Advance 2.5s to expire cooldown, then Air Zip works again
    for (let i = 0; i < 50; i++) {
      stepPhysics(state, emptyInput(), [], [], [], 0.05);
    }
    expect(state.zipCooldown).toBe(0);
    const evt3 = stepPhysics(
      state,
      emptyInput({ airZipRequested: true }),
      [],
      [],
      [],
      0.016,
    );
    expect(evt3.zipped).toBe(true);
  });

  it('uses 150ms attach buffer to latch when anchor enters range, and allows Air Zip to cancel snap-swing', () => {
    const state = createInitialPlayerState();
    state.pos = { x: 0, y: 24, z: 0 };
    state.vel = { x: 0, y: 0, z: -25 };

    // Anchor initially out of range (+40m ahead > 38m max)
    const farAnchor: AnchorPoint = { id: 'far', x: 0, y: 38, z: -40, kind: 'building' };
    const e1 = stepPhysics(
      state,
      emptyInput({ holdAttach: true, attachJustPressed: true }),
      [farAnchor],
      [],
      [],
      0.016,
    );
    expect(e1.attached).toBe(false);
    expect(state.attachBufferTimer).toBeGreaterThan(0);

    // Advance within 150ms buffer until anchor enters <= 38m forward range
    stepPhysics(state, emptyInput({ holdAttach: false }), [farAnchor], [], [], 0.04);
    stepPhysics(state, emptyInput({ holdAttach: false }), [farAnchor], [], [], 0.04);
    const e4 = stepPhysics(state, emptyInput({ holdAttach: false }), [farAnchor], [], [], 0.04);
    expect(e4.attached).toBe(true);
    expect(state.mode).toBe('SWINGING');

    // Trigger snap-swing and then cancel it immediately with Air Zip
    const snapState = createInitialPlayerState();
    snapState.pos = { x: 0, y: 22, z: 0 };
    snapState.vel = { x: 0, y: 0, z: -22 };
    const nearAnchor: AnchorPoint = { id: 'near', x: 0, y: 36, z: -18, kind: 'building' };

    const snapEvt = stepPhysics(
      snapState,
      emptyInput({ snapSwingRequested: true }),
      [nearAnchor],
      [],
      [],
      0.016,
    );
    expect(snapEvt.attached).toBe(true);
    expect(snapState.isSnapSwing).toBe(true);

    const zipCancelEvt = stepPhysics(
      snapState,
      emptyInput({ airZipRequested: true }),
      [nearAnchor],
      [],
      [],
      0.016,
    );
    expect(zipCancelEvt.zipped).toBe(true);
    expect(snapState.mode).toBe('ZIPPING');
    expect(snapState.activeAnchor).toBeNull();
    expect(snapState.isSnapSwing).toBe(false);
  });

  it('allows holding Space + KeyD (holdAttach + steerX) and 150ms attach buffer to latch onto anchor entering range while steering', () => {
    // 1. Holding Space + KeyD while waiting for an anchor to enter range
    const input = new InputController();
    const holdState = createInitialPlayerState();
    holdState.pos = { x: 0, y: 24, z: 0 };
    holdState.vel = { x: 0, y: 0, z: -25 };

    const farRightAnchor: AnchorPoint = { id: 'far-r', x: 8, y: 38, z: -40, kind: 'building' };
    input.onKeyDown('Space', 0);
    input.onKeyDown('KeyD', 0);

    const frame1 = input.consumeFrame(16);
    expect(frame1.holdAttach).toBe(true);
    expect(frame1.steerX).toBe(1);

    const e1 = stepPhysics(holdState, frame1, [farRightAnchor], [], [], 0.016);
    expect(e1.attached).toBe(false);

    // Hold for several frames (>150ms total) while steering right until anchor enters <=38m
    let latched = false;
    for (let i = 0; i < 6; i++) {
      const f = input.consumeFrame(32 + i * 40);
      const evt = stepPhysics(holdState, f, [farRightAnchor], [], [], 0.04);
      if (evt.attached) {
        latched = true;
        break;
      }
    }
    expect(latched).toBe(true);
    expect(holdState.mode).toBe('SWINGING');
    expect(holdState.activeAnchor?.id).toBe('far-r');

    // 2. Early-press 150ms attach buffer preserved while steering (steerX: 1)
    const bufferState = createInitialPlayerState();
    bufferState.pos = { x: 0, y: 24, z: 0 };
    bufferState.vel = { x: 0, y: 0, z: -25 };

    const b1 = stepPhysics(
      bufferState,
      emptyInput({ attachJustPressed: true, holdAttach: false, steerX: 1 }),
      [farRightAnchor],
      [],
      [],
      0.016,
    );
    expect(b1.attached).toBe(false);
    expect(bufferState.attachBufferTimer).toBeGreaterThan(0);

    stepPhysics(bufferState, emptyInput({ steerX: 1 }), [farRightAnchor], [], [], 0.04);
    expect(bufferState.attachBufferTimer).toBeGreaterThan(0);
    stepPhysics(bufferState, emptyInput({ steerX: 1 }), [farRightAnchor], [], [], 0.04);
    const b4 = stepPhysics(bufferState, emptyInput({ steerX: 1 }), [farRightAnchor], [], [], 0.04);
    expect(b4.attached).toBe(true);
    expect(bufferState.mode).toBe('SWINGING');
  });

  it('clamps large dt spikes (dt = 2.0) internally to 0.05s so displacement stays bounded', () => {
    const state = createInitialPlayerState();
    state.pos = { x: 0, y: 28, z: 0 };
    state.vel = { x: 0, y: 0, z: -25 };

    stepPhysics(state, emptyInput(), [], [], [], 2.0);

    // At 25 m/s forward for clamped 0.05s, displacement in Z is ~1.25m (not 50m!)
    expect(Math.abs(state.pos.z)).toBeLessThan(3);
    expect(state.pos.y).toBeGreaterThan(25);
    expect(state.mode).not.toBe('CRASHED');
  });

  it('handles forgiving collisions: side wall deflection, rooftop mantle (<=3.5m below maxY), and deep/hazard/floor crashes', () => {
    // 1. Flanking side wall graze deflects inward
    const grazeState = createInitialPlayerState();
    grazeState.pos = { x: -CORRIDOR_HALF_WIDTH + 0.5, y: 20, z: -15 };
    grazeState.vel = { x: -10, y: 0, z: -24 };
    const flankingWall: BuildingBox = {
      id: 'flank-l',
      minX: -26,
      maxX: -CORRIDOR_HALF_WIDTH,
      minY: 0,
      maxY: 60,
      minZ: -40,
      maxZ: 0,
      kind: 'flanking',
    };

    const grazeEvt = stepPhysics(grazeState, emptyInput(), [], [flankingWall], [], 0.016);
    expect(grazeEvt.wallDeflected).toBe(true);
    expect(grazeEvt.crashed).toBe(false);
    expect(grazeState.mode).not.toBe('CRASHED');
    expect(grazeState.vel.x).toBeGreaterThan(0);

    // 2. Front edge <= 3.5m below maxY mantles into ROOFTOP_GLIDE
    const mantleState = createInitialPlayerState();
    mantleState.pos = { x: 0, y: 23, z: -9.8 };
    mantleState.vel = { x: 0, y: -1, z: -24 };
    const island: BuildingBox = {
      id: 'island-1',
      minX: -4,
      maxX: 4,
      minY: 0,
      maxY: 25,
      minZ: -30,
      maxZ: -10,
      kind: 'island',
    };

    const mantleEvt = stepPhysics(mantleState, emptyInput(), [], [island], [], 0.016);
    expect(mantleEvt.rooftopLanded).toBe(true);
    expect(mantleEvt.crashed).toBe(false);
    expect(mantleState.mode).toBe('ROOFTOP_GLIDE');

    // 3. Deep front impact (> 3.5m below maxY) crashes
    const deepState = createInitialPlayerState();
    deepState.pos = { x: 0, y: 15, z: -9.8 };
    deepState.vel = { x: 0, y: 0, z: -24 };
    const deepEvt = stepPhysics(deepState, emptyInput(), [], [island], [], 0.016);
    expect(deepEvt.crashed).toBe(true);
    expect(deepState.mode).toBe('CRASHED');

    // 4. Hazard collision crashes unless invulnTimer > 0
    const hazard: HazardBox = {
      id: 'drone-1',
      minX: -2,
      maxX: 2,
      minY: 22,
      maxY: 26,
      minZ: -14,
      maxZ: -10,
      kind: 'drone',
    };
    const shieldState = createInitialPlayerState();
    shieldState.pos = { x: 0, y: 24, z: -11.5 };
    shieldState.vel = { x: 0, y: 0, z: -20 };
    shieldState.invulnTimer = 1.5;
    const shieldEvt = stepPhysics(shieldState, emptyInput(), [], [], [hazard], 0.016);
    expect(shieldEvt.crashed).toBe(false);

    const vulnState = createInitialPlayerState();
    vulnState.pos = { x: 0, y: 24, z: -11.5 };
    vulnState.vel = { x: 0, y: 0, z: -20 };
    const vulnEvt = stepPhysics(vulnState, emptyInput(), [], [], [hazard], 0.016);
    expect(vulnEvt.crashed).toBe(true);
    expect(vulnState.mode).toBe('CRASHED');

    // 5. Street floor (Y < 2m) crashes
    const floorState = createInitialPlayerState();
    floorState.pos = { x: 0, y: 1.9, z: -10 };
    floorState.vel = { x: 0, y: -5, z: -20 };
    const floorEvt = stepPhysics(floorState, emptyInput(), [], [], [], 0.016);
    expect(floorEvt.crashed).toBe(true);
    expect(floorState.mode).toBe('CRASHED');
  });

  it('triggerRevive restores player above safe rooftop with 2.5s invulnTimer, REVIVING mode, and preserved distanceMeters', () => {
    const crashed = createInitialPlayerState();
    crashed.mode = 'CRASHED';
    crashed.distanceMeters = 842;
    crashed.crashReason = 'fell-to-street';
    crashed.pos = { x: 3, y: 2, z: -842 };

    const revived = triggerRevive(crashed, { x: 0, y: 38, z: -840 });
    expect(revived.mode).toBe('REVIVING');
    expect(revived.pos.y).toBeGreaterThanOrEqual(38);
    expect(revived.invulnTimer).toBe(2.5);
    expect(revived.distanceMeters).toBe(842);
    expect(revived.crashReason).toBeNull();
  });
});
