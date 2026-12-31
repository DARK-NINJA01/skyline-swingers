import type { InputFrame } from './types';

const SWIPE_THRESHOLD_PX = 18;
const TAP_MAX_MS = 180;
const DOUBLE_TAP_MS = 260;
const STEER_DEADZONE_PX = 6;
const STEER_FULL_RANGE_PX = 64;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeSteerFromDrag(dragX: number): number {
  const absDrag = Math.abs(dragX);
  if (absDrag <= STEER_DEADZONE_PX) {
    return 0;
  }
  const normalized = (absDrag - STEER_DEADZONE_PX) / (STEER_FULL_RANGE_PX - STEER_DEADZONE_PX);
  return Math.sign(dragX) * Math.min(1, normalized);
}

export class InputController {
  private activePointerId: number | null = null;
  private pointerDownTime = 0;
  private pointerStartX = 0;
  private maxAbsDragX = 0;
  private pointerHoldAttach = false;
  private pointerConsumedAttachFrame = false;
  private pointerConsumedAsZip = false;
  private isSwipeGesture = false;
  private currentPointerSteerX = 0;
  private unconsumedPointerSteerX = 0;
  private lastTapUpMs = -1;

  private pendingAttachJustPressed = false;
  private pendingAttachJustReleased = false;
  private pendingSnapSwing = false;
  private pendingAirZip = false;

  private readonly heldKeys = new Set<string>();

  onPointerDown(pointerId: number, clientX: number, _clientY: number, nowMs: number): void {
    if (this.activePointerId !== null) {
      return;
    }

    this.activePointerId = pointerId;
    this.pointerDownTime = nowMs;
    this.pointerStartX = clientX;
    this.maxAbsDragX = 0;
    this.isSwipeGesture = false;
    this.pointerConsumedAttachFrame = false;
    this.currentPointerSteerX = 0;
    this.unconsumedPointerSteerX = 0;

    if (this.lastTapUpMs >= 0 && nowMs - this.lastTapUpMs < DOUBLE_TAP_MS) {
      this.pendingAirZip = true;
      this.lastTapUpMs = -1;
      this.pointerConsumedAsZip = true;
      this.pointerHoldAttach = false;
      this.pendingAttachJustPressed = false;
      this.pendingAttachJustReleased = false;
      this.pendingSnapSwing = false;
    } else {
      this.pointerConsumedAsZip = false;
      this.pointerHoldAttach = true;
      this.pendingAttachJustPressed = true;
      this.pendingAttachJustReleased = false;
    }
  }

  onPointerMove(pointerId: number, clientX: number, _clientY: number, _nowMs: number): void {
    if (this.activePointerId !== pointerId) {
      return;
    }

    const dragX = clientX - this.pointerStartX;
    const absDragX = Math.abs(dragX);
    if (absDragX > this.maxAbsDragX) {
      this.maxAbsDragX = absDragX;
    }

    const steer = computeSteerFromDrag(dragX);
    this.currentPointerSteerX = steer;
    this.unconsumedPointerSteerX = steer;

    if (this.maxAbsDragX > SWIPE_THRESHOLD_PX) {
      if (!this.pointerConsumedAttachFrame && !this.pointerConsumedAsZip) {
        this.isSwipeGesture = true;
        this.pointerHoldAttach = false;
        this.pendingAttachJustPressed = false;
        this.pendingSnapSwing = false;
      }
    }
  }

  onPointerUp(pointerId: number, clientX: number, _clientY: number, nowMs: number): void {
    if (this.activePointerId !== pointerId) {
      return;
    }

    const dragX = clientX - this.pointerStartX;
    const absDragX = Math.abs(dragX);
    if (absDragX > this.maxAbsDragX) {
      this.maxAbsDragX = absDragX;
    }
    if (this.maxAbsDragX > SWIPE_THRESHOLD_PX && this.unconsumedPointerSteerX === 0) {
      this.unconsumedPointerSteerX = computeSteerFromDrag(dragX);
    }

    const durationMs = Math.max(0, nowMs - this.pointerDownTime);

    if (!this.pointerConsumedAsZip && !this.isSwipeGesture) {
      if (durationMs < TAP_MAX_MS && this.maxAbsDragX <= SWIPE_THRESHOLD_PX) {
        this.pendingSnapSwing = true;
        this.lastTapUpMs = nowMs;
      } else {
        this.pendingAttachJustReleased = true;
        this.lastTapUpMs = -1;
      }
    }

    this.activePointerId = null;
    this.pointerHoldAttach = false;
    this.currentPointerSteerX = 0;
    this.isSwipeGesture = false;
    this.pointerConsumedAsZip = false;
    this.pointerConsumedAttachFrame = false;
  }

  onKeyDown(code: string, _nowMs: number): void {
    if (this.heldKeys.has(code)) {
      return;
    }
    this.heldKeys.add(code);

    if (code === 'Space') {
      this.pendingAttachJustPressed = true;
      this.pendingAttachJustReleased = false;
    } else if (
      code === 'KeyW' ||
      code === 'ShiftLeft' ||
      code === 'ShiftRight' ||
      code === 'ArrowUp'
    ) {
      this.pendingAirZip = true;
    }
  }

  onKeyUp(code: string): void {
    const wasHeld = this.heldKeys.delete(code);
    if (code === 'Space' && wasHeld) {
      this.pendingAttachJustReleased = true;
    }
  }

  consumeFrame(nowMs: number): InputFrame {
    if (this.lastTapUpMs >= 0 && nowMs - this.lastTapUpMs >= DOUBLE_TAP_MS) {
      this.lastTapUpMs = -1;
    }

    const keyHoldAttach = this.heldKeys.has('Space');
    const holdAttach = this.pointerHoldAttach || keyHoldAttach;

    if (this.pointerHoldAttach && !this.isSwipeGesture && !this.pointerConsumedAsZip) {
      this.pointerConsumedAttachFrame = true;
    }

    const leftHeld = this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft');
    const rightHeld = this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight');
    const keySteer = (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0);
    const pointerSteer =
      this.activePointerId !== null ? this.currentPointerSteerX : this.unconsumedPointerSteerX;
    const steerX = clamp(keySteer + pointerSteer, -1, 1);

    const frame: InputFrame = {
      holdAttach,
      attachJustPressed: this.pendingAttachJustPressed,
      attachJustReleased: this.pendingAttachJustReleased && !holdAttach,
      snapSwingRequested: this.pendingSnapSwing,
      airZipRequested: this.pendingAirZip,
      steerX,
    };

    this.pendingAttachJustPressed = false;
    this.pendingAttachJustReleased = false;
    this.pendingSnapSwing = false;
    this.pendingAirZip = false;
    this.unconsumedPointerSteerX = 0;

    return frame;
  }

  reset(): void {
    this.activePointerId = null;
    this.pointerDownTime = 0;
    this.pointerStartX = 0;
    this.maxAbsDragX = 0;
    this.pointerHoldAttach = false;
    this.pointerConsumedAttachFrame = false;
    this.pointerConsumedAsZip = false;
    this.isSwipeGesture = false;
    this.currentPointerSteerX = 0;
    this.unconsumedPointerSteerX = 0;
    this.lastTapUpMs = -1;
    this.pendingAttachJustPressed = false;
    this.pendingAttachJustReleased = false;
    this.pendingSnapSwing = false;
    this.pendingAirZip = false;
    this.heldKeys.clear();
  }
}
