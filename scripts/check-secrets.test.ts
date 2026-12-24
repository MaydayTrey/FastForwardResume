import { expect, it } from 'vitest';
// @ts-expect-error plain script without types
import { findProblems } from './check-secrets.mjs';

it('no API keys or local data files are headed for git', () => {
  expect(findProblems()).toEqual([]);
});
