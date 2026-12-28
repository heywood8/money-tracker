import { clearReturns, pushReturn, takeReturn } from '../../app/navigation/backTrail';

describe('backTrail', () => {
  beforeEach(clearReturns);

  it('undoes the newest jump first, each once', () => {
    const first = { tab: 'Budget', undo: jest.fn(() => true) };
    const second = { undo: jest.fn(() => true) };
    pushReturn(first);
    pushReturn(second);

    expect(takeReturn()).toBe(second);
    expect(first.undo).not.toHaveBeenCalled();
    expect(takeReturn()).toBe(first);
    expect(takeReturn()).toBeNull();
    expect(second.undo).toHaveBeenCalledTimes(1);
  });

  it('passes over a jump with nothing left to undo', () => {
    const first = { tab: 'Budget' };
    pushReturn(first);
    pushReturn({ undo: () => false });

    expect(takeReturn()).toBe(first);
  });

  it('has nowhere to go back to once cleared', () => {
    pushReturn({ tab: 'Budget' });
    clearReturns();

    expect(takeReturn()).toBeNull();
  });
});
