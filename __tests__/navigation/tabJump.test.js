import { planJump } from '../../app/navigation/tabJump';

const REST = [0, 1, 2, 3, 4];

describe('planJump', () => {
  it('parks the target next to the page being left and hides the ones between', () => {
    expect(planJump(0, REST, 4, true)).toEqual({ slot: 1, slots: [0, null, null, null, 1] });
    expect(planJump(4, REST, 1, false)).toEqual({ slot: 3, slots: [null, 3, null, null, 4] });
  });

  it('treats a spring in its last pixels as resting', () => {
    expect(planJump(3.995, REST, 0, false)).toEqual({ slot: 3, slots: [3, null, null, null, 4] });
  });

  it('keeps both pages in view of a switch still sliding', () => {
    expect(planJump(0.3, REST, 4, true)).toEqual({ slot: 2, slots: [0, 1, null, null, 2] });
  });

  describe('during a jump', () => {
    // Operations to Settings, part of the way.
    const { slots } = planJump(0, REST, 4, true);

    it('goes back to the page being left', () => {
      expect(planJump(0.4, slots, 0, true)).toEqual({ slot: 0, slots: [0, null, null, null, 1] });
    });

    it('returns to the target it was heading for before', () => {
      expect(planJump(0.4, slots, 4, false)).toEqual({ slot: 1, slots: [0, null, null, null, 1] });
    });

    it('goes on the way it was heading to a tab between the two', () => {
      expect(planJump(0.4, slots, 2, true)).toEqual({ slot: 2, slots: [0, null, 2, null, 1] });
      expect(planJump(0.4, slots, 2, false)).toEqual({ slot: -1, slots: [0, null, -1, null, 1] });
    });

    it('goes to the side a tab outside the two is on', () => {
      const back = planJump(3, REST, 1, false);
      expect(back.slots).toEqual([null, 2, null, 3, null]);

      expect(planJump(2.5, back.slots, 4, false)).toEqual({ slot: 4, slots: [null, 2, null, 3, 4] });
      expect(planJump(2.5, back.slots, 0, true)).toEqual({ slot: 1, slots: [1, 2, null, 3, null] });
    });

    it('drops a page parked out of view when the target changes again', () => {
      const second = planJump(0.4, slots, 2, true);

      expect(planJump(0.6, second.slots, 3, true)).toEqual({ slot: 2, slots: [0, null, null, 2, 1] });
    });
  });

  it('has only one page in view with the strip pulled past the end', () => {
    expect(planJump(-0.1, REST, 3, true)).toEqual({ slot: 1, slots: [0, null, null, 1, null] });
    expect(planJump(4.1, REST, 0, false)).toEqual({ slot: 3, slots: [3, null, null, null, 4] });
  });
});
