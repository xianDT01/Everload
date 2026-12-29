import { readDevice } from './device-name';

describe('Device name', () => {
  const read = (agent: string | null) => { const { phone, app, browser, system } = readDevice(agent); return [phone, app, browser, system]; };
  it('knows the browser and the system', () => {
    const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
    expect(read(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome}`)).toEqual([false, false, 'Chrome', 'Windows']);
    expect(read(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Edg/143.0.0.0`)).toEqual([false, false, 'Edge', 'Windows']);
    expect(read(`Mozilla/5.0 (Linux; Android 15; K) ${chrome}`)).toEqual([true, false, 'Chrome', 'Android']);
    expect(read('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toEqual([false, false, 'Firefox', 'Linux']);
    expect(read('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toEqual([true, false, 'Safari', 'iPhone']);
    expect(read('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15')).toEqual([false, false, 'Safari', 'macOS']);
  });
  it('knows the Android app and admits what it does not know', () => {
    expect(read('okhttp/4.12.0')).toEqual([true, true, '', 'Android']);
    expect(read('curl/8')).toEqual([false, false, '', '']);
    expect(read(null)).toEqual([false, false, '', '']);
  });
});
