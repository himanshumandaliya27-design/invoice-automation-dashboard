import { describe, expect, it } from 'vitest';
import { resolveDunningTier } from './dunningJob.js';

describe('dunningJob resolveDunningTier', () => {
  it('evaluates days overdue 0, 1, 6, 7, 13, 14 accurately from stage 0', () => {
    expect(resolveDunningTier(0, 0)).toBe('none');
    expect(resolveDunningTier(1, 0)).toBe('polite_1');
    expect(resolveDunningTier(6, 0)).toBe('polite_1');
    expect(resolveDunningTier(7, 0)).toBe('firm_7');
    expect(resolveDunningTier(13, 0)).toBe('firm_7');
    expect(resolveDunningTier(14, 0)).toBe('escalate_14');
  });

  it('prevents duplicate reminders for already-sent stages', () => {
    expect(resolveDunningTier(1, 1)).toBe('none');
    expect(resolveDunningTier(6, 1)).toBe('none');
    expect(resolveDunningTier(7, 1)).toBe('firm_7');
    expect(resolveDunningTier(13, 1)).toBe('firm_7');
    expect(resolveDunningTier(7, 7)).toBe('none');
    expect(resolveDunningTier(13, 7)).toBe('none');
    expect(resolveDunningTier(14, 7)).toBe('escalate_14');
    expect(resolveDunningTier(14, 14)).toBe('none');
    expect(resolveDunningTier(30, 14)).toBe('none');
  });
});
