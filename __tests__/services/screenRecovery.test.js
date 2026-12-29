/**
 * What the JS says when it starts after a recovery. The recovery itself is native
 * (modules/penny-recovery) and cannot run under Jest.
 */
import { reportRecovery } from '../../app/services/screenRecovery';
import { captureMessage } from '../../app/services/sentry';

jest.mock('../../app/services/sentry', () => ({ captureMessage: jest.fn() }));

const mockNative = { module: null };
jest.mock('../../modules/penny-recovery', () => ({
  __esModule: true,
  get default() { return mockNative.module; },
}));

describe('reportRecovery', () => {
  let warn;

  beforeEach(() => {
    jest.clearAllMocks();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => warn.mockRestore());

  it('tells Sentry and the log that the screen is back, and after what', () => {
    mockNative.module = { takeCause: () => 'java.lang.IllegalStateException' };
    reportRecovery();
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage).toHaveBeenCalledWith('Screen lost and brought back', {
      level: 'warning',
      tags: { lost_to: 'java.lang.IllegalStateException' },
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[recovery]'), 'java.lang.IllegalStateException');
  });

  it('says nothing at an ordinary start', () => {
    mockNative.module = { takeCause: () => null };
    reportRecovery();
    expect(captureMessage).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('says nothing on a build without the module (an OTA update on an older one)', () => {
    mockNative.module = null;
    reportRecovery();
    expect(captureMessage).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not keep the app from starting when the module fails', () => {
    mockNative.module = { takeCause: () => { throw new Error('gone'); } };
    expect(() => reportRecovery()).not.toThrow();
    expect(captureMessage).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[recovery]'), 'gone');
  });
});
