import { expect, test } from 'bun:test';
import {
  getKindFields,
  getTermFields,
  isChromeRole,
  isContentRole,
  isSafeFormSlot,
  isSafeNoticeMessage,
  isViewRoleSkipped,
  resolveSurfacePolicy,
  shouldTranslatePainter,
  validateSurfacePolicy,
} from '../omp-di18n/localization/surface-policy.ts';

test('content roles remain opaque while explicit chrome roles are localizable', () => {
  expect(isContentRole('omp.assistant')).toBe(true);
  expect(isContentRole('omp.tool.elided')).toBe(false);
  expect(isChromeRole('omp.prefs')).toBe(true);
  expect(isChromeRole('omp.report.body')).toBe(false);
  expect(resolveSurfacePolicy('omp.unknown').surface).toBe('neutral');
  expect(resolveSurfacePolicy('omp.welcome').inheritsChrome).toBe(true);
  expect(isViewRoleSkipped('omp.setup.model')).toBe(true);
});

test('field and painter policies expose only fixed display contracts', () => {
  expect(getKindFields('item')).toEqual([['label'], ['detail'], ['hint']]);
  expect(getKindFields('chart')).toContainEqual(['rows', '*']);
  expect(getTermFields()).toContainEqual(['term', 'line', 'message']);
  expect(isSafeFormSlot('label')).toBe(true);
  expect(isSafeFormSlot('error')).toBe(false);
  expect(isSafeNoticeMessage('No default model selected. Use /login, set an API key environment variable, or select a local model with /model or --model.')).toBe(true);
  expect(isSafeNoticeMessage('Warning: user supplied content')).toBe(false);
  expect(shouldTranslatePainter('omp.prefs', 'prefs')).toBe(true);
  expect(shouldTranslatePainter('omp.assistant', 'text')).toBe(false);
  expect(validateSurfacePolicy()).toEqual([]);
});
