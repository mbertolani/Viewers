import { isMobileUI } from '../utils/isMobile';

describe('isMobileUI', () => {
  it('?mobile=1 e ?mobile=true forçam a interface mobile', () => {
    expect(isMobileUI('?mobile=1')).toBe(true);
    expect(isMobileUI('?mobile=TRUE')).toBe(true);
  });

  it('?mobile=0 e ?mobile=false forçam a interface de desktop', () => {
    expect(isMobileUI('?mobile=0')).toBe(false);
    expect(isMobileUI('?mobile=false')).toBe(false);
  });

  it('sem o parâmetro, detecta pelo user agent', () => {
    const spy = jest
      .spyOn(window.navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    expect(isMobileUI('?StudyInstanceUIDs=1.2.3')).toBe(true);
    spy.mockRestore();
  });
});
