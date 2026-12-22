import { restoreErrorText } from '../../app/utils/restoreErrorText';

const t = (key) => key;

describe('restoreErrorText', () => {
  it('says what is wrong with the file when the error names it', () => {
    expect(restoreErrorText({ code: 'BACKUP_INVALID' }, t)).toBe('restore_invalid_file');
    expect(restoreErrorText({ code: 'BACKUP_TOO_NEW' }, t)).toBe('restore_newer_version');
  });

  it('never shows an error\'s own English message', () => {
    expect(restoreErrorText(new Error('no such column: foo'), t)).toBe('restore_error');
    expect(restoreErrorText(Object.assign(new Error('x'), { code: 'ENOENT' }), t)).toBe('restore_error');
    expect(restoreErrorText(undefined, t)).toBe('restore_error');
  });
});
