import { describe, it, expect } from 'vitest';
import { GAME_TITLE } from '../src/main';

describe('project smoke', () => {
  it('exports game title', () => {
    expect(GAME_TITLE).toBe('SKYLINE SWINGERS');
  });
});
