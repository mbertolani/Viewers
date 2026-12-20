const listeners: Array<(evt: unknown) => void> = [];

jest.mock('@cornerstonejs/core', () => ({
  EVENTS: { IMAGE_LOADED: 'IMAGE_LOADED' },
  eventTarget: {
    addEventListener: (_name: string, listener: (evt: unknown) => void) => listeners.push(listener),
    removeEventListener: (_name: string, listener: (evt: unknown) => void) =>
      listeners.splice(listeners.indexOf(listener), 1),
  },
  metaData: { get: () => undefined },
}));

import initMissedRescaleFix from '../imageFixes/initMissedRescaleFix';
import initYbrColorFix from '../imageFixes/initYbrColorFix';

const fire = (image: unknown) => listeners.forEach(listener => listener({ detail: { image } }));

describe('initMissedRescaleFix', () => {
  let remove: () => void;
  beforeEach(() => (remove = initMissedRescaleFix()));
  afterEach(() => remove());

  it('aplica o rescale pulado pelo worker (slope não inteiro) e arredonda para inteiro', () => {
    const raw = new Uint16Array([0, 1000, 2000]);
    const image: any = { slope: 2.0002442, intercept: -1024, getPixelData: () => raw };
    fire(image);
    expect(Array.from(image.getPixelData())).toEqual([-1024, 976, 2976]);
    expect(image.getPixelData()).toBeInstanceOf(Int16Array);
    expect(image.minPixelValue).toBe(-1024);
    expect(image.maxPixelValue).toBe(2976);
    expect(image.preScale.scaled).toBe(true);
  });

  it('não mexe em imagem já escalada pelo worker', () => {
    const raw = new Uint16Array([10]);
    const image: any = {
      slope: 2.5,
      intercept: 0,
      preScale: { scaled: true },
      getPixelData: () => raw,
    };
    fire(image);
    expect(image.getPixelData()).toBe(raw);
  });

  it('não mexe em imagem sem rescale', () => {
    const raw = new Uint16Array([10]);
    const image: any = { slope: 1, intercept: 0, getPixelData: () => raw };
    fire(image);
    expect(image.getPixelData()).toBe(raw);
  });
});

describe('initYbrColorFix', () => {
  let remove: () => void;
  beforeEach(() => (remove = initYbrColorFix()));
  afterEach(() => remove());

  const ybrImage = (transferSyntaxUID: string) => ({
    color: true,
    rows: 1,
    columns: 1,
    transferSyntaxUID,
    // Y=76 Cb=85 Cr=255 corresponde a um vermelho puro em BT.601 full range.
    imageFrame: {
      photometricInterpretation: 'YBR_FULL_422',
      pixelData: new Uint8ClampedArray([76, 85, 255]),
    },
  });

  it('converte YCbCr para RGB em JPEG Lossless (1.2.840.10008.1.2.4.70)', () => {
    const image: any = ybrImage('1.2.840.10008.1.2.4.70');
    fire(image);
    const [r, g, b] = Array.from(image.imageFrame.pixelData as Uint8ClampedArray);
    expect(r).toBeGreaterThan(250);
    expect(g).toBeLessThan(5);
    expect(b).toBeLessThan(5);
    expect(image.imageFrame.photometricInterpretation).toBe('RGB');
  });

  it('não converte outros transfer syntaxes (o Cornerstone já converte)', () => {
    const image: any = ybrImage('1.2.840.10008.1.2.4.50');
    fire(image);
    expect(Array.from(image.imageFrame.pixelData)).toEqual([76, 85, 255]);
    expect(image.imageFrame.photometricInterpretation).toBe('YBR_FULL_422');
  });
});
