import { describe, expect, it } from 'vitest';
import type { HttpJson } from './sources.ts';
import { PROBE_LIMIT, probeRequest, runProbe, shapeOf, summarise } from './hiredProbe.ts';

const two = [{ name: 'current_company_name', operator: '=' as const, value: 'Globex' }, { name: 'position', operator: 'includes' as const, value: 'Analyst' }];

function fake(size: number, rows: unknown[]) {
  const calls: { url: string; body: unknown; keep: unknown }[] = [];
  const http: HttpJson = {
    getJson: async (url, body, keep) => {
      calls.push({ url, body, keep });
      if (url.endsWith('/metadata')) return { fields: { current_company_name: { type: 'text' }, position: { type: 'text' }, experience: { type: 'array' } } };
      if (url.includes('/filter')) return { snapshot_id: 's_abc123' };
      if (url.endsWith('/download?format=json')) return rows;
      return { status: 'ready', dataset_size: size, cost: 0.06 };
    },
  };
  return { http, calls };
}

describe('the capped probe of people profiles (RR-50)', () => {
  it('always sends the cap and a real filter, and refuses anything that could match the whole dataset', () => {
    expect(PROBE_LIMIT).toBe(25);
    expect(probeRequest(two)).toMatchObject({ records_limit: 25, filter: { operator: 'and' } });
    expect(() => probeRequest([])).toThrow();
    expect(() => probeRequest([two[0]!])).toThrow();
    expect(() => probeRequest([two[0]!, { name: 'position', operator: '=', value: ' ' }])).toThrow();
  });

  it('sends the limit in the address and the body, keeps nothing on disk, and returns counts only', async () => {
    const person = { name: 'Pat Example', position: 'Data Analyst', experience: [{ title: 'Intern', start_date: 'Jun 2024', company: 'Initech' }], about: null };
    const { http, calls } = fake(1, [person]);
    const result = await runProbe(http, two);
    const filter = calls.find((c) => c.url.includes('/filter'))!;
    expect(filter.url).toContain('records_limit=25');
    expect(filter.body).toMatchObject({ records_limit: 25 });
    expect(calls.filter((c) => !c.url.endsWith('/metadata')).every((c) => c.keep === 'never')).toBe(true);
    expect(result).toMatchObject({ snapshotSize: 1, cost: 0.06, downloaded: 1, filled: { name: 1, position: 1, experience: 1 } });
    expect(result.lists.experience).toEqual({ records: 1, keys: { title: 1, start_date: 1, company: 1 }, shapes: { start_date: ['aaa 9999'] } });
    expect(JSON.stringify(result)).not.toMatch(/Pat|Initech|Jun 2024/);
  });

  it('downloads nothing when the snapshot is larger than the cap, and refuses a field the dataset does not have', async () => {
    const big = fake(4000, [{}]);
    expect(await runProbe(big.http, two)).toMatchObject({ snapshotSize: 4000, downloaded: 0 });
    expect(big.calls.some((c) => c.url.includes('/download'))).toBe(false);
    const none = fake(1, []);
    await expect(runProbe(none.http, [two[0]!, { name: 'nonsense', operator: '=', value: 'xx' }])).rejects.toMatchObject({ code: 'invalid_settings' });
    expect(none.calls.some((c) => c.url.includes('/filter'))).toBe(false);
  });

  it('shows the form of a date without the date', () => {
    expect(shapeOf('2024-06-01')).toBe('9999-99-99');
    expect(summarise([{ education: [{ end_year: 2023 }] }]).lists.education?.shapes.end_year).toEqual(['9999']);
  });
});
